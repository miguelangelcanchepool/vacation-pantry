import { checkCronAuthorization, cronResponse } from "@/lib/jobs/cron-auth";
import { createSupabaseSecretClient } from "@/lib/supabase/admin";

/**
 * Vencimientos (V2 7.5), cada 15 minutos:
 * - Pedidos `pending_payment` cuyo plazo venció y sin pago en proceso →
 *   `cancelled` (libera cupón, horario y cupo; cancela intentos pendientes).
 * - Sustituciones sin respuesta → `expired` (artículo retirado y reembolso).
 * Las funciones de la base toleran errores por registro, no procesan dos veces
 * el mismo registro y dejan el resultado en la auditoría.
 */

export async function GET(request: Request): Promise<Response> {
  const auth = checkCronAuthorization(request.headers.get("authorization"), process.env.CRON_SECRET);
  if (auth !== "ok") return cronResponse(auth);
  const secret = createSupabaseSecretClient();
  if (!secret) return cronResponse("unconfigured");

  const [orders, substitutions] = await Promise.all([
    secret.rpc("store_expire_unpaid_orders"),
    secret.rpc("store_expire_substitutions"),
  ]);
  if (orders.error || substitutions.error) {
    console.error("[cron/expire] falló", { orders: orders.error?.code ?? null, substitutions: substitutions.error?.code ?? null });
    return Response.json({ ok: false }, { status: 500 });
  }
  return Response.json({ ok: true, expiredOrders: orders.data, expiredSubstitutions: substitutions.data });
}
