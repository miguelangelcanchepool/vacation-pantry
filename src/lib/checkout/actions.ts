"use server";

import { after } from "next/server";
import { isDemoTaxProfileCode } from "@/lib/catalog/csv";
import { sendOrderConfirmationEmail } from "@/lib/email/order-confirmation-email";
import { isProductionDeployment } from "@/lib/env/deployment";
import { getMercadoPago } from "@/lib/payments/mercadopago";
import { getCustomerOrder } from "@/lib/orders/customer";
import { expireOverdueOrders } from "@/lib/orders/expiry";
import { isStoreDemo } from "@/lib/store/data-source";
import { createSupabaseSecretClient } from "@/lib/supabase/admin";
import { mercadoPagoNotificationUrl, mercadoPagoReturnUrl } from "@/lib/payments/callback-urls";
import { enabledPaymentMethods, hashAccessToken, trackingPath } from "./server";
import type { PlaceOrderResult } from "./types";
import { databaseErrorCode, validateCheckoutInput } from "./validation";

/** Errores de la base que se muestran al cliente con un texto propio. */
const KNOWN_ERRORS = new Set([
  "lead_time_not_met",
  "delivery_slot_unavailable",
  "delivery_slot_full",
  "delivery_date_blocked",
  "delivery_date_outside_stay",
  "stay_invalid",
  "product_unavailable",
  "quantity_above_limit",
  "quantity_invalid",
  "coupon_invalid",
  "payment_method_unavailable",
  "store_not_configured",
  "tax_profile_not_ready",
  "idempotency_conflict",
]);

type CreatedOrder = {
  order_id: string;
  order_number: string;
  total_cents: number;
  payment_id: string;
  payment_idempotency_key: string;
  payment_due_at: string | null;
  /** false cuando la llave de idempotencia ya tenía pedido (reintento). */
  created?: boolean;
};

/** Crea la preferencia de Mercado Pago y guarda su id en el pago (V2 8.3). */
async function startMercadoPagoCheckout(input: {
  order: { id: string; number: string; totalCents: number; paymentDueAt: string | null };
  payment: { id: string; idempotencyKey: string };
  payerEmail: string;
  returnPath: string;
}): Promise<string | null> {
  const provider = getMercadoPago();
  const secret = createSupabaseSecretClient();
  if (!provider || !secret) return null;
  const session = await provider.createCheckout({
    orderId: input.order.id,
    orderNumber: input.order.number,
    totalCents: input.order.totalCents,
    payerEmail: input.payerEmail,
    idempotencyKey: input.payment.idempotencyKey,
    returnUrl: mercadoPagoReturnUrl(input.returnPath),
    notificationUrl: mercadoPagoNotificationUrl(),
    expiresAt: input.order.paymentDueAt,
  });
  await secret.rpc("store_set_payment_checkout", { p_payment_id: input.payment.id, p_checkout_id: session.checkoutId });
  return session.redirectUrl;
}

/**
 * Crea el pedido (V2 7.2). El navegador envía la llave de idempotencia y el
 * secreto del enlace; el servidor valida el formato, guarda solo el hash y
 * llama a la función transaccional con la llave secreta.
 */
