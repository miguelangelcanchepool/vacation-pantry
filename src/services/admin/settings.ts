/**
 * Servicios de configuración: tienda, perfiles fiscales y tipo de cambio.
 * Tasas fiscales: versiones con vigencia que valida el contador (migración 2000).
 *
 * Modo demo: base en memoria. Modo Supabase: Server Actions de
 * `remote/settings.ts` (sesión verificada en el servidor y RLS).
 */
import {
  checkExchangeRate,
  checkStoreSettings,
  currentRate,
  type IepsQuotaMeasure,
  type TaxTreatment,
} from "@/lib/business-rules";
import { commitDemoChange, demoActor, demoNow, newDemoId } from "./_demo/db";
import { allowed, db, denied, failure, notFound, snapshot, success, userName } from "./core";
import { afterWrite, isSupabaseMode, unwrap } from "./mode";
import { addExchangeRateRemote, getStoreSettingsRemote, listExchangeRatesRemote, updateStoreSettingsRemote } from "./remote/settings";
import {
  addTaxRateRemote,
  createTaxProfileRemote,
  deleteTaxRateRemote,
  listProductTaxRemote,
  listTaxProfilesRemote,
  listTaxRatesRemote,
  setDefaultTaxProfileRemote,
  setTaxProfileActiveRemote,
  setTaxProfileValidatedRemote,
  updateProductTaxRemote,
  updateTaxProfileRemote,
} from "./remote/tax";
import type { DeliverySlot, ExchangeRate, ServiceResult, StoreSettings, TaxProfile } from "./types";

export type StoreSettingsView = {
  settings: StoreSettings;
  updatedByName: string | null;
  /** `null` = sin tabla de horarios en la base (Etapa A). */
  slots: DeliverySlot[] | null;
  taxProfiles: TaxProfile[];
};

export async function getStoreSettings(): Promise<StoreSettingsView> {
  if (isSupabaseMode()) return unwrap(await getStoreSettingsRemote());
  const database = db();
  return snapshot({
    settings: database.settings,
    updatedByName: userName(database, database.settings.updatedBy),
    slots: database.deliverySlots,
    taxProfiles: database.taxProfiles,
  });
}

export type StoreSettingsPatch = Pick<
  StoreSettings,
  | "minLeadHours"
  | "unpaidOrderExpiryHours"
  | "substitutionResponseHours"
  | "deliveryFeeCents"
  | "deliveryFeeTaxProfileId"
  | "deliverySatProductCode"
  | "deliverySatUnitCode"
  | "transferWhatsappNumber"
  | "bankTransferInstructions"
  | "orderNumberPrefix"
>;

export async function updateStoreSettings(patch: StoreSettingsPatch): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await updateStoreSettingsRemote(patch));
  if (!allowed("settings.write")) return denied();
  const rule = checkStoreSettings(patch);
  if (!rule.ok) return failure(rule);
  const actor = demoActor();
  commitDemoChange("Configuración de la tienda", (database, now) => {
    const settings = database.settings;
    const oldData: Record<string, unknown> = {};
    const newData: Record<string, unknown> = {};
    for (const key of Object.keys(patch) as Array<keyof StoreSettingsPatch>) {
      if (JSON.stringify(settings[key]) !== JSON.stringify(patch[key])) {
        oldData[key] = settings[key];
        newData[key] = patch[key];
      }
    }
    Object.assign(settings, patch, { updatedBy: actor.userId, updatedAt: now });
    return [{ action: "update", tableName: "store_settings", recordId: "1", recordLabel: "store_settings", oldData, newData }];
  });
  return success(undefined);
}

// ---------------------------------------------------------------------------
// Módulo fiscal (migración 2000). Solo modo Supabase: la demostración conserva
// su perfil provisional y no programa tasas.
// ---------------------------------------------------------------------------

export type TaxProfileRow = TaxProfile & { productCount: number | null };

export async function listTaxProfiles(): Promise<TaxProfileRow[]> {
  if (isSupabaseMode()) return unwrap(await listTaxProfilesRemote());
  const database = db();
  return snapshot(
    database.taxProfiles.map((profile) => ({
      ...profile,
      productCount: database.products.filter((product) => product.taxProfileId === profile.id).length,
    })),
  );
}

/** Versión de tasa con vigencia (los valores los valida el contador). */
export type TaxRateInput = {
  /** AAAA-MM-DD, zona horaria de la tienda. */
  validFrom: string;
  ivaTreatment: TaxTreatment;
  ivaRate: number;
  iepsRate: number;
  /** Centavos por medida; `null` = sin cuota. */
  iepsQuotaCents: number | null;
  iepsQuotaMeasure: IepsQuotaMeasure | null;
  legalBasis: string | null;
};

export type TaxRateRow = Omit<TaxRateInput, "validFrom"> & {
  id: string;
  validFrom: string;
  createdByName: string | null;
  state: "current" | "scheduled" | "previous";
};

/** Datos generales de un perfil (el código no cambia). */
export type TaxProfileUpdate = {
  nameEs: string;
  satProductCode: string | null;
  satTaxObject: string | null;
  notes: string | null;
};

export type TaxProfileInput = TaxProfileUpdate & { code: string; rate: TaxRateInput };

export async function createTaxProfile(input: TaxProfileInput): Promise<ServiceResult> {
  if (!isSupabaseMode()) return { ok: false, code: "unavailable" };
  return afterWrite(await createTaxProfileRemote(input));
}

