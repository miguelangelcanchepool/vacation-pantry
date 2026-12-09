import "server-only";
import { createSupabaseSecretClient } from "@/lib/supabase/admin";

/**
 * Vencimiento bajo demanda de pedidos sin pago (V2 7.5), compatible con Vercel
 * Hobby: en Hobby la tarea programada corre solo una vez al día, así que el
 * vencimiento también se ejecuta justo antes de crear un pedido y cuando el
 * cliente abre un pedido cuyo plazo ya pasó. La función de la base es
 * idempotente, bloquea cada pedido (skip locked), no cancela pedidos con un
 * pago en proceso o aprobado y deja el resultado en la auditoría.
 *
 * Nunca lanza: si falla, el pedido se vence en la siguiente oportunidad.
 */
export async function expireOverdueOrders(): Promise<void> {
  const secret = createSupabaseSecretClient();
  if (!secret) return;
  try {
    const { error } = await secret.rpc("store_expire_unpaid_orders");
    if (error) console.error("[expiry] store_expire_unpaid_orders falló", { code: error.code ?? null });
  } catch (cause) {
    console.error("[expiry] store_expire_unpaid_orders falló", { reason: (cause as Error).message });
  }
}

/** ¿El pedido sigue pendiente de pago con el plazo vencido? */
export function isOverdueUnpaid(order: { status: string; paymentDueAt: string | null }, now = Date.now()): boolean {
  return order.status === "pending_payment" && order.paymentDueAt !== null && Date.parse(order.paymentDueAt) < now;
}
