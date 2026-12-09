import "server-only";
import { createHash } from "node:crypto";
import { getStorePublicSettings } from "@/lib/catalog/repository";
import { getMercadoPago } from "@/lib/payments/mercadopago";
import { createSupabaseSecretClient } from "@/lib/supabase/admin";
import { listPublishedVillas } from "@/lib/villas/repository";
import { createSupabasePublicClient } from "@/lib/supabase/public";
import { PAYMENT_METHODS, type CheckoutOptions, type PaymentMethod } from "./types";

/** Solo se guarda el hash del token del enlace privado (V2 7.2.h). */
export function hashAccessToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");
}

export function trackingPath(locale: string, orderNumber: string, token: string): string {
  return `/${locale}/pedido/${encodeURIComponent(orderNumber)}?t=${encodeURIComponent(token)}`;
}

const hhmm = (time: string) => time.slice(0, 5);

/** Métodos habilitados en la base y con credenciales en el servidor. */
export async function enabledPaymentMethods(): Promise<PaymentMethod[]> {
  const secret = createSupabaseSecretClient();
  if (!secret) return [];
  const { data, error } = await secret.from("payment_providers").select("code, is_enabled, environment").eq("is_enabled", true);
  if (error || !data) return [];
  const mercadoPago = getMercadoPago();
  return PAYMENT_METHODS.filter((method) =>
    data.some(
      (row) =>
        row.code === method &&
        // V2 13.4: el entorno de la base debe coincidir con las credenciales.
        (method !== "mercadopago" || (mercadoPago !== null && row.environment === mercadoPago.environment)),
    ),
  );
}

/** Datos del checkout: horarios, días bloqueados, anticipación y pagos. */
export async function getCheckoutOptions(): Promise<CheckoutOptions> {
  const supabase = createSupabasePublicClient();
  const [slots, blackout, settings, paymentMethods] = await Promise.all([
    supabase
      .from("delivery_slots")
      .select("id, label_es, label_en, start_time, end_time, weekdays, sort_order")
      .order("sort_order")
      .order("start_time"),
    supabase.from("delivery_blackout_dates").select("date").order("date"),
    getStorePublicSettings(),
    enabledPaymentMethods(),
  ]);
  return {
    slots: (slots.data ?? []).map((row) => ({
      id: row.id as string,
      label: { es: row.label_es as string, en: row.label_en as string },
      startTime: hhmm(row.start_time as string),
      endTime: hhmm(row.end_time as string),
      weekdays: (row.weekdays as number[]).map(Number),
    })),
    blackoutDates: (blackout.data ?? []).map((row) => row.date as string),
    minLeadHours: settings?.minLeadHours ?? 24,
    deliveryFeeCents: settings?.deliveryFeeCents ?? null,
    paymentMethods,
    ordersEnabled: createSupabaseSecretClient() !== null && settings !== null,
    propertySuggestions: ((await listPublishedVillas()) ?? []).map((villa) => villa.name),
  };
}

export type TransferInstructions = { text: string | null; whatsappNumber: string | null };

/** Instrucciones de transferencia (store_settings no es público: llave secreta). */
export async function getTransferInstructions(locale: "es" | "en"): Promise<TransferInstructions> {
  const secret = createSupabaseSecretClient();
  if (!secret) return { text: null, whatsappNumber: null };
  const { data } = await secret
    .from("store_settings")
    .select("transfer_whatsapp_number, bank_transfer_instructions_es, bank_transfer_instructions_en")
    .eq("id", 1)
    .maybeSingle();
  if (!data) return { text: null, whatsappNumber: null };
  const text = locale === "en" ? data.bank_transfer_instructions_en || data.bank_transfer_instructions_es : data.bank_transfer_instructions_es;
  return { text: text || null, whatsappNumber: data.transfer_whatsapp_number || null };
}
