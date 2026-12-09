/**
 * Servicio de pedidos. Consultas y operaciones del módulo Pedidos.
 */
import type { OrderStatus } from "@/lib/admin/statuses";
import {
  checkOrderTransition,
  isItemResolved,
  shouldExpireUnpaidOrder,
  type OrderItemStatus,
} from "@/lib/business-rules";
import { commitDemoChange, demoActor, demoNow } from "./_demo/db";
import { applyOrderStatus, applyRefund, approvedPayment, refreshOrderPaymentStatus, updateRedemption, type AuditList } from "./_demo/order-ops";
import { allowed, db, denied, failure, notFound, snapshot, success, userName, zoneForProperty } from "./core";
import type {
  Coupon,
  Customer,
  Delivery,
  DemoDatabase,
  DirectoryEntry,
  Order,
  OrderItem,
  OrderStatusChange,
  Payment,
  Refund,
  ServiceResult,
  SubstitutionRequest,
  Zone,
} from "./types";
import { afterWrite, isSupabaseMode, unwrap } from "./mode";
import { getOrderDetailRemote, listOrdersRemote, setItemStatusRemote, transitionOrderRemote, updateInternalNotesRemote } from "./remote/orders";

export type OrderSummary = Order & {
  zone: Zone | null;
  itemCount: number;
  pendingSubstitutions: number;
  assigneeName: string | null;
};

function summarize(database: DemoDatabase, order: Order): OrderSummary {
  const delivery = database.deliveries.find((item) => item.orderId === order.id);
  return {
    ...order,
    zone: zoneForProperty(database, order.propertyName),
    itemCount: database.orderItems.filter((item) => item.orderId === order.id && !item.substitutesItemId).length,
    pendingSubstitutions: database.substitutions.filter((item) => item.orderId === order.id && item.status === "pending").length,
    assigneeName: assigneeName(database, delivery ?? null),
  };
}

export function assigneeName(database: DemoDatabase, delivery: Delivery | null): string | null {
  if (!delivery?.assignee) return null;
  return delivery.assignee.kind === "external" ? delivery.assignee.name : userName(database, delivery.assignee.userId);
}

export async function listOrders(): Promise<OrderSummary[]> {
  if (isSupabaseMode()) return unwrap(await listOrdersRemote());
  const database = db();
  return snapshot(
    [...database.orders].sort((a, b) => b.placedAt.localeCompare(a.placedAt)).map((order) => summarize(database, order)),
  );
}

export type OrderDetail = {
  order: OrderSummary;
  items: OrderItem[];
  history: Array<OrderStatusChange & { actorName: string | null }>;
  payments: Payment[];
  refunds: Refund[];
  substitutions: SubstitutionRequest[];
  delivery: Delivery | null;
  assigneeName: string | null;
  customer: Customer | null;
  coupon: Coupon | null;
  directoryEntry: DirectoryEntry | null;
  allItemsResolved: boolean;
  isPaymentOverdue: boolean;
  now: string;
};

export async function getOrderDetail(orderNumber: string): Promise<OrderDetail | null> {
  if (isSupabaseMode()) return unwrap(await getOrderDetailRemote(orderNumber));
  const database = db();
  const order = database.orders.find((item) => item.orderNumber === orderNumber);
  if (!order) return null;
  const items = database.orderItems.filter((item) => item.orderId === order.id);
  const payments = database.payments.filter((item) => item.orderId === order.id);
  const delivery = database.deliveries.find((item) => item.orderId === order.id) ?? null;
  const now = demoNow();
  return snapshot({
    order: summarize(database, order),
    items,
    history: database.orderHistory
      .filter((item) => item.orderId === order.id)
      .map((item) => ({ ...item, actorName: userName(database, item.changedBy) })),
    payments,
    refunds: database.refunds.filter((item) => item.orderId === order.id),
    substitutions: database.substitutions.filter((item) => item.orderId === order.id),
    delivery,
    assigneeName: assigneeName(database, delivery),
    customer: database.customers.find((item) => item.id === order.customerId) ?? null,
    coupon: database.coupons.find((item) => item.id === order.couponId) ?? null,
    directoryEntry: database.directory.find((item) => item.name === order.propertyName) ?? null,
    allItemsResolved: items.filter((item) => !item.substitutesItemId).every((item) => isItemResolved(item.status)),
    isPaymentOverdue: shouldExpireUnpaidOrder({
      status: order.status,
      paymentDueAt: order.paymentDueAt,
      paymentStatuses: payments.map((item) => item.status),
      now,
    }),
    now,
  });
}

/**
 * Cambio de estado manual. Al cancelar: reembolso automático de lo cobrado,
 * cupón liberado si no hubo pago, intentos de pago pendientes cancelados y
 * sustituciones abiertas canceladas.
 */
