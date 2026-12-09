"use server";

/**
 * Horarios de entrega, días bloqueados y métodos de pago (V2 4.2, 4.7).
 * Escritura con settings.write (RLS). No se precargan horarios ni se
 * habilitan pagos: los define el administrador.
 */
import type { ServiceResult } from "../types";
import { dbFailure, ok, remoteContext } from "./guard";

export type SlotSetting = {
  id: string;
  code: string;
  labelEs: string;
  labelEn: string;
  startTime: string;
  endTime: string;
  weekdays: number[];
  maxOrders: number | null;
  isActive: boolean;
};
export type BlackoutSetting = { date: string; reasonEs: string | null; reasonEn: string | null };
export type ProviderSetting = { code: string; name: string; kind: string; isEnabled: boolean; environment: string | null };
export type DeliverySettings = {
  slots: SlotSetting[];
  blackouts: BlackoutSetting[];
  providers: ProviderSetting[] | null;
  gatewayConfigured: boolean;
};

export type SlotInput = {
  code: string;
  labelEs: string;
  labelEn: string;
  startTime: string;
  endTime: string;
  weekdays: number[];
  maxOrders: number | null;
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;

export async function getDeliverySettingsRemote(): Promise<ServiceResult<DeliverySettings>> {
  const context = await remoteContext("settings.write");
  if (!context.ok) return context.failure;
  const { supabase, account } = context;
  const today = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
  const [slots, blackouts, providers] = await Promise.all([
    supabase.from("delivery_slots").select("*").is("deleted_at", null).order("sort_order").order("start_time"),
    supabase.from("delivery_blackout_dates").select("*").gte("date", today).order("date"),
    account.permissions.includes("payments.read")
      ? supabase.from("payment_providers").select("code, name, kind, is_enabled, environment").order("sort_order")
      : Promise.resolve({ data: null, error: null }),
  ]);
  for (const result of [slots, blackouts, providers]) if (result.error) return dbFailure(result.error, "getDeliverySettings");
  return ok({
    slots: (slots.data ?? []).map((row) => ({
      id: String(row.id),
      code: String(row.code),
      labelEs: String(row.label_es),
      labelEn: String(row.label_en),
      startTime: String(row.start_time).slice(0, 5),
      endTime: String(row.end_time).slice(0, 5),
      weekdays: (row.weekdays as number[]).map(Number),
      maxOrders: row.max_orders === null ? null : Number(row.max_orders),
      isActive: Boolean(row.is_active),
    })),
    blackouts: (blackouts.data ?? []).map((row) => ({
      date: String(row.date),
      reasonEs: (row.reason_es as string | null) ?? null,
      reasonEn: (row.reason_en as string | null) ?? null,
    })),
    providers: providers.data
      ? (providers.data as Array<Record<string, unknown>>)
          // Solo los métodos que la tienda sabe cobrar hoy.
          .filter((row) => row.code === "mercadopago" || row.code === "bank_transfer")
          .map((row) => ({
            code: String(row.code),
            name: String(row.name),
            kind: String(row.kind),
            isEnabled: Boolean(row.is_enabled),
            environment: (row.environment as string | null) ?? null,
          }))
      : null,
    gatewayConfigured: Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN?.trim() && process.env.MERCADOPAGO_WEBHOOK_SECRET?.trim()),
  });
}

export async function createSlotRemote(input: SlotInput): Promise<ServiceResult> {
  const context = await remoteContext("settings.write");
  if (!context.ok) return context.failure;
  const code = input.code.trim().toLowerCase();
  const weekdays = [...new Set(input.weekdays)].filter((day) => Number.isInteger(day) && day >= 1 && day <= 7).sort();
  if (
    !/^[a-z0-9_-]{2,40}$/.test(code) ||
    !input.labelEs.trim() ||
    !input.labelEn.trim() ||
    !TIME.test(input.startTime) ||
    !TIME.test(input.endTime) ||
    input.endTime <= input.startTime ||
    weekdays.length === 0 ||
    (input.maxOrders !== null && (!Number.isInteger(input.maxOrders) || input.maxOrders <= 0))
  ) {
    return { ok: false, code: "invalidValue" };
  }
  const { error } = await context.supabase.from("delivery_slots").insert({
    code,
    label_es: input.labelEs.trim().slice(0, 80),
    label_en: input.labelEn.trim().slice(0, 80),
    start_time: input.startTime,
    end_time: input.endTime,
    weekdays,
    max_orders: input.maxOrders,
  });
  return error ? dbFailure(error, "createSlot") : ok(undefined);
}

export async function setSlotActiveRemote(slotId: string, isActive: boolean): Promise<ServiceResult> {
  const context = await remoteContext("settings.write");
  if (!context.ok) return context.failure;
  if (!UUID.test(slotId)) return { ok: false, code: "invalidValue" };
  const { error } = await context.supabase.from("delivery_slots").update({ is_active: isActive }).eq("id", slotId);
  return error ? dbFailure(error, "setSlotActive") : ok(undefined);
}

export async function addBlackoutRemote(date: string, reasonEs: string, reasonEn: string): Promise<ServiceResult> {
  const context = await remoteContext("settings.write");
  if (!context.ok) return context.failure;
  if (!DATE.test(date)) return { ok: false, code: "invalidValue" };
  const { error } = await context.supabase.from("delivery_blackout_dates").insert({
    date,
    reason_es: reasonEs.trim().slice(0, 120) || null,
    reason_en: reasonEn.trim().slice(0, 120) || null,
  });
  return error ? dbFailure(error, "addBlackout") : ok(undefined);
}

export async function removeBlackoutRemote(date: string): Promise<ServiceResult> {
  const context = await remoteContext("settings.write");
  if (!context.ok) return context.failure;
  if (!DATE.test(date)) return { ok: false, code: "invalidValue" };
  const { error } = await context.supabase.from("delivery_blackout_dates").delete().eq("date", date);
  return error ? dbFailure(error, "removeBlackout") : ok(undefined);
}

/** Habilitar un método de pago (V2 4.7). Mercado Pago exige credenciales del servidor. */
export async function setProviderRemote(code: string, isEnabled: boolean, environment: string | null): Promise<ServiceResult> {
  const context = await remoteContext("settings.write");
  if (!context.ok) return context.failure;
  if (code !== "mercadopago" && code !== "bank_transfer") return { ok: false, code: "invalidValue" };
  if (code === "mercadopago") {
    if (environment !== "sandbox" && environment !== "production") return { ok: false, code: "invalidValue" };
    if (isEnabled && !(process.env.MERCADOPAGO_ACCESS_TOKEN?.trim() && process.env.MERCADOPAGO_WEBHOOK_SECRET?.trim())) {
      return { ok: false, code: "unavailable" };
    }
  }
  const { error } = await context.supabase
    .from("payment_providers")
    .update(code === "mercadopago" ? { is_enabled: isEnabled, environment } : { is_enabled: isEnabled })
    .eq("code", code);
  return error ? dbFailure(error, "setProvider") : ok(undefined);
}
