import "server-only";
/**
 * Conversión de filas de Supabase (snake_case) a los tipos del portal.
 * Los importes `bigint` llegan como número; se normalizan con Number().
 */
import type { OrderStatus, PaymentStatus } from "@/lib/admin/statuses";
import type { ActorSource, OrderItemStatus, ResponseChannel, SubstitutionStatus } from "@/lib/business-rules";
import type {
  Coupon,
  Customer,
  Delivery,
  Order,
  OrderItem,
  OrderStatusChange,
  Payment,
  PaymentStatusChange,
  Refund,
  RefundStatus,
  SubstitutionRequest,
} from "../types";
import type { RemoteClient } from "./guard";

export type Row = Record<string, unknown>;

const num = (value: unknown): number => Number(value ?? 0);
const numOrNull = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));
const str = (value: unknown): string | null => (value === null || value === undefined ? null : String(value));

export function mapOrder(row: Row): Order {
  return {
    id: String(row.id),
    orderNumber: String(row.order_number),
    source: row.source === "admin" ? "admin" : "online",
    createdBy: str(row.created_by),
    customerId: String(row.customer_id),
    status: row.status as OrderStatus,
    paymentStatus: row.payment_status as PaymentStatus,
    locale: row.locale === "en" ? "en" : "es",
    customerName: String(row.customer_name),
    customerEmail: String(row.customer_email),
    customerPhone: String(row.customer_phone),
    propertyName: String(row.property_name),
    deliveryAddress: String(row.delivery_address),
    arrivalDate: String(row.arrival_date),
    arrivalTime: str(row.arrival_time)?.slice(0, 5) ?? null,
    departureDate: String(row.departure_date),
    guests: row.guests === null || row.guests === undefined ? null : num(row.guests),
    deliveryInstructions: str(row.delivery_instructions),
    deliveryDate: String(row.delivery_date),
    deliverySlotId: String(row.delivery_slot_id),
    deliverySlotLabel: { es: String(row.delivery_slot_label_es), en: String(row.delivery_slot_label_en) },
    deliveryWindowStart: String(row.delivery_window_start),
    deliveryWindowEnd: String(row.delivery_window_end),
    itemsSubtotalCents: num(row.items_subtotal_cents),
    discountCents: num(row.discount_cents),
    deliveryFeeCents: numOrNull(row.delivery_fee_cents),
    totalCents: num(row.total_cents),
    taxIvaCents: numOrNull(row.tax_iva_cents),
    taxIepsCents: numOrNull(row.tax_ieps_cents),
    taxBaseCents: numOrNull(row.tax_base_cents),
    couponId: str(row.coupon_id),
    couponCodeSnapshot: str(row.coupon_code_snapshot),
    displayCurrency: row.display_currency === "USD" ? "USD" : "MXN",
    exchangeRateSnapshot: numOrNull(row.exchange_rate_snapshot),
    placedAt: String(row.placed_at),
    paymentDueAt: str(row.payment_due_at),
    paidAt: str(row.paid_at),
    deliveredAt: str(row.delivered_at),
    cancelledAt: str(row.cancelled_at),
    cancellationReason: str(row.cancellation_reason),
    internalNotes: str(row.internal_notes),
  };
}

export function mapOrderItem(row: Row): OrderItem {
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    lineNumber: num(row.line_number),
    productId: str(row.product_id),
    productName: { es: String(row.product_name_es), en: String(row.product_name_en) },
    unitLabel: { es: str(row.unit_label_es) ?? "", en: str(row.unit_label_en) ?? "" },
    sku: str(row.sku),
    categoryNameEs: str(row.category_name_es) ?? "",
    quantity: num(row.quantity),
    unitPriceCents: num(row.unit_price_cents),
    lineSubtotalCents: num(row.line_subtotal_cents),
    lineDiscountCents: num(row.line_discount_cents),
    lineTotalCents: num(row.line_total_cents),
    taxProfileCode: String(row.tax_profile_code),
    status: row.status as OrderItemStatus,
    substitutesItemId: str(row.substitutes_item_id),
  };
}

export function mapHistory(row: Row): OrderStatusChange {
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    fromStatus: (row.from_status as OrderStatus | null) ?? null,
    toStatus: row.to_status as OrderStatus,
    changedBy: str(row.changed_by),
    source: row.source as ActorSource,
    reason: str(row.reason),
    createdAt: String(row.created_at),
  };
}

