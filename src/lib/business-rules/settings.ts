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

export function checkExchangeRate(mxnPerUnit: number): RuleResult {
  return Number.isFinite(mxnPerUnit) && mxnPerUnit > 0 ? ok : fail("invalidValue");
}
