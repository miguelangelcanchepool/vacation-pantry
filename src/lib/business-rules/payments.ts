/**
 * Pagos y reembolsos (V2 6.3, 8.1 y 8.5). El estado del pago es independiente
 * del estado del pedido.
 */
import type { PaymentStatus } from "@/lib/admin/statuses";
import { fail, ok, type RuleResult } from "./result";

/** Transiciones de un intento de pago (8.1). */
export const PAYMENT_TRANSITIONS: Readonly<Record<PaymentStatus, readonly PaymentStatus[]>> = {
  pending: ["in_process", "approved", "rejected", "cancelled"],
  in_process: ["approved", "rejected"],
  approved: ["partially_refunded", "refunded"],
  partially_refunded: ["partially_refunded", "refunded"],
  rejected: [],
  cancelled: [],
  refunded: [],
};

export function canPaymentTransition(from: PaymentStatus, to: PaymentStatus): boolean {
  return PAYMENT_TRANSITIONS[from].includes(to);
}

export type PaymentFacts = {
  status: PaymentStatus;
  providerCode: string;
  currency: string;
  capturedAmountCents: number | null;
  refundedAmountCents: number;
  createdAt: string;
};

const SETTLED: PaymentStatus[] = ["approved", "partially_refunded", "refunded"];

/**
 * Resumen del pedido (`orders.payment_status`, 8.1): el del pago aprobado
 * (con sus reembolsos) o, si no hay, el del intento más reciente.
 */
export function summarizeOrderPaymentStatus(payments: PaymentFacts[]): PaymentStatus {
  const settled = payments.find((payment) => SETTLED.includes(payment.status));
  if (settled) return settled.status;
  const latest = [...payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return latest?.status ?? "pending";
}

/** Condición para `payment_confirmed` (6.3.2): aprobado, por el total y en MXN. */
export function isApprovedForTotal(payment: PaymentFacts, orderTotalCents: number): boolean {
  return payment.status === "approved" && payment.currency === "MXN" && payment.capturedAmountCents === orderTotalCents;
}

/** Verificación manual de una transferencia (6.3.4, permiso `payments.verify`). */
export function checkTransferVerification(payment: PaymentFacts, reference: string): RuleResult {
  if (payment.providerCode !== "bank_transfer") return fail("paymentNotVerifiable");
  if (payment.status !== "pending" && payment.status !== "in_process") return fail("paymentNotVerifiable");
  if (!reference.trim()) return fail("transferReferenceRequired");
  return ok;
}

export function refundableCents(payment: PaymentFacts): number {
  if (payment.status !== "approved" && payment.status !== "partially_refunded") return 0;
  return Math.max(0, (payment.capturedAmountCents ?? 0) - payment.refundedAmountCents);
}

/** Un reembolso no puede superar lo cobrado menos lo ya reembolsado. */
export function checkRefund(payment: PaymentFacts, amountCents: number, reason: string): RuleResult {
  if (payment.status !== "approved" && payment.status !== "partially_refunded") return fail("paymentNotRefundable");
  if (!Number.isInteger(amountCents) || amountCents <= 0) return fail("refundAmountInvalid");
  if (amountCents > refundableCents(payment)) return fail("refundExceedsCaptured", { max: refundableCents(payment) });
  if (!reason.trim()) return fail("reasonRequired");
  return ok;
}

export function paymentStatusAfterRefund(capturedAmountCents: number, refundedAmountCents: number): PaymentStatus {
  return refundedAmountCents >= capturedAmountCents ? "refunded" : "partially_refunded";
}
