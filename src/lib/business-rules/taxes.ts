/**
 * Desglose de impuestos incluidos en un importe (V2 16.1). Espejo exacto de
 * private.split_line_taxes (migración 2000): la base de datos es la fuente de
 * verdad; esta versión sirve para mostrar importes y para pruebas. No define
 * tasas: vienen de la versión vigente de cada perfil fiscal.
 *
 *   importe = (base + IEPS) × (1 + IVA);  IEPS = cuota + base × tasa IEPS
 *   IVA             = importe × t / (1 + t)   (el IEPS forma parte de la base del IVA)
 *   IEPS ad valorem = (importe sin IVA − cuota) × r / (1 + r)
 *   base            = importe − IVA − cuota − IEPS ad valorem
 *
 * Redondeo a centavo, mitad hacia arriba (igual que `round(numeric)` en
 * Postgres para importes positivos).
 */
export type IepsQuotaMeasure = "unit" | "liter";

export type LineTaxes = { ivaCents: number; iepsCents: number; baseCents: number };

export function splitLineTaxes(amountCents: number, ivaRate: number, iepsRate = 0, quotaCents = 0): LineTaxes {
  const quota = Math.round(quotaCents);
  const ivaCents = Math.round((amountCents * ivaRate) / (1 + ivaRate));
  const preIva = amountCents - ivaCents;
  const adValorem = Math.round(((preIva - quota) * iepsRate) / (1 + iepsRate));
  const iepsCents = quota + adValorem;
  const baseCents = preIva - iepsCents;
  if (baseCents < 0) throw new Error("tax_quota_exceeds_price");
  return { ivaCents, iepsCents, baseCents };
}

/** Cuota de IEPS de una línea (private.line_ieps_quota). */
export function lineIepsQuota(
  quotaCents: number,
  measure: IepsQuotaMeasure | null,
  measurePerUnit: number | null,
  quantity: number,
): number {
  if (measure === "unit") return quotaCents * quantity;
  if (measure === "liter") return quotaCents * (measurePerUnit ?? 0) * quantity;
  return 0;
}

/** Compatibilidad: desglose sin cuota específica. */
export function splitIncludedTaxes(
  amountCents: number,
  ivaRate: number,
  iepsRate = 0,
): { ivaCents: number; iepsCents: number } {
  const { ivaCents, iepsCents } = splitLineTaxes(amountCents, ivaRate, iepsRate, 0);
  return { ivaCents, iepsCents };
}

/** Perfiles de demostración: nunca se venden (la base también lo impide). */
export const isDemoTaxProfileCode = (code: string | null | undefined): boolean => /^DEMO[_-]/i.test(code ?? "");
