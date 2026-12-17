/**
 * Servicio de sustituciones (V2 sección 9).
 */
import {
  checkItemSubstitutable,
  checkOrderTransition,
  checkSubstituteProposal,
  checkSubstitutionResponse,
  isSubstitutionExpired,
  priceDifferenceCents,
  substituteLineTotal,
  resolveSubstitution,
  substitutionExpiresAt,
  type ResponseChannel,
  type SubstitutionOutcome,
} from "@/lib/business-rules";
import { commitDemoChange, demoActor, demoNow, newDemoId } from "./_demo/db";
import { applyOrderStatus, applyRefund, approvedPayment, type AuditList } from "./_demo/order-ops";
import { allowed, db, denied, failure, notFound, snapshot, success, userName } from "./core";
import type { DemoDatabase, OrderItem, PricedProduct, ServiceResult, SubstitutionRequest } from "./types";
import { afterWrite, isSupabaseMode, unwrap } from "./mode";
import { listSubstituteCandidatesRemote, listSubstitutionsRemote, proposeSubstitutionRemote, recordSubstitutionResponseRemote } from "./remote/operations";

export type SubstitutionRow = SubstitutionRequest & {
  orderNumber: string;
  orderStatus: import("@/lib/admin/statuses").OrderStatus;
  customerName: string;
  customerPhone: string;
  item: OrderItem;
  requestedByName: string | null;
  recordedByName: string | null;
  isExpired: boolean;
};

export async function listSubstitutions(): Promise<{ rows: SubstitutionRow[]; now: string }> {
  if (isSupabaseMode()) return unwrap(await listSubstitutionsRemote());
  const database = db();
  const now = demoNow();
  const rows = [...database.substitutions]
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))
    .map((request) => {
      const order = database.orders.find((item) => item.id === request.orderId)!;
      return {
        ...request,
        orderNumber: order.orderNumber,
        orderStatus: order.status,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        item: database.orderItems.find((item) => item.id === request.orderItemId)!,
        requestedByName: userName(database, request.requestedBy),
        recordedByName: userName(database, request.responseRecordedBy),
        isExpired: request.status === "pending" && isSubstitutionExpired(request.expiresAt, now),
      };
    });
  return snapshot({ rows, now });
}

/** Productos que se pueden proponer: activos, disponibles y sin superar el importe de la línea. */
export async function listSubstituteCandidates(itemId: string): Promise<PricedProduct[]> {
  if (isSupabaseMode()) return unwrap(await listSubstituteCandidatesRemote(itemId));
  const database = db();
  const item = database.orderItems.find((line) => line.id === itemId);
  if (!item) return [];
  return snapshot(
    database.products.filter(
      (product): product is PricedProduct =>
        product.priceCents !== null &&
        product.publicationStatus === "published" &&
        product.id !== item.productId &&
        product.isActive &&
        product.availability === "available" &&
        checkSubstituteProposal({ originalSubtotalCents: item.lineSubtotalCents, proposed: { unitPriceCents: product.priceCents, quantity: 1 } }).ok,
    ),
  );
}

/** Si ya no quedan propuestas pendientes, el sistema devuelve el pedido a preparación. */
function maybeResume(database: DemoDatabase, orderId: string, now: string, audits: AuditList) {
  const order = database.orders.find((item) => item.id === orderId)!;
  const pending = database.substitutions.some((item) => item.orderId === orderId && item.status === "pending");
  const rule = checkOrderTransition({ from: order.status, to: "preparing", source: "system", context: { hasPendingSubstitutions: pending } });
  if (order.status === "awaiting_substitution_approval" && rule.ok) {
    applyOrderStatus(database, order, "preparing", { userId: null, source: "system" }, null, now, audits);
  }
}

