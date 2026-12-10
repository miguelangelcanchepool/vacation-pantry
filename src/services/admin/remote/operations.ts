"use server";

/**
 * Pagos, reembolsos, sustituciones y entregas en modo Supabase (V2 8, 9).
 * Lecturas con RLS; escrituras con las funciones `public.admin_*` o, en
 * entregas, con UPDATE de columnas permitidas (orders.deliver).
 * Los reembolsos de Mercado Pago llaman a la API desde el servidor con
 * MERCADOPAGO_ACCESS_TOKEN y luego registran el resultado con la sesión del
 * administrador (refunds.create se valida en la base).
 */
import { isSubstitutionExpired, refundableCents, type ResponseChannel } from "@/lib/business-rules";
import { getMercadoPago } from "@/lib/payments/mercadopago";
import type { DeliveryRow } from "../deliveries";
import type { PaymentRow } from "../payments";
import type { SubstitutionRow } from "../substitutions";
import type { AdminUser, DeliveryAssignee, DeliverySlot, PricedProduct, Product, ServiceResult } from "../types";
import { dbFailure, ok, remoteContext, rpcFailure } from "./guard";
import {
  mapDelivery,
  mapOrder,
  mapOrderItem,
  mapPayment,
  mapPaymentHistory,
  mapRefund,
  mapSubstitution,
  nameLookup,
  type Row,
} from "./order-mappers";

const UUID = /^[0-9a-f-]{36}$/i;
const ORDER_FIELDS =
  "id, order_number, source, created_by, customer_id, status, payment_status, locale, customer_name, customer_email, customer_phone, property_name, delivery_address, arrival_date, arrival_time, departure_date, guests, delivery_instructions, delivery_date, delivery_slot_id, delivery_slot_label_es, delivery_slot_label_en, delivery_window_start, delivery_window_end, items_subtotal_cents, discount_cents, delivery_fee_cents, total_cents, tax_iva_cents, tax_ieps_cents, tax_base_cents, coupon_id, coupon_code_snapshot, display_currency, exchange_rate_snapshot, placed_at, payment_due_at, paid_at, delivered_at, cancelled_at, cancellation_reason, internal_notes";

// ---------------------------------------------------------------------------
// Pagos y reembolsos
// ---------------------------------------------------------------------------

export async function listPaymentsRemote(): Promise<ServiceResult<PaymentRow[]>> {
  const context = await remoteContext("payments.read");
  if (!context.ok) return context.failure;
  const { supabase } = context;
  const [payments, refunds, history, names] = await Promise.all([
    supabase
      .from("payments")
      .select("*, orders!inner(order_number, status, payment_due_at, customer_name)")
      .order("created_at", { ascending: false })
      .limit(500),
    supabase.from("refunds").select("*").order("created_at"),
    supabase.from("payment_status_history").select("*").order("created_at"),
    nameLookup(supabase),
  ]);
  for (const result of [payments, refunds, history]) if (result.error) return dbFailure(result.error, "listPayments");

  return ok(
    (payments.data as Row[]).map((row) => {
      const payment = mapPayment(row);
      const order = row.orders as Row;
      // Reembolsos aún en curso: ya comprometen saldo (la base aplica la misma regla).
      const inFlight = (refunds.data as Row[])
        .filter((refund) => refund.payment_id === payment.id && (refund.status === "pending" || refund.status === "processing"))
        .reduce((sum, refund) => sum + Number(refund.amount_cents), 0);
      return {
        ...payment,
        orderNumber: String(order.order_number),
        orderStatus: order.status as PaymentRow["orderStatus"],
        orderPaymentDueAt: (order.payment_due_at as string | null) ?? null,
        customerName: String(order.customer_name),
        refundableCents: Math.max(0, refundableCents(payment) - inFlight),
        verifiedByName: payment.verifiedBy ? names(payment.verifiedBy) : null,
        refunds: (refunds.data as Row[])
          .filter((refund) => refund.payment_id === payment.id)
          .map((refund) => {
            const mapped = mapRefund(refund);
            return { ...mapped, requestedByName: mapped.requestedBy ? names(mapped.requestedBy) : null };
          }),
        history: (history.data as Row[]).filter((change) => change.payment_id === payment.id).map(mapPaymentHistory),
      };
    }),
  );
}

