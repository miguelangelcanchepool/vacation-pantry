/**
 * Entrega y vencimientos (V2 6.2 y 7.5).
 *
 * - Anticipación mínima: el INICIO de la ventana de entrega debe quedar al
 *   menos `min_lead_hours` (24 h) después del momento del pedido.
 * - La fecha de entrega va desde un día antes de la llegada hasta el día de
 *   salida.
 * - Un pedido sin pago aprobado vence a las `unpaid_order_expiry_hours` (2 h).
 */
import { fail, ok, type RuleResult } from "./result";
import { addDays, addHours, cancunInstant, hoursBetween } from "./time";

export function checkLeadTime(input: {
  windowStart: string;
  reference: string;
  minLeadHours: number;
  /** `orders.override_lead_time` con motivo (7.6). */
  override?: { allowed: boolean; reason?: string };
}): RuleResult {
  const available = hoursBetween(input.reference, input.windowStart);
  if (available >= input.minLeadHours) return ok;
  if (input.override?.allowed) {
    return input.override.reason?.trim() ? ok : fail("reasonRequired");
  }
  return fail("leadTimeTooShort", { hours: Math.max(0, Math.floor(available)), min: input.minLeadHours });
}

export function checkStayDates(arrivalDate: string, departureDate: string): RuleResult {
  return departureDate >= arrivalDate ? ok : fail("departureBeforeArrival");
}

/** Rango de fechas de entrega permitido para una estancia (YYYY-MM-DD). */
export function deliveryDateRange(arrivalDate: string, departureDate: string): { from: string; to: string } {
  return { from: addDays(arrivalDate, -1), to: departureDate };
}

export function checkDeliveryDate(deliveryDate: string, arrivalDate: string, departureDate: string): RuleResult {
  const stay = checkStayDates(arrivalDate, departureDate);
  if (!stay.ok) return stay;
  const range = deliveryDateRange(arrivalDate, departureDate);
  return deliveryDate >= range.from && deliveryDate <= range.to
    ? ok
    : fail("deliveryDateOutOfStay", { from: range.from, to: range.to });
}

/** Ventana de entrega (instantes UTC) de un horario en una fecha local de Cancún. */
export function deliveryWindow(date: string, slot: { startTime: string; endTime: string }): { start: string; end: string } {
  return { start: cancunInstant(date, slot.startTime), end: cancunInstant(date, slot.endTime) };
}

/** Validación completa de una fecha y horario de entrega. */
export function checkDeliverySchedule(input: {
  deliveryDate: string;
  slot: { startTime: string; endTime: string };
  arrivalDate: string;
  departureDate: string;
  now: string;
  minLeadHours: number;
  override?: { allowed: boolean; reason?: string };
}): RuleResult {
  const dates = checkDeliveryDate(input.deliveryDate, input.arrivalDate, input.departureDate);
  if (!dates.ok) return dates;
  const window = deliveryWindow(input.deliveryDate, input.slot);
  return checkLeadTime({
    windowStart: window.start,
    reference: input.now,
    minLeadHours: input.minLeadHours,
    override: input.override,
  });
}

export function paymentDueAt(placedAt: string, unpaidOrderExpiryHours: number): string {
  return addHours(placedAt, unpaidOrderExpiryHours);
}

/**
 * Tarea "vencer pedidos sin pago" (7.5): `pending_payment`, plazo vencido y
 * sin un pago `in_process` (si la pasarela lo está procesando, se espera).
 */
export function shouldExpireUnpaidOrder(input: {
  status: string;
  paymentDueAt: string | null;
  paymentStatuses: string[];
  now: string;
}): boolean {
  return (
    input.status === "pending_payment" &&
    input.paymentDueAt !== null &&
    input.paymentDueAt < input.now &&
    !input.paymentStatuses.includes("in_process") &&
    !input.paymentStatuses.includes("approved")
  );
}
