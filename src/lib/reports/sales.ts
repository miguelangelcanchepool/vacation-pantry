/**
 * Reporte de ventas y utilidad bruta (funciones puras, sin base de datos).
 *
 * Reglas:
 * - El periodo se aplica a la fecha de creación del pedido (placed_at, Cancún).
 * - Pedido cancelado: nunca cuenta como venta cobrada, aunque tenga pagos.
 * - Pedido pagado: no cancelado y con pago aprobado (approved o partially_refunded).
 * - Pendiente de pago: no cancelado y en `pending_payment`. Su importe se muestra
 *   aparte y nunca se suma a lo cobrado.
 * - Ventas cobradas: lo capturado en los pagos de pedidos pagados, menos lo reembolsado.
 * - Utilidad bruta: solo con el costo histórico guardado en cada línea
 *   (order_item_cost_estimates). Nunca con el precio de compra actual. Una línea
 *   sin costo queda como «costo pendiente»: no se inventa un valor y la utilidad
 *   se marca como incompleta.
 */
import { cancunDate } from "@/lib/business-rules/time";
import { periodDates, type Period } from "./periods";

export type ReportOrder = {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  placedAt: string;
  totalCents: number;
};

export type ReportLine = {
  id: string;
  orderId: string;
  productId: string | null;
  sku: string | null;
  productNameEs: string;
  productNameEn: string;
  categoryNameEs: string;
  quantity: number;
  lineTotalCents: number;
  status: string;
};

export type ReportPayment = {
  orderId: string;
  status: string;
  capturedAmountCents: number | null;
  refundedAmountCents: number;
};

/** Costo unitario histórico por línea (order_item_id → centavos; null = sin costo). */
export type LineCosts = Record<string, number | null>;

export type OrderBucket = "paid" | "pending" | "cancelled" | "other";

const PAID_PAYMENT = new Set(["approved", "partially_refunded"]);
const COLLECTED_PAYMENT = new Set(["approved", "partially_refunded", "refunded"]);
/** Líneas que sí se vendieron (las no disponibles, sustituidas o retiradas no). */
const SOLD_LINE = new Set(["pending", "purchased"]);

export function orderBucket(order: Pick<ReportOrder, "status" | "paymentStatus">): OrderBucket {
  if (order.status === "cancelled") return "cancelled";
  if (PAID_PAYMENT.has(order.paymentStatus)) return "paid";
  if (order.status === "pending_payment") return "pending";
  return "other";
}

export type ProductSales = {
  key: string;
  productId: string | null;
  sku: string | null;
  nameEs: string;
  nameEn: string;
  categoryEs: string;
  quantity: number;
  salesCents: number;
  /** Solo con permiso de costos; `null` sin permiso. */
  costCents: number | null;
  /** Importe de las líneas que sí tienen costo histórico. */
  costedSalesCents: number | null;
  /** Utilidad de las líneas con costo; `null` sin permiso o si ninguna línea tiene costo. */
  profitCents: number | null;
  pendingCostLines: number | null;
};

export type Profitability = {
  /** Importe de venta de productos (pedidos pagados). */
  salesCents: number;
  /** Parte del importe con costo histórico registrado. */
  costedSalesCents: number;
  costCents: number;
  /** Utilidad calculada (solo líneas con costo). */
  profitCents: number;
  /** Margen sobre el importe con costo; `null` si no hay importe con costo. */
  marginPct: number | null;
  lines: number;
  pendingLines: number;
  pendingSalesCents: number;
  /** true si todas las líneas tienen costo histórico. */
  complete: boolean;
};

export type DailySales = { date: string; collectedCents: number; paidOrders: number; pendingOrders: number };

export type SalesReport = {
  period: Period;
  summary: {
    orders: number;
    paidOrders: number;
    pendingOrders: number;
    cancelledOrders: number;
    otherOrders: number;
    collectedCents: number;
    pendingAmountCents: number;
    cancelledAmountCents: number;
  };
  daily: DailySales[];
  products: ProductSales[];
  /** `null` si el usuario no tiene permiso de costos y utilidad. */
  profitability: Profitability | null;
};

export function marginPct(profitCents: number, salesCents: number): number | null {
  return salesCents > 0 ? Math.round((profitCents / salesCents) * 1000) / 10 : null;
}

