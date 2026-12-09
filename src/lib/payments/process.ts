import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MercadoPagoProvider } from "./mercadopago";

/**
 * Registro de un pago consultado en la API de Mercado Pago (V2 13.3). Lo usan
 * el webhook y la conciliación: la base verifica pedido, monto y moneda, y la
 * operación es idempotente (el mismo pago se puede registrar varias veces).
 *
 * Resultado:
 * - `ok`: registrado.
 * - `alert`: registrado, pero requiere revisión (monto distinto, cobro
 *   duplicado, pagado después de cancelar, mediación o contracargo).
 * - `retry`: falla temporal (API o base): se debe volver a intentar.
 * - `ignored`: el pago no pertenece a un pedido de esta tienda.
 */
export type ProcessOutcome =
  | { kind: "ok"; orderNumber: string | null }
  | { kind: "alert"; alert: string; orderNumber: string | null }
  | { kind: "retry"; error: string }
  | { kind: "ignored"; reason: string };

const ORDER_ID = /^[0-9a-f-]{36}$/i;

export async function recordMercadoPagoPayment(
  secret: SupabaseClient,
  provider: MercadoPagoProvider,
  providerPaymentId: string,
  options: { source: "webhook" | "system"; eventId: number | null },
): Promise<ProcessOutcome> {
  let payment;
  try {
    payment = await provider.getPayment(providerPaymentId);
  } catch (cause) {
    return { kind: "retry", error: String((cause as Error).message).slice(0, 120) };
  }
  if (!payment.orderId || !ORDER_ID.test(payment.orderId)) return { kind: "ignored", reason: "external_reference_invalid" };

  const { data, error } = await secret.rpc("store_record_gateway_payment", {
    p: {
      order_id: payment.orderId,
      provider_code: provider.code,
      provider_payment_id: payment.providerPaymentId,
      provider_checkout_id: payment.checkoutId,
      status: payment.status,
      provider_status: payment.providerStatus,
      provider_status_detail: payment.providerStatusDetail,
      amount_cents: payment.amountCents,
      currency: payment.currency,
      captured_amount_cents: payment.amountCents,
      refunded_amount_cents: payment.refundedCents,
      fee_cents: payment.feeCents,
      net_received_cents: payment.netReceivedCents,
      payer_email: payment.payerEmail,
      payment_event_id: options.eventId,
      source: options.source,
      raw: payment.raw,
    },
  });
  if (error) {
    // Pedido inexistente: no es de esta tienda (o de otro entorno). No se reintenta.
    if (error.code === "P0002") return { kind: "ignored", reason: "order_not_found" };
    return { kind: "retry", error: `record_failed:${error.code ?? "unknown"}` };
  }
  const result = (data ?? {}) as { alert?: string | null; order_number?: string | null };
  const orderNumber = result.order_number ?? null;
  const alert = payment.alert ?? result.alert ?? null;
  return alert ? { kind: "alert", alert, orderNumber } : { kind: "ok", orderNumber };
}

/** Texto que se guarda en payment_events.processing_error (null = correcto). */
export function outcomeError(outcome: ProcessOutcome): string | null {
  switch (outcome.kind) {
    case "ok":
      return null;
    case "alert":
      return `alert:${outcome.alert}`;
    case "ignored":
      return `ignored:${outcome.reason}`;
    case "retry":
      return outcome.error;
  }
}
