/**
 * Mensaje de WhatsApp para avisar al cliente que su pago se confirmó.
 * Solo prepara el enlace wa.me: el personal pulsa Enviar en WhatsApp.
 */
import { buildPaymentConfirmedMessage, normalizeWhatsAppPhone, whatsAppLink } from "@/lib/orders/whatsapp-confirmation";
import { allowed, db, denied, notFound } from "./core";
import { isSupabaseMode } from "./mode";
import { preparePaymentWhatsAppRemote } from "./remote/order-share";
import type { ServiceResult } from "./types";

export type PaymentWhatsApp = {
  orderNumber: string;
  /** Texto listo para copiar si WhatsApp no se abre. */
  message: string;
  /** https://wa.me/…; null si el teléfono no se pudo interpretar. */
  whatsappUrl: string | null;
};

export async function preparePaymentWhatsApp(paymentId: string): Promise<ServiceResult<PaymentWhatsApp>> {
  if (isSupabaseMode()) return preparePaymentWhatsAppRemote(paymentId);
  // Demostración: mismo mensaje con un enlace ficticio (no hay pedidos reales).
  if (!allowed("payments.verify")) return denied();
  const database = db();
  const payment = database.payments.find((item) => item.id === paymentId);
  const order = payment && database.orders.find((item) => item.id === payment.orderId);
  if (!order) return notFound();
  const locale = order.locale === "en" ? "en" : "es";
  const message = buildPaymentConfirmedMessage({
    customerName: order.customerName,
    orderNumber: order.orderNumber,
    trackingUrl: `${window.location.origin}/${locale}/pedido/${encodeURIComponent(order.orderNumber)}?t=demo`,
    locale,
  });
  const phone = normalizeWhatsAppPhone(order.customerPhone);
  return { ok: true, data: { orderNumber: order.orderNumber, message, whatsappUrl: phone ? whatsAppLink(phone, message) : null } };
}
