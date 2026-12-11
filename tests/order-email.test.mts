import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { CustomerOrder } from "../src/lib/orders/customer-types";
import { buildOrderConfirmationMessage, SUPPORT_EMAIL, SUPPORT_WHATSAPP } from "../src/lib/email/order-confirmation-message";
import { clearGmailTokenCache, sendGmailMessage } from "../src/lib/email/gmail-api";
import { GMAIL_SEND_URL, GOOGLE_TOKEN_URL, readOrderEmailConfig, type GmailApiConfig } from "../src/lib/email/order-email-config";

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
  const BASE = {
    ORDER_EMAIL_ENABLED: "true",
    GMAIL_SENDER: "tienda@example.com",
    GMAIL_OAUTH_CLIENT_ID: "cliente-prueba.apps.googleusercontent.com",
    GMAIL_OAUTH_CLIENT_SECRET: "secreto-ficticio",
    GMAIL_OAUTH_REFRESH_TOKEN: "refresh-ficticio",
  } as unknown as NodeJS.ProcessEnv;
  const env = (extra: Record<string, string>) => ({ ...BASE, ...extra }) as unknown as NodeJS.ProcessEnv;
  it("apagado sin ORDER_EMAIL_ENABLED=true (las invitaciones no lo encienden)", () => {
    assert.equal(readOrderEmailConfig(env({ ORDER_EMAIL_ENABLED: "" })), null);
    assert.equal(readOrderEmailConfig(env({ ORDER_EMAIL_ENABLED: "", INVITE_EMAIL_ENABLED: "true" })), null);
  });
  it("apagado si falta el remitente o cualquier credencial OAuth", () => {
    for (const name of ["GMAIL_SENDER", "GMAIL_OAUTH_CLIENT_ID", "GMAIL_OAUTH_CLIENT_SECRET", "GMAIL_OAUTH_REFRESH_TOKEN"]) {
      assert.equal(readOrderEmailConfig(env({ [name]: " " })), null, name);
    }
    assert.equal(readOrderEmailConfig(env({ GMAIL_SENDER: "no-es-correo" })), null);
  });
  it("endpoints de Google por defecto y remitente de la cuenta", () => {
    const c = readOrderEmailConfig(BASE);
    assert.ok(c);
    assert.deepEqual([c.tokenUrl, c.sendUrl, c.from], [GOOGLE_TOKEN_URL, GMAIL_SEND_URL, "Vacation Pantry <tienda@example.com>"]);
    assert.equal(GOOGLE_TOKEN_URL, "https://oauth2.googleapis.com/token");
    assert.equal(GMAIL_SEND_URL, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
  });
  it("el servidor simulado solo se acepta en local y en esta máquina", () => {
    const local = { GMAIL_OAUTH_TOKEN_URL: "http://127.0.0.1:4455/token", GMAIL_API_SEND_URL: "http://localhost:4455/send" };
    const c = readOrderEmailConfig(env(local));
    assert.deepEqual([c?.tokenUrl, c?.sendUrl], ["http://127.0.0.1:4455/token", "http://localhost:4455/send"]);
    const deployments: Array<Record<string, string>> = [{ VERCEL_ENV: "production" }, { VERCEL_ENV: "preview" }, { APP_ENV: "production" }];
    for (const deployed of deployments) {
      const d = readOrderEmailConfig(env({ ...local, ...deployed }));
      assert.deepEqual([d?.tokenUrl, d?.sendUrl], [GOOGLE_TOKEN_URL, GMAIL_SEND_URL], JSON.stringify(deployed));
    }
    for (const bad of ["https://evil.example.com/token", "http://127.0.0.1.evil.com/t", "http://u:p@127.0.0.1/t", "file:///etc/passwd"]) {
      assert.equal(readOrderEmailConfig(env({ GMAIL_OAUTH_TOKEN_URL: bad }))?.tokenUrl, GOOGLE_TOKEN_URL, bad);
    }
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
    const gmail = read("src/lib/email/gmail-api.ts");
    assert.doesNotMatch(gmail, /console\./, "gmail-api.ts no registra nada");
    assert.match(gmail, /logger: false, debug: false/);
  });
  it("destinatario e importes salen de la base", () => {
    assert.match(sender, /getCustomerOrder\(input\.orderNumber, input\.accessToken\)/);
    assert.match(sender, /from\("orders"\)\.select\("customer_email"\)/);
  });
  it(".env.example documenta las variables sin valores", () => {
    const example = read(".env.example");
    const names = ["ORDER_EMAIL_ENABLED", "GMAIL_SENDER", "GMAIL_OAUTH_CLIENT_ID", "GMAIL_OAUTH_CLIENT_SECRET", "GMAIL_OAUTH_REFRESH_TOKEN", "ORDER_EMAIL_FROM", "GMAIL_OAUTH_TOKEN_URL", "GMAIL_API_SEND_URL"];
    for (const name of names) assert.match(example, new RegExp(`^${name}=$`, "m"));
  });
});

