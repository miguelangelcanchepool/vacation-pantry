/**
 * Validación de formato del checkout (V2 7.2 paso 2 y 17.3) y cálculo de
 * horarios elegibles. Funciones puras: se usan en el navegador (para guiar al
 * cliente) y en el servidor (antes de llamar a la base). La validación
 * definitiva —precios, disponibilidad, cupón, anticipación— la hace
 * private.create_order dentro de una transacción.
 */
import { checkDeliverySchedule } from "../business-rules/delivery";
import { PAYMENT_METHODS, PROOF_CHANNELS, type CheckoutInput, type DeliverySlotOption } from "./types";

export const MAX_CHECKOUT_LINES = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const COUPON = /^[A-Z0-9_-]{3,30}$/;

export type ValidationResult = { ok: true; value: CheckoutInput } | { ok: false; field: string };

const text = (value: unknown, max: number, min = 1): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length >= min && trimmed.length <= max ? trimmed : null;
};

const optionalText = (value: unknown, max: number): string | null | undefined => {
  if (value === null || value === undefined || value === "") return null;
  return text(value, max) ?? undefined;
};

const isRealDate = (value: string) => DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

/** Normaliza y valida la solicitud. Devuelve el primer campo inválido. */
export function validateCheckoutInput(raw: unknown): ValidationResult {
  if (!raw || typeof raw !== "object") return { ok: false, field: "form" };
  const input = raw as Record<string, unknown>;
  const customer = (input.customer ?? {}) as Record<string, unknown>;
  const stay = (input.stay ?? {}) as Record<string, unknown>;

  if (typeof input.idempotencyKey !== "string" || !UUID.test(input.idempotencyKey)) return { ok: false, field: "form" };
  if (typeof input.accessToken !== "string" || !TOKEN.test(input.accessToken)) return { ok: false, field: "form" };
  if (input.locale !== "es" && input.locale !== "en") return { ok: false, field: "form" };
  const displayCurrency = input.displayCurrency === "USD" ? "USD" : "MXN";

  const name = text(customer.name, 120);
  if (!name) return { ok: false, field: "name" };
  const email = text(customer.email, 254, 3)?.toLowerCase() ?? null;
  if (!email || !EMAIL.test(email)) return { ok: false, field: "email" };
  const phone = text(customer.phone, 25, 7);
  if (!phone || !/^[+()\d\s.-]+$/.test(phone)) return { ok: false, field: "phone" };

  const propertyName = text(stay.propertyName, 160);
  if (!propertyName) return { ok: false, field: "property" };
  const deliveryAddress = text(stay.deliveryAddress, 300);
  if (!deliveryAddress) return { ok: false, field: "address" };
  const arrivalDate = typeof stay.arrivalDate === "string" && isRealDate(stay.arrivalDate) ? stay.arrivalDate : null;
  if (!arrivalDate) return { ok: false, field: "arrival" };
  const departureDate = typeof stay.departureDate === "string" && isRealDate(stay.departureDate) ? stay.departureDate : null;
  if (!departureDate || departureDate < arrivalDate) return { ok: false, field: "departure" };
  let arrivalTime: string | null = null;
  if (stay.arrivalTime) {
    if (typeof stay.arrivalTime !== "string" || !TIME.test(stay.arrivalTime)) return { ok: false, field: "arrivalTime" };
    arrivalTime = stay.arrivalTime;
  }
  let guests: number | null = null;
  if (stay.guests !== null && stay.guests !== undefined && stay.guests !== "") {
    const value = Number(stay.guests);
    if (!Number.isInteger(value) || value < 1 || value > 30) return { ok: false, field: "guests" };
    guests = value;
  }
  const instructions = optionalText(stay.instructions, 1000);
  if (instructions === undefined) return { ok: false, field: "notes" };

  const deliveryDate = typeof input.deliveryDate === "string" && isRealDate(input.deliveryDate) ? input.deliveryDate : null;
  if (!deliveryDate) return { ok: false, field: "deliveryDate" };
  if (typeof input.deliverySlotId !== "string" || !UUID.test(input.deliverySlotId)) return { ok: false, field: "slot" };

  let couponCode: string | null = null;
  if (typeof input.couponCode === "string" && input.couponCode.trim()) {
    couponCode = input.couponCode.trim().toUpperCase();
    if (!COUPON.test(couponCode)) return { ok: false, field: "coupon" };
  }

  const paymentMethod = PAYMENT_METHODS.find((method) => method === input.paymentMethod);
  if (!paymentMethod) return { ok: false, field: "payment" };
  const proofChannel = PROOF_CHANNELS.find((channel) => channel === input.proofChannel) ?? null;
  if (paymentMethod === "bank_transfer" && !proofChannel) return { ok: false, field: "proofChannel" };
  if (input.privacyAccepted !== true) return { ok: false, field: "privacy" };

  if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > MAX_CHECKOUT_LINES) {
    return { ok: false, field: "items" };
  }
  const seen = new Set<string>();
  const items: CheckoutInput["items"] = [];
  for (const entry of input.items as Array<Record<string, unknown>>) {
    const productId = entry?.productId;
    const quantity = entry?.quantity;
    if (typeof productId !== "string" || !UUID.test(productId) || seen.has(productId)) return { ok: false, field: "items" };
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) return { ok: false, field: "items" };
    seen.add(productId);
    items.push({ productId, quantity });
  }

  return {
    ok: true,
    value: {
      idempotencyKey: input.idempotencyKey.toLowerCase(),
      accessToken: input.accessToken,
      locale: input.locale,
      displayCurrency,
      customer: { name, email, phone },
      stay: { propertyName, deliveryAddress, arrivalDate, arrivalTime, departureDate, guests, instructions },
      deliveryDate,
      deliverySlotId: input.deliverySlotId.toLowerCase(),
      couponCode,
      paymentMethod,
      proofChannel: paymentMethod === "bank_transfer" ? proofChannel : null,
      privacyAccepted: true,
      items,
    },
  };
}

/** Día ISO de la semana (1 = lunes … 7 = domingo) de una fecha AAAA-MM-DD. */
export function isoWeekday(date: string): number {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

/**
 * Horarios elegibles para una fecha: activos ese día de la semana, fecha no
 * bloqueada, dentro de la estancia y con la anticipación mínima (V2 6.2).
 */
export function eligibleSlots(input: {
  slots: DeliverySlotOption[];
  blackoutDates: string[];
  deliveryDate: string;
  arrivalDate: string;
  departureDate: string;
  minLeadHours: number;
  now: string;
}): DeliverySlotOption[] {
  if (!input.deliveryDate || input.blackoutDates.includes(input.deliveryDate)) return [];
  const weekday = isoWeekday(input.deliveryDate);
  return input.slots.filter(
    (slot) =>
      slot.weekdays.includes(weekday) &&
      checkDeliverySchedule({
        deliveryDate: input.deliveryDate,
        slot,
        arrivalDate: input.arrivalDate,
        departureDate: input.departureDate,
        now: input.now,
        minLeadHours: input.minLeadHours,
      }).ok,
  );
}

/** Código de error de la base (`lead_time_not_met: …` → `lead_time_not_met`). */
export function databaseErrorCode(message: string | undefined | null): string {
  const match = /^([A-Za-z_]+)/.exec(message ?? "");
  return match ? match[1] : "unknown";
}
