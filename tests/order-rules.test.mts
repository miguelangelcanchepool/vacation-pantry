import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { couponDiscount, type CouponRules } from "../src/lib/business-rules/coupons";
import { checkSubstituteProposal, priceDifferenceCents,
  substituteLineTotal, resolveSubstitution } from "../src/lib/business-rules/substitutions";
import { lineIepsQuota, splitIncludedTaxes, splitLineTaxes } from "../src/lib/business-rules/taxes";
import { computeOrderTotals, distributeDiscount } from "../src/lib/business-rules/totals";

/**
 * Casos de V2 (precios ilustrativos) que también reproduce
 * private.create_order. Tasas de prueba: no son configuración fiscal.
 */
const coupon10: CouponRules = {
  code: "PRUEBA10",
  discountType: "percentage",
  percentOff: 10,
  amountOffCents: null,
  maxDiscountCents: null,
  minItemsSubtotalCents: 0,
  startsAt: null,
  endsAt: null,
  maxRedemptions: null,
  maxRedemptionsPerEmail: null,
  isActive: true,
};

describe("Ejemplo de cálculo V2 7.2", () => {
  const lines = [
    { id: "mango", unitPriceCents: 6500, quantity: 2 },
    { id: "protector", unitPriceCents: 28900, quantity: 1 },
  ];

  it("IVA desglosado desde precio con IVA incluido (16 %)", () => {
    assert.equal(splitIncludedTaxes(28900, 0.16).ivaCents, 3986);
    assert.equal(splitIncludedTaxes(13000, 0).ivaCents, 0);
  });

  it("cupón de 10 % repartido entre líneas y total cuadrado", () => {
    const { itemsDiscountCents } = couponDiscount(coupon10, 41900, 9900);
    assert.equal(itemsDiscountCents, 4190);
    const shares = distributeDiscount(lines, itemsDiscountCents);
    assert.deepEqual(shares, { mango: 1300, protector: 2890 });
    assert.equal(splitIncludedTaxes(28900 - shares.protector, 0.16).ivaCents, 3588);
    const totals = computeOrderTotals({ lines, discountCents: itemsDiscountCents, deliveryFeeCents: 9900 });
    assert.equal(totals.totalCents, 41900 - 4190 + 9900);
  });

  it("el sobrante del reparto va a la línea de mayor importe", () => {
    const shares = distributeDiscount(
      [
        { id: "a", unitPriceCents: 100, quantity: 1 },
        { id: "b", unitPriceCents: 100, quantity: 1 },
        { id: "c", unitPriceCents: 101, quantity: 1 },
      ],
      100,
    );
    assert.equal(shares.a + shares.b + shares.c, 100);
    assert.equal(shares.c, 34);
  });

  it("envío gratis no descuenta artículos; tope de porcentaje", () => {
    assert.deepEqual(couponDiscount({ ...coupon10, discountType: "free_delivery", percentOff: null }, 41900, 9900), {
      itemsDiscountCents: 0,
      deliveryDiscountCents: 9900,
    });
    assert.equal(couponDiscount({ ...coupon10, maxDiscountCents: 1000 }, 41900, 9900).itemsDiscountCents, 1000);
  });

  it("IEPS porcentual dentro de la base del IVA", () => {
    // precio = base × 1.08 × 1.16 → base 10 000 → precio 12 528
    const { ivaCents, iepsCents } = splitIncludedTaxes(12528, 0.16, 0.08);
    assert.equal(ivaCents, 1728);
    assert.equal(iepsCents, 800);
  });
});

describe("Sustituciones (V2 9)", () => {
  it("sustituto más barato: reembolso de la diferencia", () => {
    const diff = priceDifferenceCents(8900, { unitPriceCents: 4000, quantity: 2 });
    assert.equal(diff, -900);
    assert.deepEqual(resolveSubstitution({ outcome: "approved", hasProposedProduct: true, originalLineTotalCents: 8900, priceDifferenceCents: diff }), {
      originalItemStatus: "substituted",
      createsReplacementLine: true,
      refundCents: 900,
    });
  });

  it("sustituto más caro no se permite; rechazo reembolsa la línea con su descuento", () => {
    assert.equal(checkSubstituteProposal({ originalSubtotalCents: 8900, proposed: { unitPriceCents: 9000, quantity: 1 } }).ok, false);
    assert.deepEqual(resolveSubstitution({ outcome: "rejected", hasProposedProduct: true, originalLineTotalCents: 8010, priceDifferenceCents: -900 }), {
      originalItemStatus: "removed",
      createsReplacementLine: false,
      refundCents: 8010,
    });
  });
});