describe("correo de confirmación: Gmail API (servidor de Google simulado)", () => {
  const CONFIG: GmailApiConfig = {
    clientId: "cliente-prueba",
    clientSecret: "SECRETO-CLIENTE-XYZ",
    refreshToken: "REFRESH-TOKEN-XYZ",
    sender: "tienda@example.com",
    from: "Vacation Pantry <tienda@example.com>",
    tokenUrl: "http://127.0.0.1:1/token",
    sendUrl: "http://127.0.0.1:1/send",
  };
  const MESSAGE = { to: "cliente@example.com", subject: "Recibimos tu pedido VP-000123 · Vacation Pantry", text: "Hola, Ana", html: "<p>Hola, Ana &amp; Co</p>" };

  type Call = { url: string; init: RequestInit };
  /** Google simulado: cada respuesta del guion se usa en orden. */
  function fakeGoogle(script: Array<{ status: number; body?: unknown } | Error>) {
    const calls: Call[] = [];
    const fetch = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const next = script.shift();
      if (!next) throw new Error("llamada inesperada");
      if (next instanceof Error) throw next;
      return new Response(JSON.stringify(next.body ?? {}), { status: next.status, headers: { "content-type": "application/json" } });
    };
    return { calls, fetch };
  }
  const token = (access: string, expires = 3599) => ({ status: 200, body: { access_token: access, expires_in: expires, token_type: "Bearer", scope: "https://www.googleapis.com/auth/gmail.send" } });

  it("renueva el access token con el refresh token y envía por users.messages.send", async () => {
    clearGmailTokenCache();
    const google = fakeGoogle([token("ACCESS-1"), { status: 200, body: { id: "m1" } }]);
    assert.deepEqual(await sendGmailMessage(CONFIG, MESSAGE, { fetch: google.fetch }), { status: "sent" });
    const [tokenCall, sendCall] = google.calls;
    assert.equal(tokenCall.url, CONFIG.tokenUrl);
    assert.equal(tokenCall.init.method, "POST");
    const form = new URLSearchParams(String(tokenCall.init.body));
    assert.deepEqual(Object.fromEntries(form), { grant_type: "refresh_token", client_id: "cliente-prueba", client_secret: "SECRETO-CLIENTE-XYZ", refresh_token: "REFRESH-TOKEN-XYZ" });
    assert.equal(sendCall.url, CONFIG.sendUrl);
    assert.equal((sendCall.init.headers as Record<string, string>).authorization, "Bearer ACCESS-1");
    assert.equal(tokenCall.init.redirect, "error");
    assert.equal(sendCall.init.redirect, "error");
  });

  it("el mensaje enviado es el mismo correo: remitente, destinatario, asunto, texto y HTML", async () => {
    clearGmailTokenCache();
    const google = fakeGoogle([token("ACCESS-1"), { status: 200 }]);
    await sendGmailMessage(CONFIG, MESSAGE, { fetch: google.fetch });
    const raw = JSON.parse(String(google.calls[1].init.body)).raw as string;
    assert.match(raw, /^[A-Za-z0-9_-]+$/, "base64url sin relleno");
    const mime = Buffer.from(raw, "base64url").toString("utf8");
    assert.match(mime, /^From: Vacation Pantry <tienda@example\.com>$/m);
    assert.match(mime, /^To: cliente@example\.com$/m);
    assert.match(mime, /^Subject: =\?UTF-8\?Q\?Recibimos_tu_pedido_VP-000123/m);
    assert.match(mime, /multipart\/alternative/);
    assert.match(mime, /Content-Type: text\/plain; charset=utf-8[\s\S]*Hola, Ana/);
    assert.match(mime, /Content-Type: text\/html; charset=utf-8[\s\S]*<p>Hola, Ana &amp; Co<\/p>/);
    assert.doesNotMatch(mime, /SECRETO|REFRESH|ACCESS-1/);
  });

  it("reutiliza el access token hasta poco antes de vencer y después lo renueva", async () => {
    clearGmailTokenCache();
    let clock = 1_000_000;
    const now = () => clock;
    const google = fakeGoogle([token("ACCESS-1", 3600), { status: 200 }, { status: 200 }, token("ACCESS-2", 3600), { status: 200 }]);
    await sendGmailMessage(CONFIG, MESSAGE, { fetch: google.fetch, now });
    clock += 30 * 60_000;
    await sendGmailMessage(CONFIG, MESSAGE, { fetch: google.fetch, now });
    clock += 30 * 60_000;
    await sendGmailMessage(CONFIG, MESSAGE, { fetch: google.fetch, now });
    assert.deepEqual(google.calls.map((c) => c.url.endsWith("/token") ? "token" : "send"), ["token", "send", "send", "token", "send"]);
    assert.equal((google.calls[4].init.headers as Record<string, string>).authorization, "Bearer ACCESS-2");
  });

  it("si Google rechaza el access token (401), renueva y reintenta una sola vez", async () => {
    clearGmailTokenCache();
    const google = fakeGoogle([token("ACCESS-1"), { status: 401 }, token("ACCESS-2"), { status: 200 }]);
    assert.deepEqual(await sendGmailMessage(CONFIG, MESSAGE, { fetch: google.fetch }), { status: "sent" });
    clearGmailTokenCache();
    const again = fakeGoogle([token("ACCESS-1"), { status: 401 }, token("ACCESS-2"), { status: 401 }]);
    assert.deepEqual(await sendGmailMessage(CONFIG, MESSAGE, { fetch: again.fetch }), { status: "failed", error: "auth_failed" });
    assert.equal(again.calls.length, 4);
  });

  it("errores de Google se reducen a un código corto, sin lanzar", async () => {
    const cases: Array<[Array<{ status: number; body?: unknown } | Error>, string]> = [
      [[{ status: 400, body: { error: "invalid_grant", error_description: "Token has been expired or revoked." } }], "auth_failed"],
      [[{ status: 401, body: { error: "invalid_client" } }], "auth_failed"],
      [[{ status: 200, body: {} }], "auth_failed"],
      [[{ status: 503 }], "connection_failed"],
      [[token("A"), { status: 403, body: { error: { message: "Request had insufficient authentication scopes." } } }], "auth_failed"],
      [[token("A"), { status: 400 }], "rejected"],
      [[token("A"), { status: 429 }], "rejected"],
      [[token("A"), { status: 500 }], "connection_failed"],
      [[new TypeError("fetch failed")], "connection_failed"],
      [[Object.assign(new Error("timeout"), { name: "TimeoutError" })], "timeout"],
    ];
    for (const [script, error] of cases) {
      clearGmailTokenCache();
      const google = fakeGoogle([...script]);
      const outcome = await sendGmailMessage(CONFIG, MESSAGE, { fetch: google.fetch });
      assert.deepEqual(outcome, { status: "failed", error }, JSON.stringify(script));
      assert.doesNotMatch(JSON.stringify(outcome), /SECRETO|REFRESH|ACCESS|invalid_grant|scopes/);
    }
  });

  it("solo pide el permiso gmail.send en la documentación y nunca mail.google.com", () => {
    const sources = read("src/lib/email/gmail-api.ts") + read("src/lib/email/order-email-config.ts") + read(".env.example");
    assert.match(sources, /gmail\.send/);
    assert.doesNotMatch(sources, /https:\/\/mail\.google\.com\//);
  });
});
