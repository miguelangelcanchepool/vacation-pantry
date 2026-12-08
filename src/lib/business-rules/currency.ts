/**
 * Monedas (V2 6.6). Se cobra siempre en MXN; USD es solo una referencia
 * aproximada con el tipo de cambio vigente.
 */
export type RateFacts = { mxnPerUnit: number; effectiveFrom: string };

/** Tipo vigente: el de mayor `effective_from` que ya empezó. */
export function currentRate<T extends RateFacts>(rates: T[], now: string): T | null {
  return (
    rates
      .filter((rate) => rate.effectiveFrom <= now)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] ?? null
  );
}

/** Centavos de USD aproximados: round(mxn_cents / mxn_per_unit). */
export function approxUsdCents(mxnCents: number, mxnPerUnit: number): number {
  return Math.round(mxnCents / mxnPerUnit);
}