export async function placeOrder(raw: unknown): Promise<PlaceOrderResult> {
  if (isStoreDemo()) return { ok: false, error: "demo" };
  const parsed = validateCheckoutInput(raw);
  if (!parsed.ok) return { ok: false, error: "invalid", field: parsed.field };
  const input = parsed.value;

  const secret = createSupabaseSecretClient();
  if (!secret) return { ok: false, error: "orders_unavailable" };
  if (!(await enabledPaymentMethods()).includes(input.paymentMethod)) return { ok: false, error: "payment_method_unavailable" };
  // En producción no se vende con perfiles fiscales de demostración (V2 16).
  if (isProductionDeployment()) {
    const { data, error } = await secret
      .from("products")
      .select("id, tax_profiles!inner(code)")
      .in("id", input.items.map((item) => item.productId));
    if (error) return { ok: false, error: "unknown" };
    const codes = (data ?? []).map((row) => String((row.tax_profiles as unknown as { code: string }).code));
    if (codes.some(isDemoTaxProfileCode)) return { ok: false, error: "tax_profile_not_ready" };
  }

  // Vercel Hobby: sin tarea frecuente, los pedidos vencidos se liberan aquí
  // antes de revisar horario y cupones (V2 7.5).
  await expireOverdueOrders();

  const { data, error } = await secret.rpc("store_create_order", {
    p: {
      idempotency_key: input.idempotencyKey,
      access_token_hash: hashAccessToken(input.accessToken),
      locale: input.locale,
      display_currency: input.displayCurrency,
      customer: input.customer,
      // El checkout ya no pide estancia, hora ni huéspedes. La base aún exige
      // arrival_date y departure_date (NOT NULL) y que la entrega caiga dentro
      // de la estancia: sin migración, ambas se fijan en la fecha de entrega
      // (el portal reconoce este caso y no las muestra como estancia).
      stay: {
        property_name: input.stay.propertyName,
        delivery_address: input.stay.deliveryAddress,
        arrival_date: input.deliveryDate,
        arrival_time: null,
        departure_date: input.deliveryDate,
        guests: null,
        instructions: input.stay.instructions,
      },
      delivery_date: input.deliveryDate,
      delivery_slot_id: input.deliverySlotId,
      coupon_code: input.couponCode,
      payment_method: input.paymentMethod,
      proof_channel: input.proofChannel,
      items: input.items.map((item) => ({ product_id: item.productId, quantity: item.quantity })),
    },
  });

  if (error || !data) {
    // Sin perfil fiscal válido en la tarifa de entrega la tienda no está lista para vender.
    const code = error?.message?.includes("tax_profile_not_ready: delivery") ? "store_not_configured" : databaseErrorCode(error?.message);
    if (!KNOWN_ERRORS.has(code)) console.error("store_create_order falló", { code: error?.code ?? null });
    return { ok: false, error: KNOWN_ERRORS.has(code) ? code : "unknown" };
  }

  const order = data as CreatedOrder;
  const path = trackingPath(input.locale, order.order_number, input.accessToken);
  // Correo de confirmación: solo si la base acaba de crear el pedido (un
  // reintento con la misma llave recibe created = false). Se envía después de
  // responder y no puede afectar al pedido: la función nunca lanza.
  if (order.created === true) {
    after(() => sendOrderConfirmationEmail({ orderNumber: order.order_number, accessToken: input.accessToken, locale: input.locale }));
  }
  let redirectUrl: string | null = null;
  if (input.paymentMethod === "mercadopago") {
    try {
      redirectUrl = await startMercadoPagoCheckout({
        order: { id: order.order_id, number: order.order_number, totalCents: Number(order.total_cents), paymentDueAt: order.payment_due_at },
        payment: { id: order.payment_id, idempotencyKey: order.payment_idempotency_key },
        payerEmail: input.customer.email,
        returnPath: path,
      });
    } catch (cause) {
      // El pedido ya existe: el cliente puede reintentar el pago desde su enlace.
      console.error("No se pudo crear la preferencia de Mercado Pago", { reason: (cause as Error).message });
    }
  }
  return { ok: true, orderNumber: order.order_number, trackingPath: path, redirectUrl };
}

/** Reintentar el pago con Mercado Pago desde el enlace privado (V2 8.1). */
export async function payOrderOnline(orderNumber: string, token: string, locale: "es" | "en"): Promise<{ ok: boolean; redirectUrl?: string }> {
  const order = await getCustomerOrder(orderNumber, token);
  const secret = createSupabaseSecretClient();
  if (!order || !secret || order.status !== "pending_payment") return { ok: false };
  if (!(await enabledPaymentMethods()).includes("mercadopago")) return { ok: false };

  const { data, error } = await secret.rpc("store_start_payment", {
    p_order_id: order.orderId,
    p_provider_code: "mercadopago",
    p_proof_channel: null,
  });
  if (error || !data) return { ok: false };
  const payment = data as { payment_id: string; idempotency_key: string };
  const { data: email } = await secret.from("orders").select("customer_email").eq("id", order.orderId).single();
  try {
    const redirectUrl = await startMercadoPagoCheckout({
      order: { id: order.orderId, number: order.orderNumber, totalCents: order.totalCents, paymentDueAt: order.paymentDueAt },
      payment: { id: payment.payment_id, idempotencyKey: payment.idempotency_key },
      payerEmail: String(email?.customer_email ?? ""),
      returnPath: trackingPath(locale, order.orderNumber, token),
    });
    return redirectUrl ? { ok: true, redirectUrl } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/** Respuesta del cliente a una sustitución desde su enlace (V2 9). */
export async function respondToSubstitution(
  orderNumber: string,
  token: string,
  requestId: string,
  approved: boolean,
): Promise<{ ok: boolean; error?: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId) || typeof approved !== "boolean") return { ok: false, error: "invalid" };
  const secret = createSupabaseSecretClient();
  if (!secret || !/^[A-Za-z0-9_-]{43}$/.test(token)) return { ok: false, error: "invalid" };
  const { error } = await secret.rpc("store_respond_substitution", {
    p_order_number: orderNumber,
    p_token_hash: hashAccessToken(token),
    p_request_id: requestId,
    p_approved: approved,
  });
  return error ? { ok: false, error: databaseErrorCode(error.message) } : { ok: true };
}