export function mapPayment(row: Row): Payment {
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    providerCode: row.provider_code === "mercadopago" ? "mercadopago" : "bank_transfer",
    method: row.method === "checkout_pro" ? "checkout_pro" : "bank_transfer",
    status: row.status as PaymentStatus,
    amountCents: num(row.amount_cents),
    currency: "MXN",
    capturedAmountCents: numOrNull(row.captured_amount_cents),
    refundedAmountCents: num(row.refunded_amount_cents),
    providerPaymentId: str(row.provider_payment_id),
    transferReference: str(row.transfer_reference),
    proofChannel: row.proof_channel === "email" ? "email" : "whatsapp",
    verifiedBy: str(row.verified_by),
    verifiedAt: str(row.verified_at),
    approvedAt: str(row.approved_at),
    createdAt: String(row.created_at),
  };
}

export function mapPaymentHistory(row: Row): PaymentStatusChange {
  return {
    id: String(row.id),
    paymentId: String(row.payment_id),
    fromStatus: (row.from_status as PaymentStatus | null) ?? null,
    toStatus: row.to_status as PaymentStatus,
    source: row.source as PaymentStatusChange["source"],
    changedBy: str(row.changed_by),
    createdAt: String(row.created_at),
  };
}

export function mapRefund(row: Row): Refund {
  return {
    id: String(row.id),
    paymentId: String(row.payment_id),
    orderId: String(row.order_id),
    amountCents: num(row.amount_cents),
    reason: String(row.reason),
    substitutionRequestId: str(row.substitution_request_id),
    status: row.status as RefundStatus,
    requestedBy: str(row.requested_by) ?? "",
    processedAt: str(row.processed_at),
    createdAt: String(row.created_at),
  };
}

export function mapSubstitution(row: Row): SubstitutionRequest {
  const hasProposal = row.proposed_name_es !== null && row.proposed_name_es !== undefined;
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    orderItemId: String(row.order_item_id),
    proposedProductId: str(row.proposed_product_id),
    proposedName: hasProposal ? { es: String(row.proposed_name_es), en: String(row.proposed_name_en ?? row.proposed_name_es) } : null,
    proposedQuantity: numOrNull(row.proposed_quantity),
    proposedUnitPriceCents: numOrNull(row.proposed_unit_price_cents),
    priceDifferenceCents: num(row.price_difference_cents),
    status: row.status as SubstitutionStatus,
    requestedBy: String(row.requested_by),
    requestedAt: String(row.requested_at),
    expiresAt: String(row.expires_at),
    respondedAt: str(row.responded_at),
    responseChannel: (row.response_channel as ResponseChannel | null) ?? null,
    responseRecordedBy: str(row.response_recorded_by),
    responseEvidence: str(row.response_evidence),
  };
}

export function mapDelivery(row: Row): Delivery {
  return {
    orderId: String(row.order_id),
    // V2: el responsable es siempre un administrador (sin externos).
    assignee: row.assigned_to ? { kind: "admin", userId: String(row.assigned_to) } : null,
    dispatchedAt: str(row.dispatched_at),
    deliveredAt: str(row.delivered_at),
    receivedByName: str(row.received_by_name),
    deliveryProofReference: str(row.delivery_proof_reference),
    notes: str(row.notes),
  };
}

export function mapCustomer(row: Row): Customer {
  return {
    id: String(row.id),
    email: String(row.email),
    fullName: String(row.full_name),
    phone: String(row.phone),
    preferredLocale: row.preferred_locale === "en" ? "en" : "es",
    marketingOptIn: Boolean(row.marketing_opt_in),
    createdAt: String(row.created_at),
  };
}

export function mapCoupon(row: Row): Coupon {
  return {
    id: String(row.id),
    code: String(row.code),
    description: str(row.description),
    discountType: row.discount_type as Coupon["discountType"],
    percentOff: numOrNull(row.percent_off),
    amountOffCents: numOrNull(row.amount_off_cents),
    maxDiscountCents: numOrNull(row.max_discount_cents),
    minItemsSubtotalCents: num(row.min_items_subtotal_cents),
    startsAt: str(row.starts_at),
    endsAt: str(row.ends_at),
    maxRedemptions: numOrNull(row.max_redemptions),
    maxRedemptionsPerEmail: numOrNull(row.max_redemptions_per_email),
    appliesTo: "order",
    isActive: Boolean(row.is_active),
    createdBy: str(row.created_by),
    createdAt: String(row.created_at),
  };
}

/**
 * Nombres de administradores visibles para la sesión (RLS: el propio registro
 * o todos con users.manage). Los no visibles se muestran sin nombre.
 */
export async function nameLookup(supabase: RemoteClient): Promise<(userId: string) => string | null> {
  const { data } = await supabase.from("admin_users").select("id, full_name");
  const map = new Map((data ?? []).map((row) => [String(row.id), String(row.full_name)]));
  return (userId: string) => map.get(userId) ?? null;
}
