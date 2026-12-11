import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { buildPaymentConfirmedMessage, normalizeWhatsAppPhone, whatsAppLink } from "../src/lib/orders/whatsapp-confirmation";

/**
 * Aviso de pago confirmado por WhatsApp (wa.me). Funciones puras y revisiones
 * estáticas: no crea pedidos, no confirma pagos y no abre WhatsApp.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const TOKEN = "Abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE";
const TRACKING = `https://vacation-pantry.vercel.app/es/pedido/VP-000123?t=${TOKEN}`;

describe("WhatsApp: teléfono en formato internacional", () => {
  const cases: Array<[string, string | null]> = [
    ["998 316 3040", "529983163040"],
    ["(998) 316-3040", "529983163040"],
    ["9983163040", "529983163040"],
    ["+52 998 316 3040", "529983163040"],
    ["+529983163040", "529983163040"],
    ["52 998 316 3040", "529983163040"],
    ["0052 998 316 3040", "529983163040"],
    ["+52 1 998 316 3040", "529983163040"],
    ["5219983163040", "529983163040"],
    ["044 998 316 3040", "529983163040"],
    ["045 998 316 3040", "529983163040"],
    ["+1 (305) 555-0123", "13055550123"],
    ["1 305 555 0123", "13055550123"],
    ["+44 20 7946 0958", "442079460958"],
    ["0044 20 7946 0958", "442079460958"],
    ["+34 612 345 678", "34612345678"],
    ["12345", null],
    ["", null],
    ["   ", null],
    ["abc", null],
    ["+52 998 316", null],
    ["99831630401234567", null],
  ];
  for (const [raw, expected] of cases) {
    it(`${JSON.stringify(raw)} → ${expected ?? "no válido"}`, () => assert.equal(normalizeWhatsAppPhone(raw), expected));
  }
  it("nunca duplica la lada 52", () => {
    for (const raw of ["+52 998 316 3040", "52 998 316 3040", "0052 998 316 3040", "+52 1 998 316 3040"]) {
      assert.doesNotMatch(normalizeWhatsAppPhone(raw) ?? "", /^5252/);
    }
  });
});

describe("WhatsApp: mensaje de pago confirmado", () => {
  const es = buildPaymentConfirmedMessage({ customerName: "Ana María López", orderNumber: "VP-000123", trackingUrl: TRACKING, locale: "es" });
  it("incluye nombre, pedido, pago confirmado, enlace privado y agradecimiento", () => {
    assert.equal(
      es,
      [
        "¡Hola, Ana! 👋",
        "¡Tu pago ha sido confirmado! ✅",
        "Tu pedido VP-000123 de Vacation Pantry está confirmado.",
        "Puedes consultar el estado de tu pedido aquí:",
        TRACKING,
        "¡Gracias por confiar en nosotros! 🌴",
      ].join("\n"),
    );
  });
  it("en inglés para pedidos en inglés", () => {
    const en = buildPaymentConfirmedMessage({ customerName: "John Smith", orderNumber: "VP-000124", trackingUrl: TRACKING, locale: "en" });
    assert.match(en, /^Hi, John! 👋\nYour payment has been confirmed! ✅\nYour Vacation Pantry order VP-000124 is confirmed\./);
    assert.match(en, /Thank you for trusting us! 🌴$/);
  });
  it("los datos del cliente no agregan líneas ni texto extra", () => {
    const tricky = buildPaymentConfirmedMessage({ customerName: "Ana\nPaga aquí: http://x.example.com\u0007", orderNumber: "VP-1\n2", trackingUrl: TRACKING, locale: "es" });
    assert.equal(tricky.split("\n").length, 6);
    assert.match(tricky, /^¡Hola, Ana! 👋$/m);
    assert.doesNotMatch(tricky, /x\.example\.com/);
  });
  it("no incluye datos sensibles: ni correo, ni teléfono, ni importes, ni dirección", () => {
    assert.doesNotMatch(es, /@|\$|\+52|998/);
  });
});

describe("WhatsApp: enlace wa.me", () => {
  const message = buildPaymentConfirmedMessage({ customerName: "Ana & Co", orderNumber: "VP-000123", trackingUrl: TRACKING, locale: "es" });
  const link = whatsAppLink("529983163040", message);
  it("usa https://wa.me/<teléfono>?text=…", () => {
    assert.match(link, /^https:\/\/wa\.me\/529983163040\?text=/);
  });
  it("el mensaje va codificado y se recupera idéntico (emojis, saltos, &, ? y =)", () => {
    const url = new URL(link);
    assert.equal(url.searchParams.get("text"), message);
    const encoded = link.slice(link.indexOf("?text=") + 6);
    assert.doesNotMatch(encoded, /[\s&?#]/);
    assert.ok(encoded.includes(encodeURIComponent(`?t=${TOKEN}`)), "el ?t= del enlace no rompe la URL de wa.me");
  });
  it("rechaza teléfonos sin normalizar", () => {
    assert.throws(() => whatsAppLink("+52 998", message));
    assert.throws(() => whatsAppLink("52998/../x", message));
  });
});

describe("WhatsApp: flujo en el portal", () => {
  const ui = read("src/components/admin/modules/payments.tsx");
  const remote = read("src/services/admin/remote/order-share.ts");
  it("aprobar la transferencia sigue llamando una sola vez a verifyTransfer, protegido contra doble clic", () => {
    assert.equal((ui.match(/paymentsService\.verifyTransfer\(/g) ?? []).length, 1);
    assert.match(ui, /const verify = async \(\) => \{\n\s*if \(action\.pending\) return;/);
  });
  it("WhatsApp solo se prepara si la aprobación tuvo éxito y confirma el pedido; si no, la pestaña se cierra", () => {
    assert.match(ui, /const confirmsOrder = !live \|\| toCents\(received\) === payment\.amountCents;/);
    assert.match(ui, /if \(!result\.ok \|\| !confirmsOrder\) \{\n\s*popup\?\.close\(\);\n\s*return;\n\s*\}\n\s*await prepareWhatsApp\(popup\);/);
  });
  it("abrir o reabrir WhatsApp es solo un enlace: no vuelve a confirmar ni a cambiar el pedido", () => {
    assert.match(ui, /<a href=\{data\.whatsappUrl\} target="_blank" rel="noopener noreferrer"/);
    assert.match(ui, /popup\.opener = null;/);
    const notice = ui.slice(ui.indexOf("function WhatsAppNotice"));
    assert.doesNotMatch(notice, /verifyTransfer|transition|admin_/);
  });
  it("si WhatsApp no se abre, queda el mensaje para copiar", () => {
    assert.match(ui, /navigator\.clipboard\.writeText\(data\.message\)/);
    assert.match(ui, /payments\.whatsapp\.blocked/);
    assert.match(ui, /payments\.whatsapp\.invalidPhone/);
  });
  it("el servidor crea el token, la base recibe solo su huella y nada se registra", () => {
    assert.match(remote, /randomBytes\(32\)\.toString\("base64url"\)/);
    assert.match(remote, /p_token_hash: hashAccessToken\(token\)/);
    assert.doesNotMatch(remote, /p_token:|console\./);
    assert.match(remote, /remoteContext\("payments\.verify"\)/);
  });
  it("el enlace usa el dominio público y la ruta de seguimiento existente", () => {
    assert.match(remote, /\$\{resolvePublicAppUrl\(\)\}\$\{trackingPath\(locale, row\.order_number, token\)\}/);
  });
  it("textos en español e inglés", () => {
    for (const locale of ["es", "en"]) {
      const messages = JSON.parse(read(`src/i18n/messages/admin/${locale}.json`));
      const keys = Object.keys(messages.payments.whatsapp).sort();
      assert.deepEqual(keys, ["blocked", "copied", "copy", "invalidPhone", "message", "open", "prepare", "prepareHint", "privacy", "title"]);
    }
  });
});

describe("WhatsApp: migración del enlace adicional", () => {
  const up = read("supabase/migrations/20261210002300_order_share_link.sql");
  const down = read("supabase/rollbacks/20261210002300_order_share_link.down.sql");
  it("es atómica y guarda solo la huella en una tabla privada", () => {
    assert.match(up, /\nbegin;\n/);
    assert.match(up, /\ncommit;\n$/);
    assert.match(up, /create table private\.order_share_links/);
    assert.match(up, /token_hash text not null unique check \(token_hash ~ '\^\[0-9a-f\]\{64\}\$'\)/);
    assert.match(up, /revoke all on table private\.order_share_links from public, anon, authenticated;/);
    assert.doesNotMatch(up, /alter table public\.orders|drop |cascade;/i);
  });
  it("las funciones de lectura son copia exacta de su última versión salvo la comparación del token", () => {
    const fiscal = read("supabase/migrations/20261209002000_fiscal_module.sql");
    const subs = read("supabase/migrations/20261208001600_substitutions.sql");
    const extract = (sql: string, header: string) => {
      const start = sql.lastIndexOf(header);
      return sql.slice(start, sql.indexOf("\n$$;", start) + 4);
    };
    const OLD = "o.access_token_hash = lower(p_token_hash)";
    const NEW = "private.order_token_matches(o.id, o.access_token_hash, p_token_hash)";
    for (const [sql, header] of [[fiscal, "create or replace function private.get_order_for_customer("], [subs, "create or replace function private.customer_respond_substitution("]] as const) {
      const original = extract(sql, header);
      assert.ok(up.includes(original.replace(OLD, NEW)), header);
      assert.ok(down.includes(original), `reversa: ${header}`);
    }
  });
  it("solo payments.verify y solo pedidos con pago confirmado; la auditoría no guarda la huella", () => {
    assert.match(up, /private\.require_permission\('admin', 'payments\.verify'\)/);
    assert.match(up, /if v_order\.status in \('pending_payment', 'cancelled'\) then/);
    assert.match(up, /jsonb_build_object\('order_id', v_order\.id, 'purpose', 'whatsapp_payment_confirmed'\)/);
    assert.match(up, /revoke all on function public\.admin_issue_order_share_link\(uuid, text\) from public, anon;/);
  });
  it("la reversa es transaccional y limpia su versión", () => {
    assert.match(down, /^-- [\s\S]*\nbegin;\n[\s\S]*\ncommit;\n$/);
    assert.match(down, /delete from supabase_migrations\.schema_migrations where version = '20261210002300';/);
  });
});

describe("WhatsApp: el mensaje no pasa de un pedido a otro", () => {
  it("el cajón se reinicia al cambiar de pago (key por id)", () => {
    assert.match(read("src/components/admin/modules/payments.tsx"), /<PaymentDrawer key=\{selected\.id\} payment=\{selected\}/);
  });
});
