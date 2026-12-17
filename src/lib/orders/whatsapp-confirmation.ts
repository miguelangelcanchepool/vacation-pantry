/**
 * Aviso de pago confirmado por WhatsApp con enlaces wa.me (sin API de pago).
 * El personal abre WhatsApp con el mensaje preparado y pulsa Enviar: aquí no se
 * envía nada. Funciones puras: se prueban sin red ni base.
 */

/** Lada de México (la tienda opera en Isla Mujeres). */
const MX = "52";

/**
 * Teléfono del cliente en formato internacional para wa.me (solo dígitos, sin
 * «+» ni ceros iniciales), o null si no se puede interpretar con seguridad.
 *
 * - 10 dígitos → número mexicano: se antepone 52.
 * - +52 / 0052 / 52 con 10 dígitos → se respeta sin duplicar la lada.
 * - +52 1 … (prefijo móvil antiguo) → 52 + 10 dígitos.
 * - 044 / 045 + 10 dígitos (marcación local antigua) → 52 + 10 dígitos.
 * - Otro país con «+» o «00» (p. ej. +1 …, +44 …) → se respeta tal cual.
 */
export function normalizeWhatsAppPhone(raw: string | null | undefined): string | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const explicitInternational = text.startsWith("+") || /^00/.test(text.replace(/[^\d+]/g, ""));
  let digits = text.replace(/\D/g, "");
  if (!explicitInternational && /^0(44|45)\d{10}$/.test(digits)) digits = digits.slice(3);
  if (/^00/.test(digits)) digits = digits.slice(2);

  if (!explicitInternational && digits.length === 10) return `${MX}${digits}`;
  if (digits.startsWith(MX)) {
    const national = digits.slice(MX.length);
    if (national.length === 10) return digits;
    if (national.length === 11 && national.startsWith("1")) return `${MX}${national.slice(1)}`;
    // Lada de México con una longitud que no corresponde: mejor no adivinar.
    return null;
  }
  // Otro país: E.164 permite de 8 a 15 dígitos con la lada.
  if (explicitInternational && digits.length >= 8 && digits.length <= 15 && !digits.startsWith("0")) return digits;
  // Sin «+»: 11 dígitos que empiezan con 1 (EE. UU./Canadá) es inequívoco.
  if (!explicitInternational && digits.length === 11 && digits.startsWith("1")) return digits;
  return null;
}

/** Quita saltos de línea y caracteres de control de los datos del cliente. */
function oneLine(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Solo el nombre de pila, para un saludo natural. */
function firstName(fullName: string): string {
  const clean = oneLine(fullName);
  return clean.split(" ")[0] || clean;
}

export function buildPaymentConfirmedMessage(input: {
  customerName: string;
  orderNumber: string;
  trackingUrl: string;
  locale: "es" | "en";
}): string {
  const name = firstName(input.customerName);
  const order = oneLine(input.orderNumber);
  const url = oneLine(input.trackingUrl);
  if (input.locale === "en") {
    return [
      `Hi, ${name}! 👋`,
      "Your payment has been confirmed! ✅",
      `Your Vacation Pantry order ${order} is confirmed.`,
      "You can check your order status here:",
      url,
      "Thank you for trusting us! 🌴",
    ].join("\n");
  }
  return [
    `¡Hola, ${name}! 👋`,
    "¡Tu pago ha sido confirmado! ✅",
    `Tu pedido ${order} de Vacation Pantry está confirmado.`,
    "Puedes consultar el estado de tu pedido aquí:",
    url,
    "¡Gracias por confiar en nosotros! 🌴",
  ].join("\n");
}

/** https://wa.me/<teléfono>?text=<mensaje codificado>. */
export function whatsAppLink(phone: string, message: string): string {
  if (!/^\d{8,15}$/.test(phone)) throw new Error("invalid_phone");
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