/** Aplica el resultado de una respuesta o vencimiento (tabla de la sección 9). */
function applyOutcome(database: DemoDatabase, request: SubstitutionRequest, outcome: SubstitutionOutcome, userId: string, now: string, audits: AuditList) {
  const item = database.orderItems.find((line) => line.id === request.orderItemId)!;
  const order = database.orders.find((line) => line.id === request.orderId)!;
  const result = resolveSubstitution({
    outcome,
    hasProposedProduct: request.proposedProductId !== null,
    originalLineTotalCents: item.lineTotalCents,
    priceDifferenceCents: request.priceDifferenceCents,
  });
  request.status = outcome;
  item.status = result.originalItemStatus;
  if (result.createsReplacementLine && request.proposedProductId && request.proposedQuantity && request.proposedUnitPriceCents) {
    const product = database.products.find((line) => line.id === request.proposedProductId)!;
    const lines = database.orderItems.filter((line) => line.orderId === order.id);
    const subtotal = request.proposedUnitPriceCents * request.proposedQuantity;
    database.orderItems.push({
      id: newDemoId("oi"),
      orderId: order.id,
      lineNumber: lines.length + 1,
      productId: product.id,
      productName: product.name,
      unitLabel: product.unitLabel,
      sku: product.sku,
      categoryNameEs: item.categoryNameEs,
      quantity: request.proposedQuantity,
      unitPriceCents: request.proposedUnitPriceCents,
      lineSubtotalCents: subtotal,
      lineDiscountCents: subtotal - substituteLineTotal(subtotal, item.lineSubtotalCents, item.lineDiscountCents),
      lineTotalCents: substituteLineTotal(subtotal, item.lineSubtotalCents, item.lineDiscountCents),
      taxProfileCode: item.taxProfileCode,
      status: "purchased",
      substitutesItemId: item.id,
    });
  }
  audits.push({
    action: "update",
    tableName: "substitution_requests",
    recordId: request.id,
    recordLabel: order.orderNumber,
    oldData: { status: "pending" },
    newData: { status: outcome, ...(request.responseChannel ? { response_channel: request.responseChannel } : {}) },
    ...(outcome === "expired" ? { actorUserId: null, actorSource: "system" as const } : {}),
  });
  const payment = approvedPayment(database, order.id);
  if (result.refundCents > 0 && payment) {
    const reason = outcome === "approved" ? "Sustituto más barato" : outcome === "expired" ? "Sustitución vencida: artículo retirado" : "Sustitución rechazada: artículo retirado";
    applyRefund(database, { paymentId: payment.id, amountCents: result.refundCents, reason, substitutionRequestId: request.id, userId }, now, audits);
  }
}

/** Propone un sustituto (o solo retirar el artículo). Nunca sustituye sin autorización. */
export async function proposeSubstitution(input: {
  orderId: string;
  itemId: string;
  proposedProductId: string | null;
  quantity: number;
}): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await proposeSubstitutionRemote(input));
  if (!allowed("orders.operate")) return denied();
  const database = db();
  const actor = demoActor();
  const order = database.orders.find((item) => item.id === input.orderId);
  const item = database.orderItems.find((line) => line.id === input.itemId && line.orderId === input.orderId);
  if (!order || !item) return notFound();
  if (order.status !== "preparing" && order.status !== "awaiting_substitution_approval") return { ok: false, code: "orderNotInPreparation" };
  if (item.substitutesItemId) return { ok: false, code: "itemNotSubstitutable" };
  const open = database.substitutions.some((request) => request.orderItemId === item.id && request.status === "pending");
  const substitutable = checkItemSubstitutable(item.status, open);
  if (!substitutable.ok) return failure(substitutable);

  const product = input.proposedProductId ? database.products.find((line) => line.id === input.proposedProductId) : null;
  if (input.proposedProductId && !product) return notFound();
  // Solo productos publicados, activos y con precio se pueden proponer.
  if (product && (product.priceCents === null || !product.isActive || product.publicationStatus !== "published")) return { ok: false, code: "invalidValue" };
  const proposed = product ? { unitPriceCents: product.priceCents ?? 0, quantity: input.quantity } : null;
  const rule = checkSubstituteProposal({ originalSubtotalCents: item.lineSubtotalCents, proposed });
  if (!rule.ok) return failure(rule);

  commitDemoChange(`Pedido ${order.orderNumber}: sustitución propuesta`, (database, now) => {
    const audits: AuditList = [];
    const request: SubstitutionRequest = {
      id: newDemoId("sub"),
      orderId: order.id,
      orderItemId: item.id,
      proposedProductId: product?.id ?? null,
      proposedName: product?.name ?? null,
      proposedQuantity: proposed?.quantity ?? null,
      proposedUnitPriceCents: proposed?.unitPriceCents ?? null,
      priceDifferenceCents: priceDifferenceCents(item.lineSubtotalCents, proposed, item.lineDiscountCents),
      status: "pending",
      requestedBy: actor.userId,
      requestedAt: now,
      expiresAt: substitutionExpiresAt(now, database.settings.substitutionResponseHours),
      respondedAt: null,
      responseChannel: null,
      responseRecordedBy: null,
      responseEvidence: null,
    };
    database.substitutions.push(request);
    item.status = "unavailable";
    audits.push({ action: "insert", tableName: "substitution_requests", recordId: request.id, recordLabel: order.orderNumber, oldData: null, newData: { order_item: item.productName.es, proposed: product?.name.es ?? null } });
    if (order.status === "preparing") {
      applyOrderStatus(database, order, "awaiting_substitution_approval", { userId: null, source: "system" }, null, now, audits);
    }
    return audits;
  });
  return success(undefined);
}

