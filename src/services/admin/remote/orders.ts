"use server";

/**
 * Pedidos en modo Supabase (V2 4.4, 7.3). Lecturas con la sesión del
 * administrador (RLS orders.read). Los cambios de estado pasan por las
 * funciones `public.admin_*` (permiso validado en la base, bloqueo de fila).
 * Requiere las migraciones 20261208001200–001600.
 */
import type { OrderStatus } from "@/lib/admin/statuses";
import { isItemResolved, shouldExpireUnpaidOrder, type OrderItemStatus } from "@/lib/business-rules";
import type { OrderDetail, OrderSummary } from "../orders";
import type { ServiceResult } from "../types";
import { dbFailure, ok, remoteContext, rpcFailure } from "./guard";
import {
  mapCoupon,
  mapCustomer,
  mapDelivery,
  mapHistory,
  mapOrder,
  mapOrderItem,
  mapPayment,
  mapRefund,
  mapSubstitution,
  nameLookup,
  type Row,
} from "./order-mappers";

const ORDER_COLUMNS =
  "id, order_number, source, created_by, customer_id, status, payment_status, locale, customer_name, customer_email, customer_phone, property_name, delivery_address, arrival_date, arrival_time, departure_date, guests, delivery_instructions, delivery_date, delivery_slot_id, delivery_slot_label_es, delivery_slot_label_en, delivery_window_start, delivery_window_end, items_subtotal_cents, discount_cents, delivery_fee_cents, total_cents, tax_iva_cents, tax_ieps_cents, tax_base_cents, coupon_id, coupon_code_snapshot, display_currency, exchange_rate_snapshot, placed_at, payment_due_at, paid_at, delivered_at, cancelled_at, cancellation_reason, internal_notes";

export async function listOrdersRemote(): Promise<ServiceResult<OrderSummary[]>> {
  const context = await remoteContext("orders.read");
  if (!context.ok) return context.failure;
  const { supabase } = context;

  const [orders, items, substitutions, deliveries, names] = await Promise.all([
    supabase.from("orders").select(ORDER_COLUMNS).order("placed_at", { ascending: false }).limit(500),
    supabase.from("order_items").select("order_id, substitutes_item_id"),
    supabase.from("substitution_requests").select("order_id").eq("status", "pending"),
    supabase.from("deliveries").select("order_id, assigned_to"),
    nameLookup(supabase),
  ]);
  for (const [result, label] of [
    [orders, "orders"],
    [items, "order_items"],
    [substitutions, "substitution_requests"],
    [deliveries, "deliveries"],
  ] as const) {
    if (result.error) return dbFailure(result.error, `listOrders/${label}`);
  }

  return ok(
    (orders.data as Row[]).map((row) => {
      const order = mapOrder(row);
      const delivery = (deliveries.data as Row[]).find((entry) => entry.order_id === order.id);
      return {
        ...order,
        zone: null,
        itemCount: (items.data as Row[]).filter((item) => item.order_id === order.id && !item.substitutes_item_id).length,
        pendingSubstitutions: (substitutions.data as Row[]).filter((sub) => sub.order_id === order.id).length,
        assigneeName: delivery?.assigned_to ? names(String(delivery.assigned_to)) : null,
      };
    }),
  );
}

