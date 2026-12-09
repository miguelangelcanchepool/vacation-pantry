"use server";

/**
 * Server Actions de configuración (modo Supabase): tienda, perfiles fiscales
 * y tipo de cambio. Los perfiles fiscales están en remote/tax.ts.
 *
 * Cada acción pasa por `remoteContext()` (sesión, cuenta activa, permiso y
 * MFA) y después RLS vuelve a decidir en la base de datos.
 */
import { checkExchangeRate, checkStoreSettings, currentRate } from "@/lib/business-rules";
import type { ExchangeRateRow, StoreSettingsPatch, StoreSettingsView } from "../settings";
import type { ExchangeRate, ServiceResult, StoreSettings } from "../types";
import { dbFailure, ok, remoteContext, type RemoteClient } from "./guard";
import { readTaxProfiles } from "./tax-read";
import { updateTag } from "next/cache";

const SETTINGS_COLUMNS =
  "timezone, base_currency, min_lead_hours, delivery_fee_cents, delivery_fee_tax_profile_id, delivery_sat_product_code, delivery_sat_unit_code, prices_include_tax, unpaid_order_expiry_hours, substitution_response_hours, transfer_whatsapp_number, bank_transfer_instructions_es, bank_transfer_instructions_en, order_number_prefix, updated_by, updated_at";

const RATE_COLUMNS = "id, base_currency, quote_currency, mxn_per_unit, effective_from, source, set_by, created_at";

type SettingsRow = {
  timezone: string;
  base_currency: string;
  min_lead_hours: number;
  delivery_fee_cents: number;
  delivery_fee_tax_profile_id: string | null;
  delivery_sat_product_code: string | null;
  delivery_sat_unit_code: string | null;
  prices_include_tax: boolean;
  unpaid_order_expiry_hours: number;
  substitution_response_hours: number;
  transfer_whatsapp_number: string | null;
  bank_transfer_instructions_es: string | null;
  bank_transfer_instructions_en: string | null;
  order_number_prefix: string;
  updated_by: string | null;
  updated_at: string;
};

type RateRow = {
  id: string;
  base_currency: string;
  quote_currency: string;
  mxn_per_unit: number | string;
  effective_from: string;
  source: string;
  set_by: string | null;
  created_at: string;
};

const num = (value: number | string) => Number(value);
const blank = (value: string | null) => (value && value.trim() ? value.trim() : null);

function toSettings(row: SettingsRow): StoreSettings {
  return {
    businessName: null,
    timezone: row.timezone,
    baseCurrency: "MXN",
    minLeadHours: row.min_lead_hours,
    deliveryFeeCents: num(row.delivery_fee_cents),
    deliveryFeeTaxProfileId: row.delivery_fee_tax_profile_id,
    deliverySatProductCode: row.delivery_sat_product_code,
    deliverySatUnitCode: row.delivery_sat_unit_code,
    pricesIncludeTax: row.prices_include_tax,
    unpaidOrderExpiryHours: row.unpaid_order_expiry_hours,
    substitutionResponseHours: row.substitution_response_hours,
    transferWhatsappNumber: row.transfer_whatsapp_number,
    bankTransferInstructions: { es: row.bank_transfer_instructions_es ?? "", en: row.bank_transfer_instructions_en ?? "" },
    orderNumberPrefix: row.order_number_prefix,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  };
}

