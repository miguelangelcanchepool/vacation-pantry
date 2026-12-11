/**
 * Servicio de pagos y reembolsos. Sin pagos reales: Mercado Pago y las
 * transferencias se simulan en memoria.
 */
import {
  checkOrderTransition,
  checkRefund,
  checkTransferVerification,
  isApprovedForTotal,
  refundableCents,
} from "@/lib/business-rules";
import { commitDemoChange, demoActor } from "./_demo/db";
import { applyOrderStatus, applyRefund, refreshOrderPaymentStatus, updateRedemption, type AuditList } from "./_demo/order-ops";
import { allowed, db, denied, failure, notFound, snapshot, success, userName } from "./core";
import type { DemoDatabase, Payment, PaymentStatusChange, Refund, ServiceResult } from "./types";
import { afterWrite, isSupabaseMode, unwrap } from "./mode";
import { createRefundRemote, failRefundRemote, listPaymentsRemote, processRefundRemote, verifyTransferRemote } from "./remote/operations";

export type PaymentRow = Payment & {
  orderNumber: string;
  orderStatus: import("@/lib/admin/statuses").OrderStatus;
  orderPaymentDueAt: string | null;
  customerName: string;
  refundableCents: number;
  verifiedByName: string | null;
  refunds: Array<Refund & { requestedByName: string | null }>;
  history: PaymentStatusChange[];
};

function row(database: DemoDatabase, payment: Payment): PaymentRow {
  const order = database.orders.find((item) => item.id === payment.orderId)!;
  return {
    ...payment,
    orderNumber: order.orderNumber,
    orderStatus: order.status,
    orderPaymentDueAt: order.paymentDueAt,
    customerName: order.customerName,
    refundableCents: refundableCents(payment),
    verifiedByName: userName(database, payment.verifiedBy),
    refunds: database.refunds
      .filter((refund) => refund.paymentId === payment.id)
      .map((refund) => ({ ...refund, requestedByName: userName(database, refund.requestedBy) })),
    history: database.paymentHistory.filter((change) => change.paymentId === payment.id),
  };
}

export async function listPayments(): Promise<PaymentRow[]> {
  if (isSupabaseMode()) return unwrap(await listPaymentsRemote());
  const database = db();
  return snapshot([...database.payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((payment) => row(database, payment)));
}

/** Aprueba un pago y, si cubre el total, confirma el pedido. */
function approve(database: DemoDatabase, payment: Payment, source: "admin" | "webhook", userId: string | null, now: string, audits: AuditList) {
  const order = database.orders.find((item) => item.id === payment.orderId)!;
  const before = payment.status;
  payment.status = "approved";
  payment.capturedAmountCents = payment.amountCents;
  payment.approvedAt = now;
  if (source === "admin") {
    payment.verifiedBy = userId;
    payment.verifiedAt = now;
  }
  database.paymentHistory.push({ id: `psh-${payment.id}-${now}`, paymentId: payment.id, fromStatus: before, toStatus: "approved", source, changedBy: userId, createdAt: now });
  audits.push({
    action: "update",
    tableName: "payments",
    recordId: payment.id,
    recordLabel: order.orderNumber,
    oldData: { status: before },
    newData: { status: "approved", ...(payment.transferReference ? { transfer_reference: payment.transferReference } : {}) },
    actorUserId: userId,
    actorSource: source,
  });
  refreshOrderPaymentStatus(database, order);

  const rule = checkOrderTransition({
    from: order.status,
    to: "payment_confirmed",
    source: source === "webhook" ? "webhook" : "admin",
    role: demoActor().role,
    context: { hasApprovedPaymentForTotal: isApprovedForTotal(payment, order.totalCents) },
  });
  if (rule.ok) {
    applyOrderStatus(database, order, "payment_confirmed", { userId, source }, null, now, audits);
    updateRedemption(database, order.id, "confirmed");
  }
}

/** Verificación manual de una transferencia (`payments.verify`). */
export async function verifyTransfer(paymentId: string, reference: string, receivedCents?: number): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await verifyTransferRemote(paymentId, reference, receivedCents ?? 0));
  if (!allowed("payments.verify")) return denied();
  const database = db();
  const payment = database.payments.find((item) => item.id === paymentId);
  if (!payment) return notFound();
  const order = database.orders.find((item) => item.id === payment.orderId)!;
  const rule = checkTransferVerification(payment, reference);
  if (!rule.ok) return failure(rule);
  if (order.status !== "pending_payment") return { ok: false, code: "paymentNotVerifiable" };
  const actor = demoActor();

  commitDemoChange(`Pago ${order.orderNumber}: transferencia verificada`, (database, now) => {
    const audits: AuditList = [];
    payment.transferReference = reference.trim();
    approve(database, payment, "admin", actor.userId, now, audits);
    return audits;
  });
  return success(undefined);
}

/**
 * SIMULACIÓN de una notificación aprobada de Mercado Pago. En producción solo
 * el servidor marca un pago como aprobado, tras consultar la API (V2 6.3.3).
 */
export async function simulateMercadoPagoApproval(paymentId: string): Promise<ServiceResult> {
  // Solo demostración: en modo real el pago lo confirma el webhook.
  if (isSupabaseMode()) return { ok: false, code: "forbidden" };
  const database = db();
  const payment = database.payments.find((item) => item.id === paymentId);
  if (!payment) return notFound();
  const order = database.orders.find((item) => item.id === payment.orderId)!;
  if (payment.providerCode !== "mercadopago" || (payment.status !== "pending" && payment.status !== "in_process") || order.status !== "pending_payment")
    return { ok: false, code: "paymentNotVerifiable" };

  commitDemoChange(`Pago ${order.orderNumber}: notificación simulada de Mercado Pago`, (database, now) => {
    const audits: AuditList = [];
    payment.providerPaymentId = payment.providerPaymentId ?? `DEMO-MP-${order.orderNumber}`;
    approve(database, payment, "webhook", null, now, audits);
    return audits;
  });
  return success(undefined);
}

/** Reembolso manual (`refunds.create`). */
export async function createRefund(paymentId: string, amountCents: number, reason: string): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await createRefundRemote(paymentId, amountCents, reason));
  if (!allowed("refunds.create")) return denied();
  const database = db();
  const payment = database.payments.find((item) => item.id === paymentId);
  if (!payment) return notFound();
  const rule = checkRefund(payment, amountCents, reason);
  if (!rule.ok) return failure(rule);
  const order = database.orders.find((item) => item.id === payment.orderId)!;
  const actor = demoActor();

  commitDemoChange(`Pago ${order.orderNumber}: reembolso`, (database, now) => {
    const audits: AuditList = [];
    applyRefund(database, { paymentId, amountCents, reason: reason.trim(), substitutionRequestId: null, userId: actor.userId }, now, audits);
    return audits;
  });
  return success(undefined);
}

/**
 * Procesa un reembolso pendiente (solo modo Supabase; en la demostración los
 * reembolsos se completan al crearse). Transferencia: referencia del banco.
 * Mercado Pago: se solicita a la API desde el servidor.
 */
export async function processRefund(refundId: string, bankReference: string | null): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await processRefundRemote(refundId, bankReference));
  return { ok: false, code: "unavailable" };
}

export async function failRefund(refundId: string): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await failRefundRemote(refundId));
  return { ok: false, code: "unavailable" };
}

/** Aviso de pago confirmado por WhatsApp (wa.me); ver payment-whatsapp.ts. */
export { preparePaymentWhatsApp } from "./payment-whatsapp";
export type { PaymentWhatsApp } from "./payment-whatsapp";