/** V2 8.4: se captura el monto recibido y la referencia bancaria. */
export async function verifyTransferRemote(paymentId: string, reference: string, receivedCents: number): Promise<ServiceResult> {
  const context = await remoteContext("payments.verify");
  if (!context.ok) return context.failure;
  if (!UUID.test(paymentId) || !Number.isInteger(receivedCents) || receivedCents <= 0) return { ok: false, code: "invalidValue" };
  if (!reference.trim()) return { ok: false, code: "transferReferenceRequired" };
  const { error } = await context.supabase.rpc("admin_verify_transfer", {
    p_payment_id: paymentId,
    p_received_cents: receivedCents,
    p_reference: reference.trim().slice(0, 120),
    p_note: null,
  });
  return error ? rpcFailure(error, "admin_verify_transfer") : ok(undefined);
}

/** Solicita un reembolso (queda `pending` hasta procesarlo). */
export async function createRefundRemote(paymentId: string, amountCents: number, reason: string): Promise<ServiceResult> {
  const context = await remoteContext("refunds.create");
  if (!context.ok) return context.failure;
  if (!UUID.test(paymentId) || !Number.isInteger(amountCents) || amountCents <= 0) return { ok: false, code: "refundAmountInvalid" };
  if (!reason.trim()) return { ok: false, code: "reasonRequired" };
  const payment = await context.supabase.from("payments").select("order_id").eq("id", paymentId).maybeSingle();
  if (payment.error) return dbFailure(payment.error, "createRefund/payment");
  if (!payment.data) return { ok: false, code: "notFound" };
  const { error } = await context.supabase.rpc("admin_request_refund", {
    p_order_id: payment.data.order_id,
    p_amount_cents: amountCents,
    p_reason: reason.trim().slice(0, 500),
  });
  return error ? rpcFailure(error, "admin_request_refund") : ok(undefined);
}

/**
 * Procesa un reembolso pendiente (V2 8.5):
 * - Transferencia: el administrador hizo el reembolso en su banco y registra la referencia.
 * - Mercado Pago: se solicita a la API con X-Idempotency-Key = refunds.idempotency_key.
 */
export async function processRefundRemote(refundId: string, bankReference: string | null): Promise<ServiceResult> {
  const context = await remoteContext("refunds.create");
  if (!context.ok) return context.failure;
  if (!UUID.test(refundId)) return { ok: false, code: "invalidValue" };
  const { supabase } = context;
  const refund = await supabase
    .from("refunds")
    .select("id, amount_cents, status, idempotency_key, payments!inner(provider_code, provider_payment_id)")
    .eq("id", refundId)
    .maybeSingle();
  if (refund.error) return dbFailure(refund.error, "processRefund/read");
  if (!refund.data) return { ok: false, code: "notFound" };
  const row = refund.data as Row;
  const payment = row.payments as Row;
  if (row.status === "succeeded" || row.status === "failed") return { ok: false, code: "transitionNotAllowed" };

  let status: "processing" | "succeeded" | "failed" = "succeeded";
  let reference = bankReference?.trim() || null;
  if (payment.provider_code === "mercadopago") {
    const provider = getMercadoPago();
    if (!provider || !payment.provider_payment_id) return { ok: false, code: "unavailable" };
    try {
      const result = await provider.refund(String(payment.provider_payment_id), Number(row.amount_cents), String(row.idempotency_key));
      status = result.status;
      reference = result.providerRefundId;
    } catch {
      return { ok: false, code: "unavailable" };
    }
  } else if (!reference) {
    return { ok: false, code: "transferReferenceRequired" };
  }

  const { error } = await supabase.rpc("admin_complete_refund", {
    p_refund_id: refundId,
    p_status: status,
    p_provider_refund_id: reference,
  });
  return error ? rpcFailure(error, "admin_complete_refund") : ok(undefined);
}

