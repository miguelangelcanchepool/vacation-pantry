/**
 * Servicios de configuración: tienda, perfiles fiscales y tipo de cambio.
 * No se precargan tasas fiscales: las define el contador.
 */
import {
  checkExchangeRate,
  checkStoreSettings,
  checkTaxProfile,
  currentRate,
  type TaxTreatment,
} from "@/lib/business-rules";
import { commitDemoChange, demoActor, demoNow, newDemoId } from "./_demo/db";
import { allowed, db, denied, failure, notFound, snapshot, success, userName } from "./core";
import type { DeliverySlot, ExchangeRate, ServiceResult, StoreSettings, TaxProfile } from "./types";

export async function getStoreSettings(): Promise<{ settings: StoreSettings; updatedByName: string | null; slots: DeliverySlot[]; taxProfiles: TaxProfile[] }> {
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
  | "transferWhatsappNumber"
  | "bankTransferInstructions"
  | "orderNumberPrefix"
>;

export async function updateStoreSettings(patch: StoreSettingsPatch): Promise<ServiceResult> {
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

export async function listTaxProfiles(): Promise<Array<TaxProfile & { productCount: number }>> {
  const database = db();
  return snapshot(
    database.taxProfiles.map((profile) => ({
      ...profile,
      productCount: database.products.filter((product) => product.taxProfileId === profile.id).length,
    })),
  );
}

export type TaxProfileInput = {
  code: string;
  nameEs: string;
  ivaTreatment: TaxTreatment | null;
  ivaRate: number | null;
  iepsRate: number | null;
  iepsFixedCentsPerUnit: number | null;
  satProductCode: string | null;
  notes: string | null;
};

/** Alta capturada por el usuario (los valores los aporta el contador). */
export async function createTaxProfile(input: TaxProfileInput): Promise<ServiceResult> {
  if (!allowed("tax.write")) return denied();
  const code = input.code.trim().toUpperCase();
  const rule = checkTaxProfile({ ...input, code });
  if (!rule.ok) return failure(rule);
  if (!input.nameEs.trim() || db().taxProfiles.some((item) => item.code === code)) return { ok: false, code: "invalidValue" };
  commitDemoChange(`Perfil fiscal ${code}: creado`, (database) => {
    const profile: TaxProfile = { id: newDemoId("tax"), ...input, code, nameEs: input.nameEs.trim(), isActive: true };
    database.taxProfiles.push(profile);
    return [{ action: "insert", tableName: "tax_profiles", recordId: profile.id, recordLabel: code, oldData: null, newData: { code, iva_treatment: input.ivaTreatment, iva_rate: input.ivaRate, ieps_rate: input.iepsRate } }];
  });
  return success(undefined);
}

export async function setTaxProfileActive(profileId: string, isActive: boolean): Promise<ServiceResult> {
  if (!allowed("tax.write")) return denied();
  const profile = db().taxProfiles.find((item) => item.id === profileId);
  if (!profile) return notFound();
  commitDemoChange(`Perfil fiscal ${profile.code}: ${isActive ? "activado" : "desactivado"}`, () => {
    profile.isActive = isActive;
    return [{ action: "update", tableName: "tax_profiles", recordId: profile.id, recordLabel: profile.code, oldData: { is_active: !isActive }, newData: { is_active: isActive } }];
  });
  return success(undefined);
}

export type ExchangeRateRow = ExchangeRate & { setByName: string | null; isCurrent: boolean; isScheduled: boolean };

/** Historial completo; las filas no se editan ni se borran (V2 4.2). */
export async function listExchangeRates(): Promise<{ rows: ExchangeRateRow[]; current: ExchangeRateRow | null }> {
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
