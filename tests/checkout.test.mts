import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { databaseErrorCode, eligibleSlots, isoWeekday, validateCheckoutInput } from "../src/lib/checkout/validation";
import type { DeliverySlotOption } from "../src/lib/checkout/types";

const PRODUCT = "0b5d6b3c-8f1e-4d7a-9c2b-1a2b3c4d5e6f";
const SLOT = "6f1d2e3c-4b5a-4c7d-8e9f-0a1b2c3d4e5f";

const valid = () => ({
  idempotencyKey: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
  accessToken: "A".repeat(43),
  locale: "es",
  displayCurrency: "MXN",
  customer: { name: " Ana Pérez ", email: "ANA@Example.com", phone: "+52 998 123 4567" },
  stay: {
    propertyName: "Casa Coral",
    deliveryAddress: "Calle 1, Tulum",
    arrivalDate: "2026-12-20",
    arrivalTime: "15:30",
    departureDate: "2026-12-27",
    guests: 4,
    instructions: "",
  },
  deliveryDate: "2026-12-19",
  deliverySlotId: SLOT,
  couponCode: " bienvenido10 ",
  paymentMethod: "bank_transfer",
  proofChannel: "whatsapp",
  privacyAccepted: true,
  items: [{ productId: PRODUCT, quantity: 2 }],
});

describe("validateCheckoutInput", () => {
  it("normaliza una solicitud válida", () => {
    const result = validateCheckoutInput(valid());
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.value.customer.name, "Ana Pérez");
    assert.equal(result.value.customer.email, "ana@example.com");
    assert.equal(result.value.couponCode, "BIENVENIDO10");
    assert.equal(result.value.stay.instructions, null);
  });

  it("rechaza salida antes de llegada", () => {
    const input = valid();
    input.stay.departureDate = "2026-12-19";
    assert.deepEqual(validateCheckoutInput(input), { ok: false, field: "departure" });
  });

  it("exige canal de comprobante para transferencia", () => {
    const input = { ...valid(), proofChannel: null };
    assert.deepEqual(validateCheckoutInput(input), { ok: false, field: "proofChannel" });
  });

  it("no exige canal con Mercado Pago y lo descarta", () => {
    const result = validateCheckoutInput({ ...valid(), paymentMethod: "mercadopago", proofChannel: "whatsapp" });
    assert.equal(result.ok && result.value.proofChannel, null);
  });

  it("rechaza productos repetidos, cantidades fuera de rango y más de 60 líneas", () => {
    assert.equal(validateCheckoutInput({ ...valid(), items: [{ productId: PRODUCT, quantity: 1 }, { productId: PRODUCT, quantity: 1 }] }).ok, false);
    assert.equal(validateCheckoutInput({ ...valid(), items: [{ productId: PRODUCT, quantity: 100 }] }).ok, false);
    assert.equal(validateCheckoutInput({ ...valid(), items: [{ productId: PRODUCT, quantity: 0 }] }).ok, false);
    const many = Array.from({ length: 61 }, (_, i) => ({ productId: PRODUCT.slice(0, -2) + String(i).padStart(2, "0"), quantity: 1 }));
    assert.deepEqual(validateCheckoutInput({ ...valid(), items: many }), { ok: false, field: "items" });
  });

  it("exige aceptación de datos, token válido y fechas reales", () => {
    assert.deepEqual(validateCheckoutInput({ ...valid(), privacyAccepted: false }), { ok: false, field: "privacy" });
    assert.deepEqual(validateCheckoutInput({ ...valid(), accessToken: "corto" }), { ok: false, field: "form" });
    assert.deepEqual(validateCheckoutInput({ ...valid(), deliveryDate: "2026-02-30" }), { ok: false, field: "deliveryDate" });
  });

  it("rechaza cupones con formato inválido", () => {
    assert.deepEqual(validateCheckoutInput({ ...valid(), couponCode: "no válido!" }), { ok: false, field: "coupon" });
  });
});

describe("eligibleSlots (V2 6.2)", () => {
  const morning: DeliverySlotOption = { id: "m", label: { es: "Mañana", en: "Morning" }, startTime: "09:00", endTime: "12:00", weekdays: [1, 2, 3, 4, 5, 6, 7] };
  const weekdaysOnly: DeliverySlotOption = { ...morning, id: "w", weekdays: [1, 2, 3, 4, 5] };
  const base = {
    slots: [morning, weekdaysOnly],
    blackoutDates: [] as string[],
    arrivalDate: "2026-12-11",
    departureDate: "2026-12-20",
    minLeadHours: 24,
    // 10 dic. 15:00 en Cancún = 20:00 UTC (ejemplo de V2 6.2)
    now: "2026-12-10T20:00:00.000Z",
  };

  it("rechaza el horario del día siguiente con 18 h y acepta el de dos días después (42 h)", () => {
    assert.deepEqual(eligibleSlots({ ...base, deliveryDate: "2026-12-11" }), []);
    assert.deepEqual(
      eligibleSlots({ ...base, deliveryDate: "2026-12-12" }).map((slot) => slot.id),
      ["m"],
    );
  });

  it("respeta días de la semana, días bloqueados y la estancia", () => {
    assert.equal(isoWeekday("2026-12-14"), 1);
    assert.deepEqual(eligibleSlots({ ...base, deliveryDate: "2026-12-14" }).map((slot) => slot.id), ["m", "w"]);
    assert.deepEqual(eligibleSlots({ ...base, deliveryDate: "2026-12-14", blackoutDates: ["2026-12-14"] }), []);
    assert.deepEqual(eligibleSlots({ ...base, deliveryDate: "2026-12-21" }), []);
  });
});

describe("databaseErrorCode", () => {
  it("extrae el código del mensaje de la base", () => {
    assert.equal(databaseErrorCode("product_unavailable: 0b5d…"), "product_unavailable");
    assert.equal(databaseErrorCode(undefined), "unknown");
  });
});
