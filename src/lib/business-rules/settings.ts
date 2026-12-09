/**
 * Validaciones de configuración (restricciones CK de V2 4.2). No contienen
 * valores fiscales: las tasas las define el contador.
 */
import { fail, ok, type RuleResult } from "./result";

export function checkStoreSettings(input: {
  minLeadHours: number;
  unpaidOrderExpiryHours: number;
  substitutionResponseHours: number;
  deliveryFeeCents: number | null;
  orderNumberPrefix: string;
}): RuleResult {
  const wholeHours = [input.minLeadHours, input.unpaidOrderExpiryHours, input.substitutionResponseHours];
  if (wholeHours.some((value) => !Number.isInteger(value) || value < 0)) return fail("invalidValue");
  if (input.unpaidOrderExpiryHours === 0 || input.substitutionResponseHours === 0) return fail("invalidValue");
  if (input.deliveryFeeCents !== null && (!Number.isInteger(input.deliveryFeeCents) || input.deliveryFeeCents < 0))
    return fail("invalidValue");
  if (!input.orderNumberPrefix.trim()) return fail("invalidValue");
  return ok;
}

export type TaxTreatment = "taxed" | "zero_rated" | "exempt";

/** CK de `tax_profiles`: 0 ≤ tasa < 1 y solo `taxed` lleva IVA distinto de 0. */
export function checkTaxProfile(input: {
  code: string;
  ivaTreatment: TaxTreatment | null;
  ivaRate: number | null;
  iepsRate: number | null;
}): RuleResult {
  if (!/^[A-Z0-9_-]{2,30}$/.test(input.code)) return fail("invalidValue");
  for (const rate of [input.ivaRate, input.iepsRate]) {
    if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate >= 1)) return fail("invalidValue");
  }
  if (input.ivaTreatment && input.ivaTreatment !== "taxed" && input.ivaRate !== null && input.ivaRate !== 0)
    return fail("invalidValue");
  return ok;
}

/**
 * Versión de tasa (migración 2000): coherencia entre tratamiento y tasa de IVA,
 * tasas en [0, 1) y cuota con su medida. No decide qué tasa corresponde.
 */
export function checkTaxRate(input: {
  validFrom: string;
  ivaTreatment: TaxTreatment;
  ivaRate: number;
  iepsRate: number;
  iepsQuotaCents: number | null;
  iepsQuotaMeasure: "unit" | "liter" | null;
}): RuleResult {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.validFrom)) return fail("invalidValue");
  for (const rate of [input.ivaRate, input.iepsRate]) {
    if (!Number.isFinite(rate) || rate < 0 || rate >= 1) return fail("invalidValue");
  }
  if (input.ivaTreatment === "taxed" ? input.ivaRate <= 0 : input.ivaRate !== 0) return fail("invalidValue");
  const quota = input.iepsQuotaCents ?? 0;
  if (!Number.isFinite(quota) || quota < 0 || quota > 100_000_00) return fail("invalidValue");
  if (quota > 0 && !input.iepsQuotaMeasure) return fail("invalidValue");
  return ok;
}

export function checkExchangeRate(mxnPerUnit: number): RuleResult {
  return Number.isFinite(mxnPerUnit) && mxnPerUnit > 0 ? ok : fail("invalidValue");
}