export async function getOrderDetailRemote(orderNumber: string): Promise<ServiceResult<OrderDetail | null>> {
  const context = await remoteContext("orders.read");
  if (!context.ok) return context.failure;
  const { supabase } = context;

  const order = await supabase.from("orders").select(ORDER_COLUMNS).eq("order_number", orderNumber).maybeSingle();
  if (order.error) return dbFailure(order.error, "getOrderDetail/orders");
  if (!order.data) return ok(null);
  const orderId = String((order.data as Row).id);

  const [items, history, payments, refunds, substitutions, delivery, customer, names] = await Promise.all([
    supabase.from("order_items").select("*").eq("order_id", orderId).order("line_number"),
    supabase.from("order_status_history").select("*").eq("order_id", orderId).order("created_at"),
    // Sin payments.read RLS devuelve una lista vacía.
    supabase.from("payments").select("*").eq("order_id", orderId).order("created_at"),
    supabase.from("refunds").select("*").eq("order_id", orderId).order("created_at"),
    supabase.from("substitution_requests").select("*").eq("order_id", orderId).order("requested_at"),
    supabase.from("deliveries").select("*").eq("order_id", orderId).maybeSingle(),
    supabase.from("customers").select("*").eq("id", String((order.data as Row).customer_id)).maybeSingle(),
    nameLookup(supabase),
  ]);
  for (const result of [items, history, payments, refunds, substitutions, delivery, customer]) {
    if (result.error) return dbFailure(result.error, "getOrderDetail");
  }
  const couponId = (order.data as Row).coupon_id;
  const coupon = couponId ? await supabase.from("coupons").select("*").eq("id", String(couponId)).maybeSingle() : null;

  const mappedOrder = mapOrder(order.data as Row);
  const mappedItems = (items.data as Row[]).map(mapOrderItem);
  const mappedPayments = (payments.data as Row[]).map(mapPayment);
  const mappedDelivery = delivery.data ? mapDelivery(delivery.data as Row) : null;
  const assignee = mappedDelivery?.assignee?.kind === "admin" ? names(mappedDelivery.assignee.userId) : null;
  const now = new Date().toISOString();

  return ok({
    order: {
      ...mappedOrder,
      zone: null,
      itemCount: mappedItems.filter((item) => !item.substitutesItemId).length,
      pendingSubstitutions: (substitutions.data as Row[]).filter((sub) => sub.status === "pending").length,
      assigneeName: assignee,
    },
    items: mappedItems,
    history: (history.data as Row[]).map((row) => {
      const change = mapHistory(row);
      return { ...change, actorName: change.changedBy ? names(change.changedBy) : null };
    }),
    payments: mappedPayments,
    refunds: (refunds.data as Row[]).map(mapRefund),
    substitutions: (substitutions.data as Row[]).map(mapSubstitution),
    delivery: mappedDelivery,
    assigneeName: assignee,
    customer: customer.data ? mapCustomer(customer.data as Row) : null,
    coupon: coupon?.data ? mapCoupon(coupon.data as Row) : null,
    // V2 no tiene directorio operativo de propiedades.
    directoryEntry: null,
    allItemsResolved: mappedItems.filter((item) => !item.substitutesItemId).every((item) => isItemResolved(item.status)),
    isPaymentOverdue: shouldExpireUnpaidOrder({
      status: mappedOrder.status,
      paymentDueAt: mappedOrder.paymentDueAt,
      paymentStatuses: mappedPayments.map((payment) => payment.status),
      now,
    }),
    now,
  });
}

const UUID = /^[0-9a-f-]{36}$/i;

export async function transitionOrderRemote(orderId: string, to: OrderStatus, reason: string): Promise<ServiceResult> {
  // El permiso exacto depende de la transición: lo valida la función de la base.
  const context = await remoteContext("orders.read");
  if (!context.ok) return context.failure;
  if (!UUID.test(orderId)) return { ok: false, code: "invalidValue" };
  const { error } = await context.supabase.rpc("admin_transition_order", {
    p_order_id: orderId,
    p_to: to,
    p_reason: reason.trim() || null,
  });
  return error ? rpcFailure(error, "admin_transition_order") : ok(undefined);
}

export async function setItemStatusRemote(
  itemId: string,
  status: Extract<OrderItemStatus, "pending" | "purchased" | "unavailable">,
): Promise<ServiceResult> {
  const context = await remoteContext("orders.operate");
  if (!context.ok) return context.failure;
  if (!UUID.test(itemId)) return { ok: false, code: "invalidValue" };
  const { error } = await context.supabase.rpc("admin_set_order_item_status", { p_item_id: itemId, p_status: status });
  return error ? rpcFailure(error, "admin_set_order_item_status") : ok(undefined);
}

export async function updateInternalNotesRemote(orderId: string, notes: string): Promise<ServiceResult> {
  const context = await remoteContext("orders.operate");
  if (!context.ok) return context.failure;
  if (!UUID.test(orderId) || notes.length > 4000) return { ok: false, code: "invalidValue" };
  const { error } = await context.supabase
    .from("orders")
    .update({ internal_notes: notes.trim() || null })
    .eq("id", orderId);
  return error ? dbFailure(error, "updateInternalNotes") : ok(undefined);
}
