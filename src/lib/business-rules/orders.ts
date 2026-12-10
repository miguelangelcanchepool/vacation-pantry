/**
 * Máquina de estados del pedido (arquitectura V2, sección 7.1).
 *
 * Fuente ÚNICA de las transiciones permitidas: la usan la interfaz (para saber
 * qué botones mostrar) y la capa de servicios (para validar). Al conectar
 * Supabase, la misma tabla debe reflejarse en
 * `private.transition_order_status()`; la interfaz nunca es la autoridad.
 */
import { allows, can, type AdminRole, type Permission, type PermissionCheck } from "@/lib/admin/permissions";
import type { OrderStatus } from "@/lib/admin/statuses";
import { fail, ok, type RuleResult } from "./result";

/** Origen del cambio (enum `actor_source`). */
export type ActorSource = "admin" | "system" | "webhook";

/**
 * - `manual`: lo hace un administrador desde el pedido.
 * - `payment`: ocurre al aprobarse un pago (webhook de Mercado Pago o
 *   verificación de transferencia con `payments.verify`).
 * - `system`: solo lo hace el servidor (sustituciones, vencimientos).
 */
export type TransitionTrigger = "manual" | "payment" | "system";

export type OrderTransition = {
  from: OrderStatus;
  to: OrderStatus;
  trigger: TransitionTrigger;
  /** Permiso del administrador; `null` si solo puede hacerlo el sistema. */
  permission: Permission | null;
  reasonRequired?: boolean;
};

const CANCELLABLE: OrderStatus[] = [
  "pending_payment",
  "payment_confirmed",
  "preparing",
  "awaiting_substitution_approval",
  "ready_for_delivery",
  "out_for_delivery",
];

export const ORDER_TRANSITIONS: readonly OrderTransition[] = [
  { from: "pending_payment", to: "payment_confirmed", trigger: "payment", permission: "payments.verify" },
  { from: "payment_confirmed", to: "preparing", trigger: "manual", permission: "orders.operate" },
  { from: "preparing", to: "awaiting_substitution_approval", trigger: "system", permission: null },
  { from: "awaiting_substitution_approval", to: "preparing", trigger: "system", permission: null },
  { from: "preparing", to: "ready_for_delivery", trigger: "manual", permission: "orders.operate" },
  { from: "ready_for_delivery", to: "out_for_delivery", trigger: "manual", permission: "orders.deliver" },
  { from: "out_for_delivery", to: "delivered", trigger: "manual", permission: "orders.deliver" },
  { from: "out_for_delivery", to: "ready_for_delivery", trigger: "manual", permission: "orders.deliver", reasonRequired: true },
  ...CANCELLABLE.map(
    (from): OrderTransition => ({ from, to: "cancelled", trigger: "manual", permission: "orders.cancel", reasonRequired: true }),
  ),
];

export const FINAL_ORDER_STATUSES: readonly OrderStatus[] = ["delivered", "cancelled"];

export function isFinalOrderStatus(status: OrderStatus): boolean {
  return FINAL_ORDER_STATUSES.includes(status);
}

export function findTransition(from: OrderStatus, to: OrderStatus): OrderTransition | undefined {
  return ORDER_TRANSITIONS.find((rule) => rule.from === from && rule.to === to);
}

/** Transiciones manuales que un rol puede ejecutar desde un estado (para la interfaz). */
export function manualTransitions(from: OrderStatus, check: PermissionCheck): OrderTransition[] {
  return ORDER_TRANSITIONS.filter(
    (rule) => rule.from === from && rule.trigger === "manual" && rule.permission !== null && allows(check, rule.permission),
  );
}

/** Estado de una línea del pedido (enum `order_item_status`). */
export type OrderItemStatus = "pending" | "purchased" | "unavailable" | "substituted" | "removed";

/** Una línea está resuelta si ya se compró, se sustituyó o se retiró. */
export function isItemResolved(status: OrderItemStatus): boolean {
  return status === "purchased" || status === "substituted" || status === "removed";
}

export type TransitionContext = {
  /** Todas las líneas resueltas (para pasar a `ready_for_delivery`). */
  allItemsResolved?: boolean;
  /** Quedan sustituciones pendientes (para volver a `preparing`). */
  hasPendingSubstitutions?: boolean;
  /** Existe un pago aprobado por el total en MXN (para `payment_confirmed`). */
  hasApprovedPaymentForTotal?: boolean;
};

/**
 * Valida un cambio de estado. Reproduce los pasos 2 de 7.3: transición
 * permitida, permiso del actor, motivo y condiciones.
 */
export function checkOrderTransition(input: {
  from: OrderStatus;
  to: OrderStatus;
  source: ActorSource;
  role?: AdminRole;
  reason?: string;
  context?: TransitionContext;
}): RuleResult {
  const { from, to, source, role, reason, context = {} } = input;
  if (isFinalOrderStatus(from)) return fail("orderFinal");
  const rule = findTransition(from, to);
  if (!rule) return fail("transitionNotAllowed");

  if (source === "admin") {
    if (rule.trigger === "system") return fail("systemOnly");
    if (!role || !rule.permission || !can(role, rule.permission)) return fail("forbidden");
  }
  if (rule.reasonRequired && !reason?.trim()) return fail("reasonRequired");

  if (to === "payment_confirmed" && !context.hasApprovedPaymentForTotal) return fail("paymentNotForTotal");
  if (from === "preparing" && to === "ready_for_delivery" && !context.allItemsResolved) return fail("itemsNotResolved");
  if (from === "awaiting_substitution_approval" && to === "preparing" && context.hasPendingSubstitutions)
    return fail("pendingSubstitutions");
  return ok;
}
