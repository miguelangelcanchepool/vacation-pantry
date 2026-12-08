/**
 * Operaciones internas de la demostración que en Supabase vivirán en el
 * servidor (`private.transition_order_status()`, reembolsos, cupones). Se
 * llaman desde dentro de `commitDemoChange`, con la base ya bloqueada.
 */
import type { OrderStatus } from "@/lib/admin/statuses";
import { paymentStatusAfterRefund, summarizeOrderPaymentStatus, type ActorSource } from "@/lib/business-rules";
import type { DemoDatabase, Order } from "../types";
import { newDemoId, type AuditDraft } from "./db";

export type AuditList = AuditDraft[];

/** Aplica un cambio de estado ya validado (fechas, historial, auditoría). */
export function applyOrderStatus(
  database: DemoDatabase,
  order: Order,
  to: OrderStatus,
  actor: { userId: string | null; source: ActorSource },
  reason: string | null,
  now: string,
  audits: AuditList,
) {
  const from = order.status;
  order.status = to;
  if (to === "payment_confirmed") order.paidAt = now;
  if (to === "delivered") order.deliveredAt = now;
  if (to === "cancelled") {
    order.cancelledAt = now;
    order.cancellationReason = reason;
  }
  database.orderHistory.push({
    id: newDemoId("osh"),
    orderId: order.id,
    fromStatus: from,
    toStatus: to,
    changedBy: actor.userId,
    source: actor.source,
    reason,
    createdAt: now,
  });
  audits.push({
    action: "status_change",
    tableName: "orders",
    recordId: order.id,
    recordLabel: order.orderNumber,
    oldData: { status: from },
    newData: { status: to, ...(reason ? { reason } : {}) },
    actorUserId: actor.userId,
    actorSource: actor.source,
  });
}

/** Recalcula `orders.payment_status` (resumen de sus pagos). */
export function refreshOrderPaymentStatus(database: DemoDatabase, order: Order) {
  order.paymentStatus = summarizeOrderPaymentStatus(database.payments.filter((payment) => payment.orderId === order.id));
}

/** Crea un reembolso (en la demostración se marca como exitoso de inmediato). */
export function applyRefund(
  database: DemoDatabase,
  input: { paymentId: string; amountCents: number; reason: string; substitutionRequestId: string | null; userId: string },
  now: string,
  audits: AuditList,
) {
  const payment = database.payments.find((item) => item.id === input.paymentId)!;
  const order = database.orders.find((item) => item.id === payment.orderId)!;
  const refundId = newDemoId("ref");
  database.refunds.push({
    id: refundId,
    paymentId: payment.id,
    orderId: order.id,
    amountCents: input.amountCents,
    reason: input.reason,
    substitutionRequestId: input.substitutionRequestId,
    status: "succeeded",
    requestedBy: input.userId,
    processedAt: now,
    createdAt: now,
  });
  const before = payment.status;
  payment.refundedAmountCents += input.amountCents;
  payment.status = paymentStatusAfterRefund(payment.capturedAmountCents ?? 0, payment.refundedAmountCents);
  database.paymentHistory.push({
    id: newDemoId("psh"),
    paymentId: payment.id,
    fromStatus: before,
    toStatus: payment.status,
    source: "admin",
    changedBy: input.userId,
    createdAt: now,
  });
  refreshOrderPaymentStatus(database, order);
  audits.push({
    action: "insert",
    tableName: "refunds",
    recordId: refundId,
    recordLabel: order.orderNumber,
    oldData: null,
    newData: { amount_cents: input.amountCents, reason: input.reason },
  });
}

/** El pago aprobado del pedido (como máximo uno, V2 8.6). */
export function approvedPayment(database: DemoDatabase, orderId: string) {
  return database.payments.find(
    (payment) => payment.orderId === orderId && (payment.status === "approved" || payment.status === "partially_refunded"),
  );
}

/** Cupón: `released` si se cancela sin pago; `confirmed` al aprobarse el pago. */
export function updateRedemption(database: DemoDatabase, orderId: string, status: "confirmed" | "released") {
  const redemption = database.couponRedemptions.find((item) => item.orderId === orderId);
  if (redemption && redemption.status === "reserved") redemption.status = status;
}