/** Marca como fallido un reembolso de transferencia que no se pudo realizar. */
export async function failRefundRemote(refundId: string): Promise<ServiceResult> {
  const context = await remoteContext("refunds.create");
  if (!context.ok) return context.failure;
  if (!UUID.test(refundId)) return { ok: false, code: "invalidValue" };
  const { error } = await context.supabase.rpc("admin_complete_refund", { p_refund_id: refundId, p_status: "failed", p_provider_refund_id: null });
  return error ? rpcFailure(error, "admin_complete_refund") : ok(undefined);
}

// ---------------------------------------------------------------------------
// Sustituciones
// ---------------------------------------------------------------------------

export async function listSubstitutionsRemote(): Promise<ServiceResult<{ rows: SubstitutionRow[]; now: string }>> {
  const context = await remoteContext("orders.read");
  if (!context.ok) return context.failure;
  const { supabase } = context;
  const now = new Date().toISOString();
  const [requests, names] = await Promise.all([
    supabase
      .from("substitution_requests")
      .select("*, orders!inner(order_number, status, customer_name, customer_phone), order_items!substitution_requests_order_item_id_fkey(*)")
      .order("requested_at", { ascending: false })
      .limit(500),
    nameLookup(supabase),
  ]);
  if (requests.error) return dbFailure(requests.error, "listSubstitutions");
  return ok({
    now,
    rows: (requests.data as Row[]).map((row) => {
      const request = mapSubstitution(row);
      const order = row.orders as Row;
      return {
        ...request,
        orderNumber: String(order.order_number),
        orderStatus: order.status as SubstitutionRow["orderStatus"],
        customerName: String(order.customer_name),
        customerPhone: String(order.customer_phone),
        item: mapOrderItem(row.order_items as Row),
        requestedByName: names(request.requestedBy),
        recordedByName: request.responseRecordedBy ? names(request.responseRecordedBy) : null,
        isExpired: request.status === "pending" && isSubstitutionExpired(request.expiresAt, now),
      };
    }),
  });
}

/** Productos activos (por lo tanto publicados y con precio) y disponibles cuyo precio unitario no supera el importe de la línea. */
export async function listSubstituteCandidatesRemote(itemId: string): Promise<ServiceResult<PricedProduct[]>> {
  const context = await remoteContext("orders.operate");
  if (!context.ok) return context.failure;
  if (!UUID.test(itemId)) return ok([]);
  const { supabase } = context;
  const item = await supabase.from("order_items").select("product_id, line_subtotal_cents").eq("id", itemId).maybeSingle();
  if (item.error) return dbFailure(item.error, "listSubstituteCandidates/item");
  if (!item.data) return ok([]);
  const products = await supabase
    .from("products")
    .select(
      "id, slug, sku, category_id, tax_profile_id, name_es, name_en, description_es, description_en, brand, unit_label_es, unit_label_en, price_cents, compare_at_price_cents, availability, max_per_order, is_active, sort_order, updated_at, publication_status, submitted_at, published_at",
    )
    .eq("is_active", true)
    .eq("publication_status", "published")
    .not("price_cents", "is", null)
    .eq("availability", "available")
    .is("deleted_at", null)
    .lte("price_cents", Number(item.data.line_subtotal_cents))
    .order("name_es")
    .limit(200);
  if (products.error) return dbFailure(products.error, "listSubstituteCandidates/products");
  return ok(
    (products.data as Row[])
      .filter((row) => row.id !== item.data!.product_id)
      .map((row) => ({
        id: String(row.id),
        slug: String(row.slug),
        sku: (row.sku as string | null) ?? null,
        categoryId: String(row.category_id),
        taxProfileId: String(row.tax_profile_id),
        name: { es: String(row.name_es), en: String(row.name_en) },
        description: row.description_es ? { es: String(row.description_es), en: String(row.description_en ?? "") } : null,
        brand: (row.brand as string | null) ?? null,
        unitLabel: { es: String(row.unit_label_es), en: String(row.unit_label_en) },
        priceCents: Number(row.price_cents),
        compareAtPriceCents: row.compare_at_price_cents === null ? null : Number(row.compare_at_price_cents),
        availability: row.availability as Product["availability"],
        maxPerOrder: row.max_per_order === null ? null : Number(row.max_per_order),
        isActive: Boolean(row.is_active),
        sortOrder: Number(row.sort_order),
        updatedAt: String(row.updated_at),
        publicationStatus: "published" as const,
        submittedAt: (row.submitted_at as string | null) ?? null,
        publishedAt: (row.published_at as string | null) ?? null,
      })),
  );
}

