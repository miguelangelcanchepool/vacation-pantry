import type { CustomerOrder } from "@/lib/orders/customer-types";
import { formatMoney } from "@/lib/money";

/**
 * Correo de confirmación de pedido (texto y HTML). Solo usa los importes que
 * la base guardó para el pedido (store_get_order): no recalcula precios,
 * descuentos, entrega ni impuestos. Todo texto que viene de la base o del
 * cliente se escapa antes de entrar al HTML. Sin imágenes ni recursos externos.
 */

export type OrderConfirmationInput = {
  order: CustomerOrder;
  /** Enlace privado de seguimiento (contiene el secreto del cliente: no registrar). */
  trackingUrl: string;
};

export type OrderConfirmationMessage = { subject: string; text: string; html: string };

export const SUPPORT_EMAIL = "pantryvacation@gmail.com";
export const SUPPORT_WHATSAPP = "+52 998 316 3040";
const SUPPORT_WHATSAPP_LINK = "https://wa.me/529983163040";

const BRAND = { ocean: "#072f45", oceanText: "#0b4060", lagoon: "#0d8f8a", lagoonSoft: "#dff5f1", sand: "#d2b98f", line: "#e2e8ec", muted: "#5b6b75" };

// Mismos textos de estado que la página de seguimiento (Tracking.status).
const STATUS: Record<"es" | "en", Record<CustomerOrder["status"], string>> = {
  es: {
    pending_payment: "Pendiente de pago",
    payment_confirmed: "Pago confirmado",
    preparing: "En preparación",
    awaiting_substitution_approval: "Esperando tu autorización",
    ready_for_delivery: "Listo para entrega",
    out_for_delivery: "En camino",
    delivered: "Entregado",
    cancelled: "Cancelado",
  },
  en: {
    pending_payment: "Awaiting payment",
    payment_confirmed: "Payment confirmed",
    preparing: "Being prepared",
    awaiting_substitution_approval: "Waiting for your approval",
    ready_for_delivery: "Ready for delivery",
    out_for_delivery: "On the way",
    delivered: "Delivered",
    cancelled: "Cancelled",
  },
};

const PAYMENT: Record<"es" | "en", Record<string, string>> = {
  es: { bank_transfer: "Transferencia bancaria", mercadopago: "Mercado Pago (tarjeta)" },
  en: { bank_transfer: "Bank transfer", mercadopago: "Mercado Pago (card)" },
};

const COPY = {
  es: {
    subject: (n: string) => `Recibimos tu pedido ${n} · Vacation Pantry`,
    greeting: (name: string) => `Hola, ${name}:`,
    intro: "Gracias por tu compra. Registramos tu pedido correctamente.",
    order: "Pedido",
    date: "Fecha del pedido",
    status: "Estado",
    payment: "Método de pago",
    delivery: "Entrega",
    product: "Producto",
    qty: "Cant.",
    price: "Precio",
    lineTotal: "Importe",
    subtotal: "Subtotal",
    discount: "Descuento",
    deliveryFee: "Entrega",
    iva: "IVA incluido",
    ieps: "IEPS incluido",
    total: "Total",
    transfer: "Elegiste transferencia bancaria: tu pago queda pendiente de confirmación. Te avisaremos cuando lo verifiquemos.",
    track: "Ver mi pedido",
    trackText: "Consulta el estado de tu pedido en este enlace privado (no lo compartas):",
    supportTitle: "¿Presentas algún problema con tu pedido?",
    supportEmail: "Correo",
    supportWhatsapp: "WhatsApp",
    footer: "Supermercado digital · Isla Mujeres",
  },
  en: {
    subject: (n: string) => `We received your order ${n} · Vacation Pantry`,
    greeting: (name: string) => `Hi ${name},`,
    intro: "Thank you for your purchase. Your order was placed successfully.",
    order: "Order",
    date: "Order date",
    status: "Status",
    payment: "Payment method",
    delivery: "Delivery",
    product: "Product",
    qty: "Qty",
    price: "Price",
    lineTotal: "Amount",
    subtotal: "Subtotal",
    discount: "Discount",
    deliveryFee: "Delivery",
    iva: "VAT included",
    ieps: "IEPS included",
    total: "Total",
    transfer: "You chose bank transfer: your payment is pending confirmation. We will let you know once we verify it.",
    track: "View my order",
    trackText: "Check your order status with this private link (do not share it):",
    supportTitle: "Having a problem with your order?",
    supportEmail: "Email",
    supportWhatsapp: "WhatsApp",
    footer: "Digital grocery · Isla Mujeres",
  },
} as const;

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}

