import { checkCronAuthorization, cronResponse } from "@/lib/jobs/cron-auth";
import { getMercadoPago } from "@/lib/payments/mercadopago";
import { outcomeError, recordMercadoPagoPayment, type ProcessOutcome } from "@/lib/payments/process";
import { createSupabaseSecretClient } from "@/lib/supabase/admin";

/**
 * Conciliación de pagos (V2 7.5), cada hora:
 * 1. Reprocesa notificaciones de Mercado Pago que fallaron o quedaron a medias.
 * 2. Consulta en la API los pagos `pending`/`in_process` con más de 30 minutos
 *    (también los que nunca recibieron notificación, por external_reference).
 * 3. Cierra los reembolsos de Mercado Pago que quedaron "en proceso".
 * Todo es idempotente: repetir la tarea no duplica pagos ni reembolsos.
 * El resumen (solo si hubo cambios o errores) queda en la auditoría.
 */
export const maxDuration = 60;

const MAX_PAYMENTS = 40;

export async function GET(request: Request): Promise<Response> {
  const auth = checkCronAuthorization(request.headers.get("authorization"), process.env.CRON_SECRET);
  if (auth !== "ok") return cronResponse(auth);
  const secret = createSupabaseSecretClient();
  if (!secret) return cronResponse("unconfigured");
  const provider = getMercadoPago();
  if (!provider) return Response.json({ ok: true, skipped: "gateway_not_configured" });

  const summary = { events: 0, payments: 0, refunds: 0, alerts: [] as string[], errors: [] as string[] };
  const note = (outcome: ProcessOutcome, label: string) => {
    if (outcome.kind === "alert") summary.alerts.push(`${outcome.orderNumber ?? label}:${outcome.alert}`);
    if (outcome.kind === "retry") summary.errors.push(`${label}:${outcome.error}`);
  };

  // 1. Notificaciones pendientes o fallidas.
  const events = await secret.rpc("store_claim_payment_events_for_retry", { p_limit: 50 });
  if (events.error) summary.errors.push(`claim_events:${events.error.code ?? "unknown"}`);
  for (const event of (events.data ?? []) as Array<{ id: number; provider_code: string; topic: string | null; resource_id: string | null }>) {
    if (event.provider_code !== provider.code) continue;
    const outcome =
      event.topic === "payment" && event.resource_id
        ? await recordMercadoPagoPayment(secret, provider, event.resource_id, { source: "system", eventId: event.id })
        : null;
    if (outcome) note(outcome, `event_${event.id}`);
    await secret.rpc("store_finish_payment_event", { p_event_id: event.id, p_error: outcome ? outcomeError(outcome) : null });
    summary.events += 1;
  }

  // 2. Pagos sin confirmar en la pasarela.
  const now = Date.now();
  const payments = await secret
    .from("payments")
    .select("id, order_id, provider_payment_id")
    .eq("provider_code", provider.code)
    .in("status", ["pending", "in_process"])
    .lt("created_at", new Date(now - 30 * 60_000).toISOString())
    .gt("created_at", new Date(now - 30 * 24 * 3_600_000).toISOString())
    .order("updated_at", { ascending: true })
    .limit(MAX_PAYMENTS);
  if (payments.error) summary.errors.push(`payments:${payments.error.code ?? "unknown"}`);
  for (const payment of (payments.data ?? []) as Array<{ id: string; order_id: string; provider_payment_id: string | null }>) {
    let ids: string[] = [];
    if (payment.provider_payment_id) {
      ids = [payment.provider_payment_id];
    } else {
      try {
        ids = (await provider.findPaymentIdsByOrder(payment.order_id)).slice(0, 3);
      } catch (cause) {
        summary.errors.push(`search:${String((cause as Error).message).slice(0, 60)}`);
      }
    }
    for (const id of ids) {
      const outcome = await recordMercadoPagoPayment(secret, provider, id, { source: "system", eventId: null });
      note(outcome, `payment_${payment.id.slice(0, 8)}`);
    }
    summary.payments += 1;
  }

  // 3. Reembolsos de Mercado Pago en proceso.
  const refunds = await secret
    .from("refunds")
    .select("id, provider_refund_id, payments!inner(provider_code, provider_payment_id)")
    .eq("status", "processing")
    .not("provider_refund_id", "is", null)
    .eq("payments.provider_code", provider.code)
    .limit(MAX_PAYMENTS);
  if (refunds.error) summary.errors.push(`refunds:${refunds.error.code ?? "unknown"}`);
  for (const refund of (refunds.data ?? []) as unknown as Array<{
    id: string;
    provider_refund_id: string;
    payments: { provider_payment_id: string | null };
  }>) {
    if (!refund.payments.provider_payment_id) continue;
    try {
      const result = await provider.getRefund(refund.payments.provider_payment_id, refund.provider_refund_id);
      if (result.status === "processing") continue;
      const { error } = await secret.rpc("store_complete_refund", {
        p_refund_id: refund.id,
        p_status: result.status,
        p_provider_refund_id: result.providerRefundId,
      });
      if (error) summary.errors.push(`refund_${refund.id.slice(0, 8)}:${error.code ?? "unknown"}`);
      else summary.refunds += 1;
    } catch (cause) {
      summary.errors.push(`refund_${refund.id.slice(0, 8)}:${String((cause as Error).message).slice(0, 60)}`);
    }
  }

  if (summary.events || summary.refunds || summary.alerts.length || summary.errors.length) {
    await secret.rpc("store_log_job_run", { p_job: "reconcile_payments", p_result: summary });
  }
  if (summary.errors.length) console.error("[cron/reconcile] errores", summary.errors);
  return Response.json({ ok: summary.errors.length === 0, ...summary }, { status: summary.errors.length ? 500 : 200 });
}