export async function proposeSubstitutionRemote(input: {
  itemId: string;
  proposedProductId: string | null;
  quantity: number;
}): Promise<ServiceResult> {
  const context = await remoteContext("orders.operate");
  if (!context.ok) return context.failure;
  if (!UUID.test(input.itemId) || (input.proposedProductId !== null && !UUID.test(input.proposedProductId))) {
    return { ok: false, code: "invalidValue" };
  }
  const { error } = await context.supabase.rpc("admin_propose_substitution", {
    p_item_id: input.itemId,
    p_product_id: input.proposedProductId,
    p_quantity: input.proposedProductId ? input.quantity : null,
  });
  return error ? rpcFailure(error, "admin_propose_substitution") : ok(undefined);
}

export async function recordSubstitutionResponseRemote(input: {
  requestId: string;
  decision: "approved" | "rejected";
  channel: ResponseChannel;
  evidence: string;
}): Promise<ServiceResult> {
  const context = await remoteContext("orders.operate");
  if (!context.ok) return context.failure;
  if (!UUID.test(input.requestId)) return { ok: false, code: "invalidValue" };
  // El enlace del cliente responde por su cuenta; aquí solo canales manuales.
  if (input.channel === "link") return { ok: false, code: "invalidValue" };
  const { error } = await context.supabase.rpc("admin_record_substitution_response", {
    p_request_id: input.requestId,
    p_approved: input.decision === "approved",
    p_channel: input.channel,
    p_evidence: input.evidence.trim().slice(0, 1000),
  });
  return error ? rpcFailure(error, "admin_record_substitution_response") : ok(undefined);
}

export async function cancelSubstitutionRemote(requestId: string): Promise<ServiceResult> {
  const context = await remoteContext("orders.operate");
  if (!context.ok) return context.failure;
  if (!UUID.test(requestId)) return { ok: false, code: "invalidValue" };
  const { error } = await context.supabase.rpc("admin_cancel_substitution", { p_request_id: requestId });
  return error ? rpcFailure(error, "admin_cancel_substitution") : ok(undefined);
}

// ---------------------------------------------------------------------------
// Entregas
// ---------------------------------------------------------------------------

export async function listDeliveriesRemote(): Promise<ServiceResult<{ rows: DeliveryRow[]; now: string }>> {
  const context = await remoteContext("orders.read");
  if (!context.ok) return context.failure;
  const { supabase } = context;
  const [orders, deliveries, names] = await Promise.all([
    supabase
      .from("orders")
      .select(ORDER_FIELDS)
      .not("status", "in", "(cancelled,pending_payment)")
      .order("delivery_window_start")
      .limit(500),
    supabase.from("deliveries").select("*"),
    nameLookup(supabase),
  ]);
  for (const result of [orders, deliveries]) if (result.error) return dbFailure(result.error, "listDeliveries");
  return ok({
    now: new Date().toISOString(),
    rows: (orders.data as Row[]).flatMap((row) => {
      const deliveryRow = (deliveries.data as Row[]).find((entry) => entry.order_id === row.id);
      if (!deliveryRow) return [];
      const delivery = mapDelivery(deliveryRow);
      return [
        {
          order: mapOrder(row),
          delivery,
          zone: null,
          assigneeName: delivery.assignee?.kind === "admin" ? names(delivery.assignee.userId) : null,
        },
      ];
    }),
  });
}

