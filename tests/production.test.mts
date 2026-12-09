import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import { catalogCsvTemplate, isDemoTaxProfileCode, parseCsv, parsePriceToCents, readCatalogRows } from "../src/lib/catalog/csv";
import { isProductionDeployment } from "../src/lib/env/deployment";
import { checkCronAuthorization } from "../src/lib/jobs/cron-auth";
import { mapMercadoPagoRefundStatus, MercadoPagoProvider } from "../src/lib/payments/mercadopago";
import { outcomeError } from "../src/lib/payments/process";

const HEADER =
  "sku,slug,category_slug,tax_profile_code,name_es,name_en,unit_label_es,unit_label_en,price_mxn,compare_at_price_mxn,brand,description_es,description_en,max_per_order,availability,is_active";

describe("Catálogo: lectura del CSV", () => {
  it("respeta comillas, comas internas, CRLF y punto y coma", () => {
    assert.deepEqual(parseCsv('a,b\r\n"x, y","di ""hola"""\r\n'), [["a", "b"], ["x, y", 'di "hola"']]);
    assert.deepEqual(parseCsv("a;b\n1;2"), [["a", "b"], ["1", "2"]]);
    assert.deepEqual(parseCsv("﻿a,b\n\n1,2\n"), [["a", "b"], ["1", "2"]]);
  });

  it("convierte importes a centavos sin errores de redondeo", () => {
    assert.equal(parsePriceToCents("23.50"), 2350);
    assert.equal(parsePriceToCents("$1,234.5"), 123450);
    assert.equal(parsePriceToCents("0.29"), 29);
    assert.equal(parsePriceToCents("12.345"), null);
    assert.equal(parsePriceToCents("abc"), null);
  });

  it("la plantilla es válida y cada fila es un producto independiente", () => {
    const { rows, errors } = readCatalogRows(parseCsv(catalogCsvTemplate()));
    assert.deepEqual(errors, []);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].priceCents, 1450);
    assert.equal(rows[0].slug, "agua-natural-600-ml");
    assert.equal(rows[0].isActive, true);
  });

  it("señala columnas faltantes, valores inválidos y repetidos con su línea", () => {
    assert.equal(readCatalogRows(parseCsv("sku,name_es\nA,B")).errors[0].code, "missingColumn");
    const csv = [
      HEADER,
      "AGU-1,,aguas,IVA16,Agua,Water,1 l,1 l,20,,,,,,,",
      "AGU-1,,aguas,IVA16,Agua 2,Water 2,2 l,2 l,30,,,,,,,",
      "AGU-2,,aguas,IVA16,Agua,Water,3 l,3 l,0,,,,,,,",
      "AGU-3,,aguas,IVA16,Agua,Water,4 l,4 l,10,9,,,,,,",
      "AGU-4,,aguas,,Agua,Water,5 l,5 l,10,,,,,,,",
      "AGU-5,,aguas,IVA16,Agua,Water,6 l,6 l,10,,,,,120,,",
    ].join("\n");
    const { rows, errors } = readCatalogRows(parseCsv(csv));
    assert.equal(rows.length, 1);
    assert.deepEqual(
      errors.map((error) => [error.line, error.code, error.column]),
      [
        [3, "duplicateInFile", "sku"],
        [4, "invalidValue", "price_mxn"],
        [5, "invalidValue", "compare_at_price_mxn"],
        [6, "required", "tax_profile_code"],
        [7, "invalidValue", "max_per_order"],
      ],
    );
  });

  it("reconoce los perfiles fiscales de demostración", () => {
    assert.equal(isDemoTaxProfileCode("DEMO_BEBIDAS_16"), true);
    assert.equal(isDemoTaxProfileCode("demo-x"), true);
    assert.equal(isDemoTaxProfileCode("IVA16"), false);
  });
});

describe("Tareas programadas: autorización", () => {
  const secret = "s".repeat(40);
  it("exige un secreto configurado de al menos 32 caracteres", () => {
    assert.equal(checkCronAuthorization(`Bearer ${secret}`, undefined), "unconfigured");
    assert.equal(checkCronAuthorization("Bearer corto", "corto"), "unconfigured");
  });
  it("acepta solo el encabezado exacto", () => {
    assert.equal(checkCronAuthorization(`Bearer ${secret}`, secret), "ok");
    assert.equal(checkCronAuthorization(`Bearer ${secret}x`, secret), "denied");
    assert.equal(checkCronAuthorization(secret, secret), "denied");
    assert.equal(checkCronAuthorization(null, secret), "denied");
  });
});

