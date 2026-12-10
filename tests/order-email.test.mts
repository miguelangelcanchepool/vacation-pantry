import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { CustomerOrder } from "../src/lib/orders/customer-types";
import { buildOrderConfirmationMessage, SUPPORT_EMAIL, SUPPORT_WHATSAPP } from "../src/lib/email/order-confirmation-message";

import { readOrderEmailConfig } from "../src/lib/email/order-email-config";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const TOKEN = "Abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE";
const TRACKING = `https://tienda.example.com/es/pedido/VP-000123?t=${TOKEN}`;

function order(overrides: Partial<CustomerOrder> = {}): CustomerOrder {
  return {
    orderId: "00000000-0000-4000-8000-000000000001",
    orderNumber: "VP-000123",
    status: "pending_payment",
    paymentStatus: "pending",
    locale: "es",
    customerName: "Ana Prueba",
    propertyName: "Villa Example",
    deliveryDate: "2026-12-20",
    slotLabel: { es: "Mañana (9:00–12:00)", en: "Morning (9:00–12:00)" },
    deliveryWindowStart: "09:00",
    deliveryWindowEnd: "12:00",
    itemsSubtotalCents: 12000,
    discountCents: 0,
    deliveryFeeCents: 5000,
    totalCents: 17000,
    taxIvaCents: 2345,
    taxIepsCents: 0,
    couponCode: null,
    placedAt: "2026-12-10T18:30:00Z",
    paymentDueAt: null,
    paidAt: null,
    deliveredAt: null,
    cancelledAt: null,
    payment: { providerCode: "bank_transfer", status: "pending", proofChannel: "whatsapp" },
    refundedCents: 0,
    items: [
      { id: "i1", lineNumber: 1, name: { es: "Agua Tónica", en: "Tonic Water" }, unit: { es: "500 ml", en: "500 ml" }, imagePath: null, quantity: 2, unitPriceCents: 5000, lineTotalCents: 10000, status: "pending", substitutesItemId: null },
      { id: "i2", lineNumber: 2, name: { es: "Leche", en: "Milk" }, unit: { es: null, en: null }, imagePath: null, quantity: 1, unitPriceCents: 2000, lineTotalCents: 2000, status: "pending", substitutesItemId: null },
    ],
    substitutions: [],
    history: [],
    ...overrides,
  };
}

const build = (o: CustomerOrder) => buildOrderConfirmationMessage({ order: o, trackingUrl: TRACKING });

