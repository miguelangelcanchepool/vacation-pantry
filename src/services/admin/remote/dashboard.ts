"use server";

/**
 * Resumen del dashboard en modo Supabase. Solo usa los datos que existen en
 * la Etapa A (configuración, perfiles fiscales y tipo de cambio). Pedidos,
 * pagos, entregas y sustituciones aún no tienen tablas: no se muestran cifras.
 */
import type { LiveOverview } from "../dashboard";
import type { ServiceResult } from "../types";
import { dbFailure, ok, remoteContext } from "./guard";

export async function getLiveOverviewRemote(): Promise<ServiceResult<LiveOverview>> {
  const context = await remoteContext("reports.read");
  if (!context.ok) return context.failure;
  const { supabase } = context;
  const now = new Date().toISOString();

  const [settings, taxProfiles, current, scheduled, history] = await Promise.all([
    supabase
      .from("store_settings")
      .select(
        "min_lead_hours, delivery_fee_cents, delivery_fee_tax_profile_id, prices_include_tax, unpaid_order_expiry_hours, substitution_response_hours, transfer_whatsapp_number, bank_transfer_instructions_es, bank_transfer_instructions_en, updated_at",
      )
      .eq("id", 1)
      .single(),
    supabase.from("tax_profiles").select("id, is_active"),
    supabase
      .from("exchange_rates")
      .select("mxn_per_unit, effective_from")
      .lte("effective_from", now)
      .order("effective_from", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("exchange_rates").select("id", { count: "exact", head: true }).gt("effective_from", now),
    supabase.from("exchange_rates").select("id", { count: "exact", head: true }),
  ]);

  for (const [result, label] of [
    [settings, "store_settings"],
    [taxProfiles, "tax_profiles"],
    [current, "exchange_rates"],
    [scheduled, "exchange_rates"],
    [history, "exchange_rates"],
  ] as const) {
    if (result.error) return dbFailure(result.error, `Leer ${label} (dashboard)`);
  }

  const store = settings.data!;
  const profiles = taxProfiles.data ?? [];
  const hasText = (value: unknown) => typeof value === "string" && value.trim().length > 0;

  return ok({
    now,
    settings: {
      minLeadHours: Number(store.min_lead_hours),
      deliveryFeeCents: Number(store.delivery_fee_cents),
      pricesIncludeTax: Boolean(store.prices_include_tax),
      unpaidOrderExpiryHours: Number(store.unpaid_order_expiry_hours),
      substitutionResponseHours: Number(store.substitution_response_hours),
      updatedAt: new Date(String(store.updated_at)).toISOString(),
    },
    exchangeRate: current.data
      ? { mxnPerUnit: Number(current.data.mxn_per_unit), effectiveFrom: new Date(String(current.data.effective_from)).toISOString() }
      : null,
    scheduledRates: scheduled.count ?? 0,
    totalRates: history.count ?? 0,
    taxProfiles: { total: profiles.length, active: profiles.filter((profile) => profile.is_active).length },
    setup: {
      exchangeRate: Boolean(current.data),
      taxProfiles: profiles.some((profile) => profile.is_active),
      deliveryFeeTaxProfile: Boolean(store.delivery_fee_tax_profile_id),
      transferWhatsapp: hasText(store.transfer_whatsapp_number),
      transferInstructions: hasText(store.bank_transfer_instructions_es) && hasText(store.bank_transfer_instructions_en),
    },
  });
}