describe("Entorno de producción", () => {
  it("se detecta por VERCEL_ENV o APP_ENV", () => {
    const saved = { vercel: process.env.VERCEL_ENV, app: process.env.APP_ENV };
    process.env.VERCEL_ENV = "preview";
    process.env.APP_ENV = "";
    assert.equal(isProductionDeployment(), false);
    process.env.APP_ENV = "production";
    assert.equal(isProductionDeployment(), true);
    process.env.APP_ENV = "";
    process.env.VERCEL_ENV = "production";
    assert.equal(isProductionDeployment(), true);
    process.env.VERCEL_ENV = saved.vercel;
    process.env.APP_ENV = saved.app;
  });
});

describe("Mercado Pago: notificaciones y reembolsos", () => {
  const provider = new MercadoPagoProvider({ accessToken: "x", webhookSecret: "clave", environment: "sandbox" });

  it("usa el id de la notificación (estable en reintentos) como llave del evento", () => {
    const body = JSON.stringify({ id: 987654, type: "payment", data: { id: "123" } });
    const ts = "1700000000";
    const v1 = (requestId: string) =>
      createHmac("sha256", "clave").update(`id:123;request-id:${requestId};ts:${ts};`).digest("hex");
    const first = provider.parseWebhook({
      url: "https://x.test/api/webhooks/mercadopago?data.id=123&type=payment",
      headers: new Headers({ "x-request-id": "req-1", "x-signature": `ts=${ts},v1=${v1("req-1")}` }),
      body,
    });
    const retry = provider.parseWebhook({
      url: "https://x.test/api/webhooks/mercadopago?data.id=123&type=payment",
      headers: new Headers({ "x-request-id": "req-2", "x-signature": `ts=${ts},v1=${v1("req-2")}` }),
      body,
    });
    assert.equal(first.eventId, "987654");
    assert.equal(retry.eventId, first.eventId);
    assert.equal(first.signatureValid && retry.signatureValid, true);
  });

  it("traduce el estado de un reembolso", () => {
    assert.equal(mapMercadoPagoRefundStatus("approved"), "succeeded");
    assert.equal(mapMercadoPagoRefundStatus("rejected"), "failed");
    assert.equal(mapMercadoPagoRefundStatus("cancelled"), "failed");
    assert.equal(mapMercadoPagoRefundStatus("in_process"), "processing");
    assert.equal(mapMercadoPagoRefundStatus(undefined), "processing");
  });

  it("solo las fallas temporales quedan para reintento", () => {
    assert.equal(outcomeError({ kind: "ok", orderNumber: "VP-1" }), null);
    assert.equal(outcomeError({ kind: "alert", alert: "duplicate_payment", orderNumber: "VP-1" }), "alert:duplicate_payment");
    assert.equal(outcomeError({ kind: "ignored", reason: "order_not_found" }), "ignored:order_not_found");
    assert.equal(outcomeError({ kind: "retry", error: "mercadopago_http_500" }), "mercadopago_http_500");
  });
});

describe("Vencimientos compatibles con Vercel Hobby", () => {
  it("vercel.json programa tareas como máximo una vez al día", async () => {
    const { readFileSync } = await import("node:fs");
    const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")) as { crons?: { path: string; schedule: string }[] };
    const crons = config.crons ?? [];
    assert.ok(crons.some((cron) => cron.path === "/api/cron/expire"));
    for (const cron of crons) {
      const [minute, hour] = cron.schedule.split(" ");
      assert.match(minute, /^\d+$/, `${cron.path}: minuto fijo`);
      assert.match(hour, /^\d+$/, `${cron.path}: hora fija (Hobby: diario)`);
    }
  });

  it("el checkout vence los pedidos sin pago antes de crear el nuevo", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(new URL("../src/lib/checkout/actions.ts", import.meta.url), "utf8");
    const expire = source.indexOf("await expireOverdueOrders()");
    assert.ok(expire > 0 && expire < source.indexOf('rpc("store_create_order"'));
  });

  it("solo un pedido pendiente con plazo vencido se vence al abrirlo", async () => {
    const { isOverdueUnpaid } = await import("../src/lib/orders/expiry");
    const now = Date.parse("2026-12-10T12:00:00Z");
    assert.equal(isOverdueUnpaid({ status: "pending_payment", paymentDueAt: "2026-12-10T11:59:00Z" }, now), true);
    assert.equal(isOverdueUnpaid({ status: "pending_payment", paymentDueAt: "2026-12-10T12:01:00Z" }, now), false);
    assert.equal(isOverdueUnpaid({ status: "payment_confirmed", paymentDueAt: "2026-12-10T11:00:00Z" }, now), false);
    assert.equal(isOverdueUnpaid({ status: "pending_payment", paymentDueAt: null }, now), false);
  });
});