export async function updateTaxProfile(profileId: string, input: TaxProfileUpdate): Promise<ServiceResult> {
  if (!isSupabaseMode()) return { ok: false, code: "unavailable" };
  return afterWrite(await updateTaxProfileRemote(profileId, input));
}

export async function setTaxProfileActive(profileId: string, isActive: boolean): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await setTaxProfileActiveRemote(profileId, isActive));
  if (!allowed("tax.write")) return denied();
  const profile = db().taxProfiles.find((item) => item.id === profileId);
  if (!profile) return notFound();
  commitDemoChange(`Perfil fiscal ${profile.code}: ${isActive ? "activado" : "desactivado"}`, () => {
    profile.isActive = isActive;
    return [{ action: "update", tableName: "tax_profiles", recordId: profile.id, recordLabel: profile.code, oldData: { is_active: !isActive }, newData: { is_active: isActive } }];
  });
  return success(undefined);
}

export async function setTaxProfileValidated(profileId: string, validated: boolean, notes: string | null): Promise<ServiceResult> {
  if (!isSupabaseMode()) return { ok: false, code: "unavailable" };
  return afterWrite(await setTaxProfileValidatedRemote(profileId, validated, notes));
}

export async function setDefaultTaxProfile(profileId: string): Promise<ServiceResult> {
  if (!isSupabaseMode()) return { ok: false, code: "unavailable" };
  return afterWrite(await setDefaultTaxProfileRemote(profileId));
}

export async function listTaxRates(profileId: string): Promise<TaxRateRow[]> {
  if (!isSupabaseMode()) return [];
  return unwrap(await listTaxRatesRemote(profileId));
}

export async function addTaxRate(profileId: string, input: TaxRateInput): Promise<ServiceResult> {
  if (!isSupabaseMode()) return { ok: false, code: "unavailable" };
  return afterWrite(await addTaxRateRemote(profileId, input));
}

export async function deleteTaxRate(rateId: string): Promise<ServiceResult> {
  if (!isSupabaseMode()) return { ok: false, code: "unavailable" };
  return afterWrite(await deleteTaxRateRemote(rateId));
}

/** Clasificación fiscal de un producto. */
export type ProductTaxRow = {
  id: string;
  sku: string | null;
  nameEs: string;
  isActive: boolean;
  taxProfileId: string;
  taxProfileCode: string;
  reviewStatus: "pending" | "validated";
  reviewNotes: string | null;
  reviewedAt: string | null;
  reviewedByName: string | null;
  satProductCode: string | null;
  satUnitCode: string | null;
  /** Litros por unidad (IEPS por cuota por litro). */
  iepsMeasurePerUnit: number | null;
  /** Mismas condiciones con las que la base permite venderlo hoy. */
  sellable: boolean;
};

export type ProductTaxUpdate = Pick<
  ProductTaxRow,
  "taxProfileId" | "reviewStatus" | "reviewNotes" | "satProductCode" | "satUnitCode" | "iepsMeasurePerUnit"
>;

export async function listProductTax(): Promise<ProductTaxRow[] | null> {
  if (!isSupabaseMode()) return null;
  return unwrap(await listProductTaxRemote());
}

export async function updateProductTax(productId: string, input: ProductTaxUpdate): Promise<ServiceResult> {
  if (!isSupabaseMode()) return { ok: false, code: "unavailable" };
  return afterWrite(await updateProductTaxRemote(productId, input));
}

export type ExchangeRateRow = ExchangeRate & { setByName: string | null; isCurrent: boolean; isScheduled: boolean };

/** Historial completo; las filas no se editan ni se borran (V2 4.2). */
export async function listExchangeRates(): Promise<{ rows: ExchangeRateRow[]; current: ExchangeRateRow | null }> {
  if (isSupabaseMode()) return unwrap(await listExchangeRatesRemote());
  const database = db();
  const now = demoNow();
  const active = currentRate(database.exchangeRates, now);
  const rows = [...database.exchangeRates]
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))
    .map((rate) => ({ ...rate, setByName: userName(database, rate.setBy), isCurrent: rate.id === active?.id, isScheduled: rate.effectiveFrom > now }));
  return snapshot({ rows, current: rows.find((row) => row.isCurrent) ?? null });
}

/** Registra un tipo de cambio nuevo (fila nueva, nunca edición). */
export async function addExchangeRate(mxnPerUnit: number, effectiveFrom: string | null): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await addExchangeRateRemote(mxnPerUnit, effectiveFrom));
  if (!allowed("settings.write")) return denied();
  const rule = checkExchangeRate(mxnPerUnit);
  if (!rule.ok) return failure(rule);
  const actor = demoActor();
  commitDemoChange("Tipo de cambio registrado", (database, now) => {
    const rate: ExchangeRate = {
      id: newDemoId("fx"),
      baseCurrency: "MXN",
      quoteCurrency: "USD",
      mxnPerUnit,
      effectiveFrom: effectiveFrom ?? now,
      source: "manual",
      setBy: actor.userId,
      createdAt: now,
    };
    database.exchangeRates.push(rate);
    return [{ action: "insert", tableName: "exchange_rates", recordId: rate.id, recordLabel: `USD ${mxnPerUnit}`, oldData: null, newData: { mxn_per_unit: mxnPerUnit, effective_from: rate.effectiveFrom } }];
  });
  return success(undefined);
}