/** Registra la respuesta del cliente (enlace, WhatsApp, correo o teléfono). */
export async function recordSubstitutionResponse(input: {
  requestId: string;
  decision: "approved" | "rejected";
  channel: ResponseChannel;
  evidence: string;
}): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await recordSubstitutionResponseRemote(input));
  if (!allowed("orders.operate")) return denied();
  const database = db();
  const actor = demoActor();
  const request = database.substitutions.find((item) => item.id === input.requestId);
  if (!request) return notFound();
  const rule = checkSubstitutionResponse(request.status, request.expiresAt, demoNow());
  if (!rule.ok) return failure(rule);
  if (input.channel !== "link" && !input.evidence.trim()) return { ok: false, code: "reasonRequired" };
  const order = database.orders.find((item) => item.id === request.orderId)!;

  commitDemoChange(`Pedido ${order.orderNumber}: respuesta de sustitución`, (database, now) => {
    const audits: AuditList = [];
    request.respondedAt = now;
    request.responseChannel = input.channel;
    request.responseRecordedBy = input.channel === "link" ? null : actor.userId;
    request.responseEvidence = input.evidence.trim() || null;
    applyOutcome(database, request, input.decision, actor.userId, now, audits);
    maybeResume(database, order.id, now, audits);
    return audits;
  });
  return success(undefined);
}

/** Simula la tarea programada "vencer sustituciones" (V2 7.5): retira y reembolsa. */
export async function runSubstitutionExpiryJob(): Promise<ServiceResult<{ expired: number }>> {
  // Modo Supabase: la tarea corre en el servidor (/api/cron/expire), pendiente de D-08.
  if (isSupabaseMode()) return { ok: false, code: "unavailable" };
  const database = db();
  const now = demoNow();
  const due = database.substitutions.filter((request) => request.status === "pending" && isSubstitutionExpired(request.expiresAt, now));
  if (due.length === 0) return success({ expired: 0 });
  const actor = demoActor();

  commitDemoChange(`Tarea: vencer ${due.length} sustitución(es)`, (database, stamp) => {
    const audits: AuditList = [];
    for (const request of due) applyOutcome(database, request, "expired", actor.userId, stamp, audits);
    for (const orderId of new Set(due.map((request) => request.orderId))) maybeResume(database, orderId, stamp, audits);
    return audits.map((entry) => ({ ...entry, actorUserId: null, actorSource: "system" as const }));
  });
  return success({ expired: due.length });
}