/** Quita saltos de línea y caracteres de control (asunto y texto plano). */
function oneLine(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
}

function formatDateTime(iso: string, locale: "es" | "en"): string {
  return new Intl.DateTimeFormat(locale === "es" ? "es-MX" : "en-US", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "America/Cancun",
  }).format(new Date(iso));
}

function formatDeliveryDate(date: string, locale: "es" | "en"): string {
  return new Intl.DateTimeFormat(locale === "es" ? "es-MX" : "en-US", { dateStyle: "full", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

/** Líneas que se muestran: las retiradas o no disponibles no se cobran. */
function billableItems(order: CustomerOrder) {
  return order.items.filter((item) => item.status !== "removed" && item.status !== "unavailable");
}

function itemName(item: CustomerOrder["items"][number], locale: "es" | "en"): string {
  const name = item.name[locale] || item.name.es || item.name.en;
  const unit = item.unit[locale] || item.unit.es || item.unit.en;
  return oneLine(unit ? `${name} · ${unit}` : name);
}

export function buildOrderConfirmationMessage(input: OrderConfirmationInput): OrderConfirmationMessage {
  const { order } = input;
  const locale = order.locale === "en" ? "en" : "es";
  const t = COPY[locale];
  const money = (cents: number) => formatMoney(cents, locale);
  const number = oneLine(order.orderNumber);
  const name = oneLine(order.customerName);
  const status = STATUS[locale][order.status] ?? order.status;
  const providerCode = order.payment?.providerCode ?? "";
  const payment = PAYMENT[locale][providerCode] ?? oneLine(providerCode);
  const isTransfer = providerCode === "bank_transfer";
  const placedAt = formatDateTime(order.placedAt, locale);
  const slot = oneLine(order.slotLabel[locale] || order.slotLabel.es || "");
  const delivery = [formatDeliveryDate(order.deliveryDate, locale), slot].filter(Boolean).join(" · ");
  const items = billableItems(order);

  const totals: Array<[string, string]> = [[t.subtotal, money(order.itemsSubtotalCents)]];
  if (order.discountCents > 0) totals.push([t.discount, `−${money(order.discountCents)}`]);
  totals.push([t.deliveryFee, money(order.deliveryFeeCents)]);
  if (order.taxIvaCents > 0) totals.push([t.iva, money(order.taxIvaCents)]);
  if (order.taxIepsCents > 0) totals.push([t.ieps, money(order.taxIepsCents)]);

  const text = [
    t.greeting(name),
    "",
    t.intro,
    "",
    `${t.order}: ${number}`,
    `${t.date}: ${placedAt}`,
    `${t.status}: ${status}`,
    `${t.payment}: ${payment}`,
    `${t.delivery}: ${delivery}`,
    "",
    ...items.map((item) => `- ${item.quantity} × ${itemName(item, locale)} · ${money(item.unitPriceCents)} = ${money(item.lineTotalCents)}`),
    "",
    ...totals.map(([label, value]) => `${label}: ${value}`),
    `${t.total}: ${money(order.totalCents)}`,
    ...(isTransfer ? ["", t.transfer] : []),
    "",
    t.trackText,
    input.trackingUrl,
    "",
    t.supportTitle,
    `${t.supportEmail}: ${SUPPORT_EMAIL}`,
    `${t.supportWhatsapp}: ${SUPPORT_WHATSAPP}`,
    "",
    `Vacation Pantry · ${t.footer}`,
  ].join("\n");

  const e = escapeHtml;
  const cell = "padding:8px 0;border-bottom:1px solid " + BRAND.line + ";";
  const rows = items
    .map(
      (item) =>
        `<tr><td style="${cell}">${e(itemName(item, locale))}</td><td style="${cell}text-align:center;">${item.quantity}</td><td style="${cell}text-align:right;white-space:nowrap;">${e(money(item.unitPriceCents))}</td><td style="${cell}text-align:right;white-space:nowrap;">${e(money(item.lineTotalCents))}</td></tr>`,
    )
    .join("");
  const totalRows = totals
    .map(([label, value]) => `<tr><td style="padding:4px 0;color:${BRAND.muted};">${e(label)}</td><td style="padding:4px 0;text-align:right;white-space:nowrap;">${e(value)}</td></tr>`)
    .join("");
  const detail = (label: string, value: string) =>
    `<tr><td style="padding:3px 12px 3px 0;color:${BRAND.muted};white-space:nowrap;vertical-align:top;">${e(label)}</td><td style="padding:3px 0;">${e(value)}</td></tr>`;

  const html = `<!doctype html>
<html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(t.subject(number))}</title></head>
<body style="margin:0;padding:0;background:#f4f7f8;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7f8;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:${BRAND.oceanText};">
<tr><td style="background:${BRAND.ocean};padding:22px 28px;">
<div style="font-family:Georgia,'Times New Roman',serif;font-size:24px;color:#ffffff;">Vacation <span style="color:${BRAND.sand};">Pantry</span></div>
<div style="font-size:13px;color:#cfe3ea;">${e(t.footer)}</div>
</td></tr>
<tr><td style="padding:24px 28px 8px;">
<p style="margin:0 0 8px;">${e(t.greeting(name))}</p>
<p style="margin:0 0 16px;">${e(t.intro)}</p>
<div style="background:${BRAND.lagoonSoft};border-radius:8px;padding:12px 16px;margin:0 0 16px;">
<div style="font-size:13px;color:${BRAND.muted};">${e(t.order)}</div>
<div style="font-size:22px;font-weight:bold;color:${BRAND.ocean};">${e(number)}</div>
</div>
<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;margin:0 0 16px;">
${detail(t.date, placedAt)}${detail(t.status, status)}${detail(t.payment, payment)}${detail(t.delivery, delivery)}
</table>
${isTransfer ? `<div style="border-left:4px solid ${BRAND.sand};background:#fbf6ec;padding:10px 14px;margin:0 0 16px;font-size:14px;">${e(t.transfer)}</div>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;border-collapse:collapse;">
<tr><th align="left" style="padding:6px 0;border-bottom:2px solid ${BRAND.ocean};">${e(t.product)}</th><th style="padding:6px 0;border-bottom:2px solid ${BRAND.ocean};">${e(t.qty)}</th><th align="right" style="padding:6px 0;border-bottom:2px solid ${BRAND.ocean};">${e(t.price)}</th><th align="right" style="padding:6px 0;border-bottom:2px solid ${BRAND.ocean};">${e(t.lineTotal)}</th></tr>
${rows}
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin:12px 0 0;">
${totalRows}
<tr><td style="padding:8px 0 0;font-weight:bold;font-size:16px;color:${BRAND.ocean};border-top:1px solid ${BRAND.line};">${e(t.total)}</td><td style="padding:8px 0 0;text-align:right;font-weight:bold;font-size:16px;color:${BRAND.ocean};border-top:1px solid ${BRAND.line};white-space:nowrap;">${e(money(order.totalCents))}</td></tr>
</table>
<p style="margin:24px 0;text-align:center;"><a href="${e(input.trackingUrl)}" style="display:inline-block;background:${BRAND.lagoon};color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 24px;border-radius:8px;">${e(t.track)}</a></p>
</td></tr>
<tr><td style="padding:16px 28px 24px;border-top:1px solid ${BRAND.line};font-size:14px;">
<p style="margin:0 0 6px;font-weight:bold;color:${BRAND.ocean};">${e(t.supportTitle)}</p>
<p style="margin:0;">${e(t.supportEmail)}: <a href="mailto:${SUPPORT_EMAIL}" style="color:${BRAND.lagoon};">${SUPPORT_EMAIL}</a><br>${e(t.supportWhatsapp)}: <a href="${SUPPORT_WHATSAPP_LINK}" style="color:${BRAND.lagoon};">${e(SUPPORT_WHATSAPP)}</a></p>
</td></tr>
</table>
</td></tr></table>
</body></html>`;

  return { subject: t.subject(number), text, html };
}