function toRate(row: RateRow): ExchangeRate {
  return {
    id: row.id,
    baseCurrency: "MXN",
    quoteCurrency: "USD",
    mxnPerUnit: num(row.mxn_per_unit),
    effectiveFrom: new Date(row.effective_from).toISOString(),
    source: row.source,
    setBy: row.set_by,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

/**
 * Nombres de administradores para mostrar "Registró" o "Actualizó".
 * RLS decide: el Owner ve todos los perfiles; un Admin solo el suyo.
 */
async function adminNames(supabase: RemoteClient, ids: Array<string | null>): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const { data } = await supabase.from("admin_users").select("id, full_name").in("id", unique);
  return new Map((data ?? []).map((row) => [String(row.id), String(row.full_name)]));
}

// ---------------------------------------------------------------------------
// Configuración de la tienda
// ---------------------------------------------------------------------------

export async function getStoreSettingsRemote(): Promise<ServiceResult<StoreSettingsView>> {
  const context = await remoteContext("settings.write");
  if (!context.ok) return context.failure;
  const { supabase } = context;

  const [settings, taxProfiles] = await Promise.all([
    supabase.from("store_settings").select(SETTINGS_COLUMNS).eq("id", 1).single<SettingsRow>(),
    readTaxProfiles(supabase),
  ]);
  if (settings.error) return dbFailure(settings.error, "Leer store_settings");
  if (taxProfiles.error) return dbFailure(taxProfiles.error, "Leer tax_profiles");

  const names = await adminNames(supabase, [settings.data.updated_by]);
  return ok({
    settings: toSettings(settings.data),
    updatedByName: settings.data.updated_by ? (names.get(settings.data.updated_by) ?? null) : null,
    // Los horarios de entrega no existen en la Etapa A.
    slots: null,
    taxProfiles: taxProfiles.data,
  });
}

export async function updateStoreSettingsRemote(patch: StoreSettingsPatch): Promise<ServiceResult> {
  const context = await remoteContext("settings.write");
  if (!context.ok) return context.failure;
  const { supabase, account } = context;

  const rule = checkStoreSettings(patch);
  if (!rule.ok) return rule;
  // En la base la tarifa es obligatoria (NOT NULL); no se inventa un valor.
  if (patch.deliveryFeeCents === null) return { ok: false, code: "deliveryFeeRequired" };
  const satProduct = blank(patch.deliverySatProductCode);
  const satUnit = blank(patch.deliverySatUnitCode)?.toUpperCase() ?? null;
  if ((satProduct && !/^[0-9]{8}$/.test(satProduct)) || (satUnit && !/^[A-Z0-9]{1,3}$/.test(satUnit))) {
    return { ok: false, code: "invalidValue" };
  }

  const { error, count } = await supabase
    .from("store_settings")
    .update(
      {
        min_lead_hours: patch.minLeadHours,
        unpaid_order_expiry_hours: patch.unpaidOrderExpiryHours,
        substitution_response_hours: patch.substitutionResponseHours,
        delivery_fee_cents: patch.deliveryFeeCents,
        delivery_fee_tax_profile_id: patch.deliveryFeeTaxProfileId,
        delivery_sat_product_code: satProduct,
        delivery_sat_unit_code: satUnit,
        transfer_whatsapp_number: blank(patch.transferWhatsappNumber),
        bank_transfer_instructions_es: blank(patch.bankTransferInstructions.es),
        bank_transfer_instructions_en: blank(patch.bankTransferInstructions.en),
        order_number_prefix: patch.orderNumberPrefix.trim(),
        updated_by: account.id,
      },
      { count: "exact" },
    )
    .eq("id", 1);
  if (error) return dbFailure(error, "Actualizar store_settings");
  // RLS sin settings.write: la actualización no afecta ninguna fila.
  if (count === 0) return { ok: false, code: "forbidden" };
  return storeSettingsChanged();
}

// ---------------------------------------------------------------------------
// Tipo de cambio
// ---------------------------------------------------------------------------

export async function listExchangeRatesRemote(): Promise<ServiceResult<{ rows: ExchangeRateRow[]; current: ExchangeRateRow | null }>> {
  const context = await remoteContext("settings.write");
  if (!context.ok) return context.failure;
  const { supabase } = context;

  const { data, error } = await supabase
    .from("exchange_rates")
    .select(RATE_COLUMNS)
    .order("effective_from", { ascending: false })
    .returns<RateRow[]>();
  if (error) return dbFailure(error, "Leer exchange_rates");

  const rates = data.map(toRate);
  const now = new Date().toISOString();
  const active = currentRate(rates, now);
  const names = await adminNames(supabase, rates.map((rate) => rate.setBy));
  const rows = rates.map((rate) => ({
    ...rate,
    setByName: rate.setBy ? (names.get(rate.setBy) ?? null) : null,
    isCurrent: rate.id === active?.id,
    isScheduled: rate.effectiveFrom > now,
  }));
  return ok({ rows, current: rows.find((row) => row.isCurrent) ?? null });
}

export async function addExchangeRateRemote(mxnPerUnit: number, effectiveFrom: string | null): Promise<ServiceResult> {
  const context = await remoteContext("settings.write");
  if (!context.ok) return context.failure;

  const rule = checkExchangeRate(mxnPerUnit);
  if (!rule.ok) return rule;
  if (effectiveFrom !== null && Number.isNaN(Date.parse(effectiveFrom))) return { ok: false, code: "invalidValue" };

  const { error } = await context.supabase.from("exchange_rates").insert({
    mxn_per_unit: mxnPerUnit,
    // Sin fecha, la base usa now(): vigente desde el registro.
    ...(effectiveFrom === null ? {} : { effective_from: effectiveFrom }),
    source: "manual",
    set_by: context.account.id,
  });
  if (error) return dbFailure(error, "Registrar exchange_rates");
  return storeSettingsChanged();
}

/**
 * La tienda guarda en caché la tarifa de envío, la anticipación y el tipo de
 * cambio (etiqueta `store-settings`); cada cambio correcto la vence. El perfil
 * fiscal del envío decide si se puede vender: también vence el catálogo.
 */
function storeSettingsChanged(): ServiceResult {
  // Vencimiento inmediato (solo desde Server Actions): la siguiente visita ya
  // muestra la tarifa, el tipo de cambio y el catálogo actualizados.
  updateTag("store-settings");
  updateTag("catalog");
  return ok(undefined);
}