describe("Impuestos con cuota específica (migración 2000)", () => {
  it("sin cuota coincide con el desglose anterior", () => {
    assert.deepEqual(splitLineTaxes(12528, 0.16, 0.08), { ivaCents: 1728, iepsCents: 800, baseCents: 10000 });
    assert.deepEqual(splitLineTaxes(13000, 0), { ivaCents: 0, iepsCents: 0, baseCents: 13000 });
  });

  it("la cuota forma parte de la base del IVA y no se cobra dos veces", () => {
    // base 2 000 + cuota 300 = 2 300 sin IVA → × 1.16 = 2 668
    const taxes = splitLineTaxes(2668, 0.16, 0, 300);
    assert.deepEqual(taxes, { ivaCents: 368, iepsCents: 300, baseCents: 2000 });
    assert.equal(taxes.baseCents + taxes.iepsCents + taxes.ivaCents, 2668);
  });

  it("cuota por litro: litros por unidad × cantidad", () => {
    assert.equal(lineIepsQuota(150, "liter", 0.6, 2), 180);
    assert.equal(lineIepsQuota(150, "unit", null, 2), 300);
    assert.equal(lineIepsQuota(150, null, null, 2), 0);
  });

  it("una cuota mayor que el precio se rechaza", () => {
    assert.throws(() => splitLineTaxes(100, 0.16, 0, 500), /tax_quota_exceeds_price/);
  });

  it("descuento: los impuestos se calculan sobre el importe ya descontado", () => {
    const full = splitLineTaxes(11600, 0.16);
    const discounted = splitLineTaxes(11600 - 1160, 0.16);
    assert.deepEqual(full, { ivaCents: 1600, iepsCents: 0, baseCents: 10000 });
    assert.deepEqual(discounted, { ivaCents: 1440, iepsCents: 0, baseCents: 9000 });
  });
});

describe("Sustitución con cupón (migración 2000)", () => {
  it("la línea sustituta conserva el descuento proporcional y el reembolso cuadra con lo pagado", () => {
    // Línea original 2900 con 10 % de cupón (290): pagado 2610. Sustituto de 2000.
    assert.equal(substituteLineTotal(2000, 2900, 290), 1800);
    assert.equal(priceDifferenceCents(2900, { unitPriceCents: 2000, quantity: 1 }, 290), -810);
    assert.equal(priceDifferenceCents(2900, null, 290), -2610);
    // Sin descuento se comporta como antes.
    assert.equal(priceDifferenceCents(8900, { unitPriceCents: 4000, quantity: 2 }), -900);
  });
});

describe("Versiones de tasa (migración 2000)", () => {
  it("valida fecha, tasas y cuota con medida", async () => {
    const { checkTaxRate } = await import("../src/lib/business-rules/settings");
    const base = { validFrom: "2027-01-01", ivaTreatment: "taxed" as const, ivaRate: 0.16, iepsRate: 0, iepsQuotaCents: null, iepsQuotaMeasure: null };
    assert.equal(checkTaxRate(base).ok, true);
    assert.equal(checkTaxRate({ ...base, validFrom: "01/01/2027" }).ok, false);
    assert.equal(checkTaxRate({ ...base, ivaRate: 0 }).ok, false);
    assert.equal(checkTaxRate({ ...base, ivaTreatment: "zero_rated", ivaRate: 0 }).ok, true);
    assert.equal(checkTaxRate({ ...base, iepsQuotaCents: 164.17, iepsQuotaMeasure: null }).ok, false);
    assert.equal(checkTaxRate({ ...base, iepsQuotaCents: 164.17, iepsQuotaMeasure: "liter" }).ok, true);
  });
});
