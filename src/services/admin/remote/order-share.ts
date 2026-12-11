"use server";

/**
 * Aviso de pago confirmado por WhatsApp (wa.me), modo Supabase.
 *
 * El enlace original del cliente solo existe como huella en la base, así que se
 * genera un enlace ADICIONAL de seguimiento (migración 20261210002300): el token
 * se crea aquí, la base guarda solo su huella y el enlace original sigue
 * funcionando. El token en claro solo viaja en la respuesta al personal que lo
 * pidió (para el mensaje); no se registra en ningún log.
 *
 * No cambia el estado del pedido ni del pago: eso lo hizo admin_verify_transfer.
 */
import { randomBytes } from "node:crypto";
import { hashAccessToken, trackingPath } from "@/lib/checkout/server";
import { buildPaymentConfirmedMessage, normalizeWhatsAppPhone, whatsAppLink } from "@/lib/orders/whatsapp-confirmation";
import { resolvePublicAppUrl } from "@/lib/public-app-url";
import type { ServiceResult } from "../types";
import { ok, remoteContext, rpcFailure } from "./guard";
import type { PaymentWhatsApp } from "../payment-whatsapp";

const UUID = /^[0-9a-f-]{36}$/i;

export async function preparePaymentWhatsAppRemote(paymentId: string): Promise<ServiceResult<PaymentWhatsApp>> {
  const context = await remoteContext("payments.verify");
  if (!context.ok) return context.failure;
  if (!UUID.test(paymentId)) return { ok: false, code: "invalidValue" };

  // Mismo formato que el token del checkout: 32 bytes aleatorios en base64url.
  const token = randomBytes(32).toString("base64url");
  const { data, error } = await context.supabase.rpc("admin_issue_order_share_link", {
    p_payment_id: paymentId,
    p_token_hash: hashAccessToken(token),
  });
  if (error || !data) return rpcFailure(error, "admin_issue_order_share_link");

  const row = data as { order_number: string; customer_name: string; customer_phone: string; locale: string };
  const locale = row.locale === "en" ? "en" : "es";
  const message = buildPaymentConfirmedMessage({
    customerName: row.customer_name,
    orderNumber: row.order_number,
    trackingUrl: `${resolvePublicAppUrl()}${trackingPath(locale, row.order_number, token)}`,
    locale,
  });
  const phone = normalizeWhatsAppPhone(row.customer_phone);
  return ok({ orderNumber: row.order_number, message, whatsappUrl: phone ? whatsAppLink(phone, message) : null });
}