export async function transitionOrder(orderId: string, to: OrderStatus, reason = ""): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await transitionOrderRemote(orderId, to, reason));
  const database = db();
  const actor = demoActor();
  const order = database.orders.find((item) => item.id === orderId);
  if (!order) return notFound();
  const items = database.orderItems.filter((item) => item.orderId === order.id && !item.substitutesItemId);
  const rule = checkOrderTransition({
    from: order.status,
    to,
    source: "admin",
    role: actor.role,
    reason,
    context: {
      allItemsResolved: items.every((item) => isItemResolved(item.status)),
      hasPendingSubstitutions: database.substitutions.some((item) => item.orderId === order.id && item.status === "pending"),
    },
  });
  if (!rule.ok) return failure(rule);

  const paid = approvedPayment(database, order.id);
  if (to === "cancelled" && paid && !allowed("refunds.create")) return denied();

  commitDemoChange(`Pedido ${order.orderNumber}: ${to}`, (database, now) => {
    const audits: AuditList = [];
    const delivery = database.deliveries.find((item) => item.orderId === order.id);
    if (to === "out_for_delivery" && delivery) delivery.dispatchedAt = now;
    if (to === "delivered" && delivery) delivery.deliveredAt = now;
    if (to === "ready_for_delivery" && order.status === "out_for_delivery" && delivery) delivery.dispatchedAt = null;
    applyOrderStatus(database, order, to, { userId: actor.userId, source: "admin" }, reason.trim() || null, now, audits);

    if (to === "cancelled") {
      for (const request of database.substitutions) {
        if (request.orderId === order.id && request.status === "pending") request.status = "cancelled";
      }
      for (const payment of database.payments) {
        if (payment.orderId === order.id && (payment.status === "pending" || payment.status === "in_process")) {
          const before = payment.status;
          payment.status = "cancelled";
          database.paymentHistory.push({ id: `psh-${payment.id}-${now}`, paymentId: payment.id, fromStatus: before, toStatus: "cancelled", source: "admin", changedBy: actor.userId, createdAt: now });
        }
      }
      if (paid) {
        const refundable = (paid.capturedAmountCents ?? 0) - paid.refundedAmountCents;
        if (refundable > 0) {
          applyRefund(database, { paymentId: paid.id, amountCents: refundable, reason: `Cancelación: ${reason.trim()}`, substitutionRequestId: null, userId: actor.userId }, now, audits);
        }
      } else {
        updateRedemption(database, order.id, "released");
      }
      refreshOrderPaymentStatus(database, order);
    }
    return audits;
  });
  return success(undefined);
}

/** Marca una línea como comprada / no disponible / pendiente durante la preparación. */
export async function setItemStatus(orderId: string, itemId: string, status: Extract<OrderItemStatus, "pending" | "purchased" | "unavailable">): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await setItemStatusRemote(itemId, status));
  if (!allowed("orders.operate")) return denied();
  const database = db();
  const order = database.orders.find((item) => item.id === orderId);
  const item = database.orderItems.find((line) => line.id === itemId && line.orderId === orderId);
  if (!order || !item) return notFound();
  if (order.status !== "preparing" && order.status !== "awaiting_substitution_approval") return { ok: false, code: "orderNotInPreparation" };
  if (item.substitutesItemId || item.status === "substituted" || item.status === "removed") return { ok: false, code: "itemNotSubstitutable" };
  if (database.substitutions.some((request) => request.orderItemId === item.id && request.status === "pending"))
    return { ok: false, code: "substitutionAlreadyOpen" };

  commitDemoChange(`Pedido ${order.orderNumber}: artículo ${item.productName.es}`, () => {
    const old = item.status;
    item.status = status;
    return [{ action: "update", tableName: "order_items", recordId: item.id, recordLabel: order.orderNumber, oldData: { status: old }, newData: { status } }];
  });
  return success(undefined);
}

export async function updateInternalNotes(orderId: string, notes: string): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await updateInternalNotesRemote(orderId, notes));
  if (!allowed("orders.operate")) return denied();
  const order = db().orders.find((item) => item.id === orderId);
  if (!order) return notFound();
  commitDemoChange(`Pedido ${order.orderNumber}: notas internas`, () => {
    const old = order.internalNotes;
    order.internalNotes = notes.trim() || null;
    return [{ action: "update", tableName: "orders", recordId: order.id, recordLabel: order.orderNumber, oldData: { internal_notes: old }, newData: { internal_notes: order.internalNotes } }];
  });
  return success(undefined);
}

/**
 * Simula la tarea programada "vencer pedidos sin pago" (V2 7.5). La ejecuta
 * el SISTEMA, no el administrador: aquí solo se dispara para la demostración.
 */
export async function runUnpaidExpiryJob(): Promise<ServiceResult<{ expired: string[] }>> {
  // Modo Supabase: la tarea corre en el servidor (/api/cron/expire), pendiente de D-06.
  if (isSupabaseMode()) return { ok: false, code: "unavailable" };
  const database = db();
  const now = demoNow();
  const due = database.orders.filter((order) =>
    shouldExpireUnpaidOrder({
      status: order.status,
      paymentDueAt: order.paymentDueAt,
      paymentStatuses: database.payments.filter((payment) => payment.orderId === order.id).map((payment) => payment.status),
      now,
    }),
  );
  if (due.length === 0) return success({ expired: [] });

  commitDemoChange(`Tarea: vencer ${due.length} pedido(s) sin pago`, (database, stamp) => {
    const audits: AuditList = [];
    for (const order of due) {
      applyOrderStatus(database, order, "cancelled", { userId: null, source: "system" }, "Vencido sin pago.", stamp, audits);
      for (const payment of database.payments) {
        if (payment.orderId === order.id && payment.status === "pending") {
          payment.status = "cancelled";
          database.paymentHistory.push({ id: `psh-${payment.id}-${stamp}`, paymentId: payment.id, fromStatus: "pending", toStatus: "cancelled", source: "system", changedBy: null, createdAt: stamp });
        }
      }
      updateRedemption(database, order.id, "released");
      refreshOrderPaymentStatus(database, order);
    }
    return audits.map((entry) => ({ ...entry, actorUserId: null, actorSource: "system" as const }));
  });
  return success({ expired: due.map((order) => order.orderNumber) });
}
