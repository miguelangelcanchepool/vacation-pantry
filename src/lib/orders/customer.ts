import "server-only";
import { hashAccessToken } from "@/lib/checkout/server";
import { createSupabaseSecretClient } from "@/lib/supabase/admin";
import type { CustomerOrder } from "./customer-types";

const ORDER_NUMBER = /^[A-Z0-9-]{3,30}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

type Row = Record<string, unknown>;
const num = (value: unknown) => Number(value ?? 0);
const str = (value: unknown) => (value === null || value === undefined ? null : String(value));

/**
 * Consulta el pedido con su número y el token del enlace (el servidor calcula
 * el hash; la base solo devuelve los campos que el cliente debe ver).
 * `null` si no coincide, venció el enlace o el servidor no está configurado.
 */
export async function getCustomerOrder(orderNumber: string, token: string): Promise<CustomerOrder | null> {
  if (!ORDER_NUMBER.test(orderNumber) || !TOKEN.test(token)) return null;
  const secret = createSupabaseSecretClient();
  if (!secret) return null;
  const { data, error } = await secret.rpc("store_get_order", {
    p_order_number: orderNumber,
    p_token_hash: hashAccessToken(token),
  });
  if (error || !data) return null;
  return mapCustomerOrder(data as Row);
}

export function mapCustomerOrder(row: Row): CustomerOrder {
  const payment = row.payment as Row | null;
  return {
    orderId: String(row.order_id),
    orderNumber: String(row.order_number),
    status: row.status as CustomerOrder["status"],
    paymentStatus: String(row.payment_status),
    locale: row.locale === "en" ? "en" : "es",
    customerName: String(row.customer_name),
    propertyName: String(row.property_name),
    deliveryDate: String(row.delivery_date),
    slotLabel: { es: String(row.delivery_slot_label_es), en: String(row.delivery_slot_label_en) },
    deliveryWindowStart: String(row.delivery_window_start),
    deliveryWindowEnd: String(row.delivery_window_end),
    itemsSubtotalCents: num(row.items_subtotal_cents),
    discountCents: num(row.discount_cents),
    deliveryFeeCents: num(row.delivery_fee_cents),
    totalCents: num(row.total_cents),
    taxIvaCents: num(row.tax_iva_cents),
    taxIepsCents: num(row.tax_ieps_cents ?? 0),
    couponCode: str(row.coupon_code),
    placedAt: String(row.placed_at),
    paymentDueAt: str(row.payment_due_at),
    paidAt: str(row.paid_at),
    deliveredAt: str(row.delivered_at),
    cancelledAt: str(row.cancelled_at),
    payment: payment
      ? { providerCode: String(payment.provider_code), status: String(payment.status), proofChannel: str(payment.proof_channel) }
      : null,
    refundedCents: num(row.refunded_cents),
    items: ((row.items as Row[]) ?? []).map((item) => ({
      id: String(item.id),
      lineNumber: num(item.line_number),
      name: { es: String(item.name_es), en: String(item.name_en) },
      unit: { es: str(item.unit_es), en: str(item.unit_en) },
      imagePath: str(item.image_path),
      quantity: num(item.quantity),
      unitPriceCents: num(item.unit_price_cents),
      lineTotalCents: num(item.line_total_cents),
      status: item.status as CustomerOrder["items"][number]["status"],
      substitutesItemId: str(item.substitutes_item_id),
    })),
    substitutions: ((row.substitutions as Row[]) ?? []).map((sub) => ({
      id: String(sub.id),
      orderItemId: String(sub.order_item_id),
      status: sub.status as CustomerOrder["substitutions"][number]["status"],
      proposedName: { es: str(sub.proposed_name_es), en: str(sub.proposed_name_en) },
      proposedUnit: { es: str(sub.proposed_unit_es), en: str(sub.proposed_unit_en) },
      proposedQuantity: sub.proposed_quantity === null ? null : num(sub.proposed_quantity),
      proposedUnitPriceCents: sub.proposed_unit_price_cents === null ? null : num(sub.proposed_unit_price_cents),
      priceDifferenceCents: num(sub.price_difference_cents),
      expiresAt: String(sub.expires_at),
    })),
    history: ((row.history as Row[]) ?? []).map((entry) => ({ status: String(entry.status), at: String(entry.at) })),
  };
}
