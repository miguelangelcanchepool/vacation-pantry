/**
 * Sustituciones (V2 6.4 y 9).
 *
 * - Nunca se sustituye sin autorización del cliente.
 * - El sustituto no puede costar más que la línea original.
 * - Si cuesta menos, se reembolsa la diferencia.
 * - Rechazo, vencimiento o "solo quitar": la línea se retira y se reembolsa su
 *   importe (con su parte de descuento).
 * - Plazo de respuesta: `substitution_response_hours` (2 h).
 */
import { fail, ok, type RuleResult } from "./result";
import { addHours } from "./time";
import type { OrderItemStatus } from "./orders";

export type SubstitutionStatus = "pending" | "approved" | "rejected" | "expired" | "cancelled";
export type SubstitutionOutcome = "approved" | "rejected" | "expired";
export type ResponseChannel = "link" | "whatsapp" | "email" | "phone";

/** Solo se puede proponer para una línea pendiente o marcada como no disponible. */
export function checkItemSubstitutable(itemStatus: OrderItemStatus, hasOpenRequest: boolean): RuleResult {
  if (hasOpenRequest) return fail("substitutionAlreadyOpen");
  return itemStatus === "pending" || itemStatus === "unavailable" ? ok : fail("itemNotSubstitutable");
}

/**
 * Valida una propuesta. `proposed` nulo = proponer solo quitar el artículo.
 * Compara importes de línea: el sustituto (precio × cantidad) no puede superar
 * el subtotal de la línea original.
 */
export function checkSubstituteProposal(input: {
  originalSubtotalCents: number;
  proposed: { unitPriceCents: number; quantity: number } | null;
}): RuleResult {
  if (!input.proposed) return ok;
  const { unitPriceCents, quantity } = input.proposed;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) return fail("invalidQuantity");
  if (unitPriceCents * quantity > input.originalSubtotalCents) return fail("substituteMoreExpensive");
  return ok;
}

/** Diferencia de precio (≤ 0 cuando el sustituto es más barato). */
export function priceDifferenceCents(
  originalSubtotalCents: number,
  proposed: { unitPriceCents: number; quantity: number } | null,
): number {
  return proposed ? proposed.unitPriceCents * proposed.quantity - originalSubtotalCents : -originalSubtotalCents;
}

export function substitutionExpiresAt(requestedAt: string, responseHours: number): string {
  return addHours(requestedAt, responseHours);
}

export function isSubstitutionExpired(expiresAt: string, now: string): boolean {
  return expiresAt <= now;
}

/** Resultado de cada respuesta (tabla de la sección 9). */
export function resolveSubstitution(input: {
  outcome: SubstitutionOutcome;
  /** Propuesta sin producto = solo quitar el artículo. */
  hasProposedProduct: boolean;
  originalLineTotalCents: number;
  priceDifferenceCents: number;
}): { originalItemStatus: OrderItemStatus; createsReplacementLine: boolean; refundCents: number } {
  if (input.outcome === "approved" && input.hasProposedProduct) {
    return {
      originalItemStatus: "substituted",
      createsReplacementLine: true,
      refundCents: Math.min(input.originalLineTotalCents, Math.max(0, -input.priceDifferenceCents)),
    };
  }
  return { originalItemStatus: "removed", createsReplacementLine: false, refundCents: input.originalLineTotalCents };
}

/** Registrar la respuesta del cliente: solo mientras la propuesta siga pendiente y vigente. */
export function checkSubstitutionResponse(status: SubstitutionStatus, expiresAt: string, now: string): RuleResult {
  if (status !== "pending") return fail("substitutionNotPending");
  if (isSubstitutionExpired(expiresAt, now)) return fail("substitutionExpired");
  return ok;
}
