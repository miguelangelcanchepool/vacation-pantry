"use server";

/**
 * Reporte de ventas y utilidad bruta (modo Supabase). Solo lectura, con la
 * sesión del usuario: RLS vuelve a comprobar cada tabla.
 *
 * - reports.read: ventas, pedidos y productos vendidos.
 * - reports.profitability + costs.read: costo histórico y utilidad. Sin ambos,
 *   order_item_cost_estimates ni siquiera se consulta.
 * - El costo sale exclusivamente de order_item_cost_estimates (costo guardado
 *   al crear cada línea); nunca del precio de compra actual.
 */
import { validatePeriod, periodBounds, type Period } from "@/lib/reports/periods";
import { buildSalesReport, type LineCosts, type ReportLine, type ReportOrder, type ReportPayment, type SalesReport } from "@/lib/reports/sales";
import type { ServiceResult } from "../types";
import { dbFailure, ok, remoteContext, type RemoteClient } from "./guard";

const PAGE = 1000;

/** Lee todas las páginas de una consulta (PostgREST limita las filas por respuesta). */
async function readAll<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { code?: string } | null }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) return { rows: null, error };
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return { rows, error: null };
  }
}

type OrderDb = { id: string; order_number: string; status: string; payment_status: string; placed_at: string; total_cents: number };
type LineDb = {
  id: string; order_id: string; product_id: string | null; sku: string | null; product_name_es: string; product_name_en: string;
  category_name_es: string; quantity: number; line_total_cents: number; status: string;
};
type PaymentDb = { order_id: string; status: string; captured_amount_cents: number | null; refunded_amount_cents: number };
type CostDb = { order_item_id: string; estimated_unit_cost_cents: number | null };

async function readPeriod(supabase: RemoteClient, fromIso: string, toIso: string, withCosts: boolean) {
  const [orders, lines, payments, costs] = await Promise.all([
    readAll<OrderDb>((from, to) =>
      supabase.from("orders").select("id, order_number, status, payment_status, placed_at, total_cents")
        .gte("placed_at", fromIso).lt("placed_at", toIso).order("placed_at").order("id").range(from, to)),
    readAll<LineDb>((from, to) =>
      supabase.from("order_items")
        .select("id, order_id, product_id, sku, product_name_es, product_name_en, category_name_es, quantity, line_total_cents, status, orders!inner(placed_at)")
        .gte("orders.placed_at", fromIso).lt("orders.placed_at", toIso).order("id").range(from, to) as unknown as PromiseLike<{ data: LineDb[] | null; error: { code?: string } | null }>),
    readAll<PaymentDb>((from, to) =>
      supabase.from("payments").select("order_id, status, captured_amount_cents, refunded_amount_cents, orders!inner(placed_at)")
        .gte("orders.placed_at", fromIso).lt("orders.placed_at", toIso).order("id").range(from, to) as unknown as PromiseLike<{ data: PaymentDb[] | null; error: { code?: string } | null }>),
    withCosts
      ? readAll<CostDb>((from, to) =>
          supabase.from("order_item_cost_estimates").select("order_item_id, estimated_unit_cost_cents, order_items!inner(orders!inner(placed_at))")
            .gte("order_items.orders.placed_at", fromIso).lt("order_items.orders.placed_at", toIso).order("order_item_id").range(from, to) as unknown as PromiseLike<{ data: CostDb[] | null; error: { code?: string } | null }>)
      : Promise.resolve({ rows: null, error: null }),
  ]);
  return { orders, lines, payments, costs };
}

export async function getSalesReportRemote(period: Period): Promise<ServiceResult<SalesReport>> {
  const context = await remoteContext("reports.read");
  if (!context.ok) return context.failure;
  if (validatePeriod(period)) return { ok: false, code: "invalidValue" };
  const { permissions } = context.account;
  const withCosts = permissions.includes("reports.profitability") && permissions.includes("costs.read");
  const { fromIso, toIsoExclusive } = periodBounds(period);

  const { orders, lines, payments, costs } = await readPeriod(context.supabase, fromIso, toIsoExclusive, withCosts);
  if (orders.error) return dbFailure(orders.error, "Leer orders (reportes)");
  if (lines.error) return dbFailure(lines.error, "Leer order_items (reportes)");
  if (payments.error) return dbFailure(payments.error, "Leer payments (reportes)");
  if (costs.error) return dbFailure(costs.error, "Leer order_item_cost_estimates (reportes)");

  const lineCosts: LineCosts | null = withCosts
    ? Object.fromEntries((costs.rows ?? []).map((row) => [row.order_item_id, row.estimated_unit_cost_cents === null ? null : Number(row.estimated_unit_cost_cents)]))
    : null;

  return ok(
    buildSalesReport({
      period,
      orders: orders.rows!.map((row): ReportOrder => ({
        id: row.id, orderNumber: row.order_number, status: row.status, paymentStatus: row.payment_status, placedAt: row.placed_at, totalCents: Number(row.total_cents),
      })),
      lines: lines.rows!.map((row): ReportLine => ({
        id: row.id, orderId: row.order_id, productId: row.product_id, sku: row.sku, productNameEs: row.product_name_es, productNameEn: row.product_name_en,
        categoryNameEs: row.category_name_es, quantity: Number(row.quantity), lineTotalCents: Number(row.line_total_cents), status: row.status,
      })),
      payments: payments.rows!.map((row): ReportPayment => ({
        orderId: row.order_id, status: row.status, capturedAmountCents: row.captured_amount_cents === null ? null : Number(row.captured_amount_cents), refundedAmountCents: Number(row.refunded_amount_cents),
      })),
      costs: lineCosts,
    }),
  );
}
