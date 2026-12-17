import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { crc32, safeText, toCsv, toXlsx } from "../src/lib/reports/export";
import { periodBounds, periodDates, presetPeriod, validatePeriod } from "../src/lib/reports/periods";
import { buildSalesReport, orderBucket, sortProducts, type ReportLine, type ReportOrder, type ReportPayment } from "../src/lib/reports/sales";

/**
 * Reportes de ventas y utilidad bruta: cálculos puros, exportación y
 * revisiones estáticas de permisos. Sin base de datos.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const period = { from: "2026-12-01", to: "2026-12-03" };
const order = (id: string, status: string, paymentStatus: string, placedAt = "2026-12-02T15:00:00Z", totalCents = 10_000): ReportOrder =>
  ({ id, orderNumber: id.toUpperCase(), status, paymentStatus, placedAt, totalCents });
const line = (id: string, orderId: string, productId: string, quantity: number, lineTotalCents: number, status = "pending"): ReportLine =>
  ({ id, orderId, productId, sku: `SKU-${productId}`, productNameEs: `Producto ${productId}`, productNameEn: `Product ${productId}`, categoryNameEs: "Bebidas", quantity, lineTotalCents, status });
const pay = (orderId: string, status: string, captured: number | null, refunded = 0): ReportPayment => ({ orderId, status, capturedAmountCents: captured, refundedAmountCents: refunded });

function sample(costs: Record<string, number | null> | null) {
  return buildSalesReport({
    period,
    orders: [
      order("p1", "payment_confirmed", "approved", "2026-12-01T17:00:00Z", 6_000),
      order("p2", "delivered", "partially_refunded", "2026-12-02T17:00:00Z", 4_000),
      order("w1", "pending_payment", "pending", "2026-12-02T18:00:00Z", 2_800),
      order("c1", "cancelled", "approved", "2026-12-03T18:00:00Z", 9_700),
    ],
    lines: [
      line("l1", "p1", "A", 2, 4_000),
      line("l2", "p1", "B", 1, 2_000),
      line("l3", "p2", "A", 1, 2_000, "purchased"),
      line("l4", "p2", "C", 1, 2_000, "unavailable"),
      line("l5", "w1", "A", 1, 2_800),
      line("l6", "c1", "A", 5, 9_700),
    ],
    payments: [pay("p1", "approved", 6_000), pay("p2", "partially_refunded", 4_000, 2_000), pay("w1", "pending", null), pay("c1", "approved", 9_700)],
    costs,
  });
}

describe("Periodos (hora de Cancún)", () => {
  it("atajos: hoy, ayer, últimos 7 días, este mes y mes anterior", () => {
    assert.deepEqual(presetPeriod("today", "2026-12-11"), { from: "2026-12-11", to: "2026-12-11" });
    assert.deepEqual(presetPeriod("yesterday", "2026-12-01"), { from: "2026-11-30", to: "2026-11-30" });
    assert.deepEqual(presetPeriod("last7", "2026-12-11"), { from: "2026-12-05", to: "2026-12-11" });
    assert.deepEqual(presetPeriod("thisMonth", "2026-12-11"), { from: "2026-12-01", to: "2026-12-11" });
    assert.deepEqual(presetPeriod("lastMonth", "2026-03-15"), { from: "2026-02-01", to: "2026-02-28" });
    assert.deepEqual(presetPeriod("lastMonth", "2027-01-05"), { from: "2026-12-01", to: "2026-12-31" });
  });
  it("rango personalizado validado: fechas reales, en orden y máximo un año", () => {
    assert.equal(validatePeriod({ from: "2026-12-01", to: "2026-12-31" }), null);
    assert.equal(validatePeriod({ from: "2026-02-30", to: "2026-03-01" }), "invalidDate");
    assert.equal(validatePeriod({ from: "2026-12-05", to: "2026-12-01" }), "inverted");
    assert.equal(validatePeriod({ from: "2025-01-01", to: "2026-12-31" }), "tooLong");
  });
  it("límites en UTC: medianoche de Cancún (UTC−5), fin exclusivo", () => {
    assert.deepEqual(periodBounds({ from: "2026-12-01", to: "2026-12-01" }), { fromIso: "2026-12-01T05:00:00.000Z", toIsoExclusive: "2026-12-02T05:00:00.000Z" });
    assert.deepEqual(periodDates(period), ["2026-12-01", "2026-12-02", "2026-12-03"]);
  });
});

describe("Estados y pagos", () => {
  it("cancelado nunca es venta, aunque tenga pago aprobado", () => {
    assert.equal(orderBucket({ status: "cancelled", paymentStatus: "approved" }), "cancelled");
    assert.equal(orderBucket({ status: "payment_confirmed", paymentStatus: "approved" }), "paid");
    assert.equal(orderBucket({ status: "delivered", paymentStatus: "partially_refunded" }), "paid");
    assert.equal(orderBucket({ status: "pending_payment", paymentStatus: "pending" }), "pending");
    assert.equal(orderBucket({ status: "pending_payment", paymentStatus: "rejected" }), "pending");
  });
  it("ventas cobradas: solo pedidos pagados, lo capturado menos reembolsos; pendientes aparte", () => {
    const { summary } = sample(null);
    assert.deepEqual(summary, {
      orders: 4, paidOrders: 2, pendingOrders: 1, cancelledOrders: 1, otherOrders: 0,
      collectedCents: 6_000 + 4_000 - 2_000, pendingAmountCents: 2_800, cancelledAmountCents: 9_700,
    });
  });
  it("gráfica diaria por fecha de Cancún", () => {
    const { daily } = sample(null);
    assert.deepEqual(daily, [
      { date: "2026-12-01", collectedCents: 6_000, paidOrders: 1, pendingOrders: 0 },
      { date: "2026-12-02", collectedCents: 2_000, paidOrders: 1, pendingOrders: 1 },
      { date: "2026-12-03", collectedCents: 0, paidOrders: 0, pendingOrders: 0 },
    ]);
  });
});

describe("Productos más vendidos", () => {
  it("solo líneas vendidas de pedidos pagados; ordena por cantidad o importe", () => {
    const { products } = sample(null);
    assert.deepEqual(products.map((row) => [row.key, row.quantity, row.salesCents]), [["A", 3, 6_000], ["B", 1, 2_000]]);
    const many = [
      { ...products[0], key: "x", quantity: 1, salesCents: 9_000 },
      { ...products[0], key: "y", quantity: 5, salesCents: 1_000 },
    ];
    assert.deepEqual(sortProducts(many, "quantity").map((row) => row.key), ["y", "x"]);
    assert.deepEqual(sortProducts(many, "sales").map((row) => row.key), ["x", "y"]);
  });
  it("sin permiso de costos: ni costo ni utilidad", () => {
    const report = sample(null);
    assert.equal(report.profitability, null);
    for (const row of report.products) assert.deepEqual([row.costCents, row.profitCents, row.pendingCostLines], [null, null, null]);
  });
});

describe("Utilidad bruta con costo histórico por línea", () => {
  it("completa: utilidad = venta − costo histórico; margen = utilidad ÷ venta × 100", () => {
    const p = sample({ l1: 1_500, l2: 1_200, l3: 1_600 }).profitability!;
    assert.deepEqual(p, {
      salesCents: 8_000, costedSalesCents: 8_000, costCents: 2 * 1_500 + 1_200 + 1_600, profitCents: 8_000 - 5_800,
      marginPct: 27.5, lines: 3, pendingLines: 0, pendingSalesCents: 0, complete: true,
    });
  });
  it("línea sin costo: costo pendiente, no se inventa; utilidad incompleta", () => {
    const report = sample({ l1: 1_500, l2: null });
    const p = report.profitability!;
    assert.equal(p.complete, false);
    assert.equal(p.pendingLines, 2); // l2 con costo nulo y l3 sin registro
    assert.equal(p.pendingSalesCents, 4_000);
    assert.equal(p.costCents, 3_000);
    assert.equal(p.profitCents, 4_000 - 3_000);
    assert.equal(p.marginPct, 25);
    const b = report.products.find((row) => row.key === "B")!;
    assert.deepEqual([b.costCents, b.profitCents, b.pendingCostLines], [null, null, 1]);
    const a = report.products.find((row) => row.key === "A")!;
    assert.deepEqual([a.costCents, a.costedSalesCents, a.profitCents, a.pendingCostLines], [3_000, 4_000, 1_000, 1]);
  });
  it("las líneas de pedidos cancelados o pendientes no entran en la utilidad", () => {
    const p = sample({ l5: 1, l6: 1 }).profitability!;
    assert.equal(p.costCents, 0);
    assert.equal(p.lines, 3);
  });
});

describe("Exportación CSV y Excel", () => {
  const sheets = [{ name: "Resumen", rows: [["Indicador", "Valor"], ["Ventas cobradas (MXN)", 80], ["=HYPERLINK(\"x\")", -5]] }];
  it("neutraliza fórmulas en textos", () => {
    assert.equal(safeText("=1+1"), "'=1+1");
    assert.equal(safeText("Agua"), "Agua");
    assert.match(toCsv(sheets), /^﻿Resumen\r\nIndicador,Valor\r\nVentas cobradas \(MXN\),80\r\n"'=HYPERLINK\(""x""\)",-5\r\n$/);
  });
  it("xlsx: ZIP válido con libro, hojas y números", () => {
    const bytes = toXlsx(sheets);
    assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
    const text = new TextDecoder().decode(bytes);
    for (const part of ["[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "<sheet name=\"Resumen\"", "<v>80</v>", "<v>-5</v>", "&apos;=HYPERLINK".replace("&apos;", "'")]) assert.ok(text.includes(part), part);
    assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  });
});

describe("Permisos y seguridad", () => {
  const remote = read("src/services/admin/remote/reports.ts");
  const view = read("src/components/admin/modules/reports.tsx");
  const nav = read("src/components/admin/shell/nav-config.ts");
  it("el módulo exige reports.read (Encargado y Operador no lo tienen)", () => {
    assert.match(remote, /remoteContext\("reports\.read"\)/);
    assert.match(nav, /key: "reports", href: "\/admin\/reports", icon: "reports", permission: "reports\.read"/);
  });
  it("costos solo con reports.profitability y costs.read; sin ellos no se consulta", () => {
    assert.match(remote, /withCosts = permissions\.includes\("reports\.profitability"\) && permissions\.includes\("costs\.read"\)/);
    assert.match(remote, /withCosts\s*\? readAll<CostDb>/);
  });
  it("costo exclusivamente histórico: nunca el precio de compra actual", () => {
    assert.doesNotMatch(remote, /product_cost_estimates/);
    assert.match(remote, /from\("order_item_cost_estimates"\)/);
  });
  it("solo lectura: sin escrituras ni llave secreta", () => {
    assert.doesNotMatch(remote, /\.(insert|update|upsert|delete|rpc)\(|SECRET|service_role/);
  });
  it("exportar exige reports.export y usa solo los datos permitidos", () => {
    assert.match(view, /can\("reports\.export"\) && report \? <ExportButtons report=\{report\} \/> : undefined/);
  });
  it("la tienda pública no importa reportes", () => {
    for (const file of ["src/app/[locale]/(store)/layout.tsx", "src/lib/checkout/actions.ts"]) assert.doesNotMatch(read(file), /reports/);
  });
});