export async function listDeliverySlotsRemote(): Promise<ServiceResult<DeliverySlot[]>> {
  const context = await remoteContext("catalog.read");
  if (!context.ok) return context.failure;
  const { data, error } = await context.supabase
    .from("delivery_slots")
    .select("id, code, label_es, label_en, start_time, end_time, is_active")
    .is("deleted_at", null)
    .order("sort_order");
  if (error) return dbFailure(error, "listDeliverySlots");
  return ok(
    (data as Row[]).map((row) => ({
      id: String(row.id),
      code: String(row.code) as DeliverySlot["code"],
      label: { es: String(row.label_es), en: String(row.label_en) },
      startTime: String(row.start_time).slice(0, 5),
      endTime: String(row.end_time).slice(0, 5),
      isActive: Boolean(row.is_active),
    })),
  );
}

/** Administradores visibles para la sesión (RLS de admin_users). */
export async function listAssignableUsersRemote(): Promise<ServiceResult<AdminUser[]>> {
  const context = await remoteContext("orders.deliver");
  if (!context.ok) return context.failure;
  const { data, error } = await context.supabase
    .from("admin_users")
    .select("id, full_name, email, is_active, last_seen_at, created_at, user_roles(role_code)")
    .eq("is_active", true)
    .order("full_name");
  if (error) return dbFailure(error, "listAssignableUsers");
  return ok(
    (data as Row[]).map((row) => ({
      id: String(row.id),
      fullName: String(row.full_name),
      email: String(row.email),
      role: ((row.user_roles as Row[] | null)?.[0]?.role_code === "owner" ? "owner" : "admin") as AdminUser["role"],
      isActive: Boolean(row.is_active),
      lastSeenAt: (row.last_seen_at as string | null) ?? null,
      createdAt: String(row.created_at),
    })),
  );
}

/** V2: el responsable es un administrador (deliveries.assigned_to). */
export async function assignDeliveryRemote(orderId: string, assignee: DeliveryAssignee | null): Promise<ServiceResult> {
  const context = await remoteContext("orders.deliver");
  if (!context.ok) return context.failure;
  if (!UUID.test(orderId)) return { ok: false, code: "invalidValue" };
  if (assignee && assignee.kind !== "admin") return { ok: false, code: "deliveryNotAssignable" };
  const { data, error } = await context.supabase
    .from("deliveries")
    .update({ assigned_to: assignee?.userId ?? null })
    .eq("order_id", orderId)
    .select("order_id");
  if (error) return dbFailure(error, "assignDelivery");
  return data && data.length > 0 ? ok(undefined) : { ok: false, code: "notFound" };
}

/** Datos de la entrega realizada (quién recibió, referencia, notas). */
export async function updateDeliveryDetailsRemote(
  orderId: string,
  details: { receivedByName: string | null; proofReference: string | null; notes: string | null },
): Promise<ServiceResult> {
  const context = await remoteContext("orders.deliver");
  if (!context.ok) return context.failure;
  if (!UUID.test(orderId)) return { ok: false, code: "invalidValue" };
  const clean = (value: string | null, max: number) => (value?.trim() ? value.trim().slice(0, max) : null);
  const { error } = await context.supabase
    .from("deliveries")
    .update({
      received_by_name: clean(details.receivedByName, 120),
      delivery_proof_reference: clean(details.proofReference, 300),
      notes: clean(details.notes, 2000),
    })
    .eq("order_id", orderId);
  return error ? dbFailure(error, "updateDeliveryDetails") : ok(undefined);
}
