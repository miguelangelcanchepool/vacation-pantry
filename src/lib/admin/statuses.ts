/**
 * Estados de pedido y de pago (enums `order_status` y `payment_status` de la
 * arquitectura V2). Son independientes entre sí. Aquí solo se define cómo se
 * presentan (tono visual); las transiciones permitidas se implementarán en la
 * capa de servicios.
 */
export const ORDER_STATUSES = [
  "pending_payment",
  "payment_confirmed",
  "preparing",
  "awaiting_substitution_approval",
  "ready_for_delivery",
  "out_for_delivery",
  "delivered",
  "cancelled",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = [
  "pending",
  "in_process",
  "approved",
  "rejected",
  "partially_refunded",
  "refunded",
  "cancelled",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type Tone = "neutral" | "info" | "accent" | "warning" | "success" | "danger";

export const ORDER_STATUS_TONE: Record<OrderStatus, Tone> = {
  pending_payment: "warning",
  payment_confirmed: "info",
  preparing: "accent",
  awaiting_substitution_approval: "warning",
  ready_for_delivery: "accent",
  out_for_delivery: "info",
  delivered: "success",
  cancelled: "neutral",
};

export const PAYMENT_STATUS_TONE: Record<PaymentStatus, Tone> = {
  pending: "warning",
  in_process: "info",
  approved: "success",
  rejected: "danger",
  partially_refunded: "accent",
  refunded: "neutral",
  cancelled: "neutral",
};