describe("correo de confirmación: contenido", () => {
  const msg = build(order());
  for (const [label, body] of [["texto", msg.text], ["HTML", msg.html]] as const) {
    it(`${label}: número, fecha, estado, pago y entrega`, () => {
      assert.match(body, /VP-000123/);
      assert.match(body, /10 de diciembre de 2026/);
      assert.match(body, /Pendiente de pago/);
      assert.match(body, /Transferencia bancaria/);
      assert.match(body, /Mañana \(9:00–12:00\)/);
    });
    it(`${label}: productos, cantidades, precios e importes guardados`, () => {
      assert.match(body, /Agua Tónica · 500 ml/);
      assert.match(body, /Leche/);
      for (const amount of ["$50.00", "$100.00", "$20.00", "$120.00", "$23.45", "$170.00"]) assert.ok(body.includes(amount), amount);
      assert.ok(body.includes("Entrega") && body.includes("IVA incluido") && body.includes("Total"));
      assert.ok(!body.includes("IEPS"), "IEPS solo si aplica");
      assert.ok(!body.includes("Descuento"), "descuento solo si aplica");
    });
    it(`${label}: aviso de transferencia y bloque de soporte`, () => {
      assert.match(body, /pago queda pendiente de confirmación/);
      assert.ok(body.includes("¿Presentas algún problema con tu pedido?"));
      assert.ok(body.includes(SUPPORT_EMAIL) && SUPPORT_EMAIL === "pantryvacation@gmail.com");
      assert.ok(body.includes(SUPPORT_WHATSAPP) && SUPPORT_WHATSAPP === "+52 998 316 3040");
    });
  }
  it("asunto con el número de pedido", () => assert.equal(msg.subject, "Recibimos tu pedido VP-000123 · Vacation Pantry"));
  it("descuento e IEPS aparecen cuando la base los guardó", () => {
    const m = build(order({ discountCents: 1000, taxIepsCents: 150 }));
    assert.ok(m.text.includes("Descuento: −$10.00") && m.text.includes("IEPS incluido: $1.50"));
  });
  it("sin aviso de transferencia con otro método", () => {
    const m = build(order({ payment: { providerCode: "mercadopago", status: "pending", proofChannel: null } }));
    assert.ok(!m.text.includes("pendiente de confirmación") && m.text.includes("Mercado Pago"));
  });
  it("líneas retiradas o no disponibles no se listan", () => {
    const o = order();
    o.items[1] = { ...o.items[1], status: "removed" };
    assert.ok(!build(o).text.includes("Leche"));
  });
  it("en inglés para pedidos en inglés", () => {
    const m = build(order({ locale: "en", status: "preparing" }));
    assert.match(m.subject, /^We received your order VP-000123/);
    assert.ok(m.text.includes("Being prepared") && m.text.includes("Tonic Water") && m.text.includes("Having a problem with your order?"));
  });
  it("sin imágenes ni recursos externos", () => {
    assert.doesNotMatch(msg.html, /<img|<script|<link|url\(/i);
  });
});

describe("correo de confirmación: escapado", () => {
  const evil = '<script>alert("x")</script> & <b onmouseover=1>';
  const o = order({ customerName: `${evil}\nBcc: otro@example.com`, slotLabel: { es: evil, en: evil } });
  o.items[0] = { ...o.items[0], name: { es: evil, en: evil }, unit: { es: '"><img src=x>', en: null } };
  const m = build(o);
  it("el HTML no contiene marcado inyectado", () => {
    assert.doesNotMatch(m.html, /<script|<b onmouseover|<img/i);
    assert.ok(m.html.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &lt;b onmouseover=1&gt;"));
    assert.ok(m.html.includes("&quot;&gt;&lt;img src=x&gt;"));
  });
  it("los saltos de línea del nombre no crean líneas nuevas", () => {
    assert.doesNotMatch(m.text, /\nBcc:/);
    assert.ok(!m.subject.includes("\n"));
  });
  it("el enlace va escapado dentro del atributo href", () => {
    const tricky = build(order()).html.replace(TRACKING, "");
    assert.ok(!tricky.includes(TOKEN), "el secreto solo aparece en el enlace");
    const withQuote = buildOrderConfirmationMessage({ order: order(), trackingUrl: 'https://x.example.com/?a="><b>' });
    assert.ok(withQuote.html.includes('href="https://x.example.com/?a=&quot;&gt;&lt;b&gt;"'));
  });
});

describe("correo de confirmación: configuración", () => {
  const BASE = { ORDER_EMAIL_ENABLED: "true", GMAIL_SMTP_USER: "tienda@example.com", GMAIL_SMTP_APP_PASSWORD: "abcd efgh ijkl mnop" } as unknown as NodeJS.ProcessEnv;
  it("apagado sin ORDER_EMAIL_ENABLED=true (las invitaciones no lo encienden)", () => {
    assert.equal(readOrderEmailConfig({ ...BASE, ORDER_EMAIL_ENABLED: "" } as NodeJS.ProcessEnv), null);
    assert.equal(readOrderEmailConfig({ ...BASE, ORDER_EMAIL_ENABLED: "", INVITE_EMAIL_ENABLED: "true" } as NodeJS.ProcessEnv), null);
  });
  it("apagado si falta usuario o contraseña", () => {
    assert.equal(readOrderEmailConfig({ ...BASE, GMAIL_SMTP_USER: "" } as NodeJS.ProcessEnv), null);
    assert.equal(readOrderEmailConfig({ ...BASE, GMAIL_SMTP_APP_PASSWORD: " " } as NodeJS.ProcessEnv), null);
  });
  it("Gmail por defecto, 465 con TLS, contraseña sin espacios, remitente de la cuenta", () => {
    const c = readOrderEmailConfig(BASE);
    assert.ok(c);
    assert.deepEqual([c.host, c.port, c.secure, c.pass, c.from], ["smtp.gmail.com", 465, true, "abcdefghijklmnop", "Vacation Pantry <tienda@example.com>"]);
  });
  it("sin configuración no envía ni consulta nada", () => {
    const sender = read("src/lib/email/order-confirmation-email.ts");
    const check = sender.indexOf("if (!config) return { status: \"disabled\" };");
    assert.ok(check > 0 && check < sender.indexOf("getCustomerOrder(input."));
  });
});

describe("correo de confirmación: integración con el checkout", () => {
  const actions = read("src/lib/checkout/actions.ts");
  const sender = read("src/lib/email/order-confirmation-email.ts");
  it("solo se programa cuando la base devuelve created === true, después de responder", () => {
    const calls = actions.match(/sendOrderConfirmationEmail\(/g) ?? [];
    assert.equal(calls.length, 1);
    assert.match(actions, /if \(order\.created === true\) \{\s*\n\s*after\(\(\) => sendOrderConfirmationEmail\(/);
  });
  it("el envío no puede afectar al pedido: nunca lanza", () => {
    assert.match(sender, /export async function sendOrderConfirmationEmail[\s\S]*?\{\s*\n\s*try \{/);
    assert.match(sender, /\} catch \{\s*\n\s*console\.error\("\[email\] confirmación de pedido falló", \{ error: "send_failed" \}\);/);
  });
  it("los registros solo llevan un código corto (sin destinatario, pedido ni enlace)", () => {
    const logs = [...sender.matchAll(/console\.(?:error|warn|log|info)\(([^;]*)\);/g)].map((m) => m[1]);
    assert.ok(logs.length >= 3);
    for (const args of logs) assert.match(args, /^"\[email\] [^"]+", \{ (error|reason)(: "[a-z_]+")? \}$/, args);
    assert.match(sender, /logger: false/);
    assert.match(sender, /debug: false/);
  });
  it("destinatario e importes salen de la base", () => {
    assert.match(sender, /getCustomerOrder\(input\.orderNumber, input\.accessToken\)/);
    assert.match(sender, /from\("orders"\)\.select\("customer_email"\)/);
  });
  it(".env.example documenta las variables sin valores", () => {
    const example = read(".env.example");
    for (const name of ["ORDER_EMAIL_ENABLED", "ORDER_EMAIL_FROM", "ORDER_SMTP_HOST", "ORDER_SMTP_PORT"]) assert.match(example, new RegExp(`^${name}=$`, "m"));
  });
});