export function buildSalesReport(input: {
  period: Period;
  orders: ReportOrder[];
  lines: ReportLine[];
  payments: ReportPayment[];
  /** `null` = sin permiso: no se calculan costos ni utilidad. */
  costs: LineCosts | null;
}): SalesReport {
  const { period, orders, lines, payments, costs } = input;
  const bucketOf = new Map(orders.map((order) => [order.id, orderBucket(order)]));
  const count = (bucket: OrderBucket) => orders.filter((order) => bucketOf.get(order.id) === bucket);

  const collectedByOrder = new Map<string, number>();
  for (const payment of payments) {
    if (bucketOf.get(payment.orderId) !== "paid" || !COLLECTED_PAYMENT.has(payment.status)) continue;
    const net = (payment.capturedAmountCents ?? 0) - payment.refundedAmountCents;
    collectedByOrder.set(payment.orderId, (collectedByOrder.get(payment.orderId) ?? 0) + net);
  }

  const daily = new Map(periodDates(period).map((date) => [date, { date, collectedCents: 0, paidOrders: 0, pendingOrders: 0 }]));
  for (const order of orders) {
    const day = daily.get(cancunDate(order.placedAt));
    if (!day) continue;
    const bucket = bucketOf.get(order.id);
    if (bucket === "paid") {
      day.paidOrders += 1;
      day.collectedCents += collectedByOrder.get(order.id) ?? 0;
    } else if (bucket === "pending") day.pendingOrders += 1;
  }

  const canCost = costs !== null;
  const products = new Map<string, ProductSales>();
  const profit: Profitability = { salesCents: 0, costedSalesCents: 0, costCents: 0, profitCents: 0, marginPct: null, lines: 0, pendingLines: 0, pendingSalesCents: 0, complete: true };
  for (const line of lines) {
    if (bucketOf.get(line.orderId) !== "paid" || !SOLD_LINE.has(line.status)) continue;
    const key = line.productId ?? (line.sku ? `sku:${line.sku}` : `name:${line.productNameEs}`);
    const row =
      products.get(key) ??
      ({ key, productId: line.productId, sku: line.sku, nameEs: line.productNameEs, nameEn: line.productNameEn, categoryEs: line.categoryNameEs, quantity: 0, salesCents: 0,
        costCents: canCost ? 0 : null, costedSalesCents: canCost ? 0 : null, profitCents: null, pendingCostLines: canCost ? 0 : null } satisfies ProductSales);
    row.quantity += line.quantity;
    row.salesCents += line.lineTotalCents;
    if (canCost) {
      profit.lines += 1;
      profit.salesCents += line.lineTotalCents;
      const unit = costs[line.id];
      if (unit === undefined || unit === null) {
        row.pendingCostLines! += 1;
        profit.pendingLines += 1;
        profit.pendingSalesCents += line.lineTotalCents;
      } else {
        const cost = unit * line.quantity;
        row.costCents! += cost;
        row.costedSalesCents! += line.lineTotalCents;
        profit.costCents += cost;
        profit.costedSalesCents += line.lineTotalCents;
      }
    }
    products.set(key, row);
  }

  for (const row of products.values()) {
    if (canCost && row.costedSalesCents! > 0) row.profitCents = row.costedSalesCents! - row.costCents!;
    if (canCost && row.costedSalesCents === 0 && row.costCents === 0 && row.pendingCostLines! > 0) row.costCents = null;
  }
  profit.profitCents = profit.costedSalesCents - profit.costCents;
  profit.marginPct = marginPct(profit.profitCents, profit.costedSalesCents);
  profit.complete = profit.pendingLines === 0;

  const sum = (rows: ReportOrder[]) => rows.reduce((total, order) => total + order.totalCents, 0);
  const paid = count("paid");
  const pending = count("pending");
  const cancelled = count("cancelled");

  return {
    period,
    summary: {
      orders: orders.length,
      paidOrders: paid.length,
      pendingOrders: pending.length,
      cancelledOrders: cancelled.length,
      otherOrders: count("other").length,
      collectedCents: [...collectedByOrder.values()].reduce((total, value) => total + value, 0),
      pendingAmountCents: sum(pending),
      cancelledAmountCents: sum(cancelled),
    },
    daily: [...daily.values()],
    products: [...products.values()].sort((a, b) => b.quantity - a.quantity || b.salesCents - a.salesCents),
    profitability: canCost ? profit : null,
  };
}

export type ProductSort = "quantity" | "sales";

export function sortProducts(rows: ProductSales[], by: ProductSort): ProductSales[] {
  return [...rows].sort((a, b) =>
    by === "sales" ? b.salesCents - a.salesCents || b.quantity - a.quantity : b.quantity - a.quantity || b.salesCents - a.salesCents,
  );
}
