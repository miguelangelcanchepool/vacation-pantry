import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import { mapMercadoPagoStatus, MercadoPagoProvider, verifyMercadoPagoSignature } from "../src/lib/payments/mercadopago";
import { amountToCents, centsToAmount } from "../src/lib/payments/provider";

const SECRET = "secreto-de-prueba";
const sign = (manifest: string) => createHmac("sha256", SECRET).update(manifest).digest("hex");

describe("Mercado Pago: firma x-signature (V2 13.3)", () => {
  it("acepta una firma válida y rechaza alteraciones", () => {
    const v1 = sign("id:123456;request-id:req-1;ts:1700000000;");
    const header = `ts=1700000000,v1=${v1}`;
    assert.equal(verifyMercadoPagoSignature({ secret: SECRET, signatureHeader: header, requestId: "req-1", dataId: "123456" }), true);
    assert.equal(verifyMercadoPagoSignature({ secret: SECRET, signatureHeader: header, requestId: "req-2", dataId: "123456" }), false);
    assert.equal(verifyMercadoPagoSignature({ secret: SECRET, signatureHeader: header, requestId: "req-1", dataId: "999" }), false);
    assert.equal(verifyMercadoPagoSignature({ secret: "otro", signatureHeader: header, requestId: "req-1", dataId: "123456" }), false);
    assert.equal(verifyMercadoPagoSignature({ secret: SECRET, signatureHeader: null, requestId: "req-1", dataId: "123456" }), false);
    assert.equal(verifyMercadoPagoSignature({ secret: SECRET, signatureHeader: "ts=1,v1=zz", requestId: "req-1", dataId: "123456" }), false);
  });

  it("parseWebhook toma data.id de la URL y usa x-request-id como id del evento", () => {
    const provider = new MercadoPagoProvider({ accessToken: "x", webhookSecret: SECRET, environment: "sandbox" });
    const v1 = sign("id:42;request-id:abc;ts:10;");
    const event = provider.parseWebhook({
      url: "https://example.test/api/webhooks/mercadopago?data.id=42&type=payment",
      headers: new Headers({ "x-signature": `ts=10,v1=${v1}`, "x-request-id": "abc" }),
      body: JSON.stringify({ type: "payment", data: { id: "42" } }),
    });
    assert.deepEqual(
      { eventId: event.eventId, topic: event.topic, resourceId: event.resourceId, signatureValid: event.signatureValid },
      { eventId: "abc", topic: "payment", resourceId: "42", signatureValid: true },
    );
  });
});

describe("Mercado Pago: correspondencia de estados (V2 8.2)", () => {
  it("mapea estados y alertas", () => {
    assert.deepEqual(mapMercadoPagoStatus("approved", 0), { status: "approved", alert: null });
    assert.deepEqual(mapMercadoPagoStatus("approved", 8900), { status: "partially_refunded", alert: null });
    assert.deepEqual(mapMercadoPagoStatus("authorized", 0), { status: "in_process", alert: null });
    assert.deepEqual(mapMercadoPagoStatus("in_process", 0), { status: "in_process", alert: null });
    assert.deepEqual(mapMercadoPagoStatus("rejected", 0), { status: "rejected", alert: null });
    assert.deepEqual(mapMercadoPagoStatus("cancelled", 0), { status: "cancelled", alert: null });
    assert.deepEqual(mapMercadoPagoStatus("refunded", 0), { status: "refunded", alert: null });
    assert.deepEqual(mapMercadoPagoStatus("charged_back", 0), { status: "approved", alert: "charged_back" });
    assert.deepEqual(mapMercadoPagoStatus("pending", 0), { status: "pending", alert: null });
  });

  it("convierte importes con exactamente 2 decimales", () => {
    assert.equal(centsToAmount(37710), 377.1);
    assert.equal(amountToCents(377.1), 37710);
    assert.equal(amountToCents("289.00"), 28900);
    assert.equal(amountToCents(0.1 + 0.2), 30);
  });
});
