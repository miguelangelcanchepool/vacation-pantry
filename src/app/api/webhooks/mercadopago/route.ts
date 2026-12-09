import { getMercadoPago } from "@/lib/payments/mercadopago";
import { outcomeError, recordMercadoPagoPayment } from "@/lib/payments/process";
import { createSupabaseSecretClient } from "@/lib/supabase/admin";

/**
 * Webhook de Mercado Pago (V2 13.3).
 * 1. Registra el evento (UQ proveedor + id de notificación → idempotente) y
 *    valida la firma `x-signature`; sin firma válida responde 401 y no procesa.
 * 2. Consulta el pago en la API (nunca confía en el cuerpo recibido).
 * 3. La base verifica pedido, monto y moneda y actualiza pago y pedido.
 * 4. Falla temporal → 500 para que Mercado Pago reintente; la conciliación
 *    horaria también la retoma. Alertas de negocio → 200 (no se reintentan).
 */

export async function POST(request: Request): Promise<Response> {
  const provider = getMercadoPago();
  const secret = createSupabaseSecretClient();
  if (!provider || !secret) return new Response(null, { status: 503 });

  const body = await request.text();
  if (body.length > 64_000) return new Response(null, { status: 413 });
  const event = provider.parseWebhook({ url: request.url, headers: request.headers, body });

  const { data: eventId, error: eventError } = await secret.rpc("store_record_payment_event", {
    p_provider_code: provider.code,
    p_event_id: event.eventId,
    p_topic: event.topic,
    p_resource_id: event.resourceId,
    p_signature_valid: event.signatureValid,
    p_payload: event.payload,
  });
  if (eventError) return new Response(null, { status: 500 });
  if (!event.signatureValid) return new Response(null, { status: 401 });
  // Evento repetido ya procesado (o en proceso).
  if (eventId === null) return new Response(null, { status: 200 });

  // Solo los pagos cambian el estado; otros temas se guardan como recibidos.
  const outcome =
    event.topic === "payment" && event.resourceId
      ? await recordMercadoPagoPayment(secret, provider, event.resourceId, { source: "webhook", eventId: Number(eventId) })
      : null;

  await secret.rpc("store_finish_payment_event", { p_event_id: eventId, p_error: outcome ? outcomeError(outcome) : null });
  return new Response(null, { status: outcome?.kind === "retry" ? 500 : 200 });
}
