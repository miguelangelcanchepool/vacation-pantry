/**
 * Reporte de ventas y utilidad bruta. En Supabase se calcula en el servidor con
 * la sesión del usuario; en la demostración, con los pedidos de demostración.
 * La demostración no tiene costos históricos por línea: la utilidad aparece
 * como pendiente (no se inventan costos).
 */
import { cancunDate } from "@/lib/business-rules/time";
import type { Period } from "@/lib/reports/periods";
import { validatePeriod } from "@/lib/reports/periods";
import { buildSalesReport, type SalesReport } from "@/lib/reports/sales";
import { demoNow } from "./_demo/db";
import { allowed, db, snapshot } from "./core";
import { isSupabaseMode, ServiceQueryError, unwrap } from "./mode";
import { getSalesReportRemote } from "./remote/reports";

/** Fecha de hoy en Cancún (en la demostración, la del reloj de demostración). */
export function reportToday(): string {
  return cancunDate(isSupabaseMode() ? new Date() : demoNow());
}

export async function getSalesReport(period: Period): Promise<SalesReport> {
  if (isSupabaseMode()) return unwrap(await getSalesReportRemote(period));
  if (!allowed("reports.read")) throw new ServiceQueryError("forbidden");
  if (validatePeriod(period)) throw new ServiceQueryError("invalidValue");
  const database = db();
  const orderIds = new Set(
    database.orders.filter((order) => {
      const day = cancunDate(order.placedAt);
      return day >= period.from && day <= period.to;
    }).map((order) => order.id),
  );
  const withCosts = allowed("reports.profitability") && allowed("costs.read");
  return snapshot(
    buildSalesReport({
      period,
      orders: database.orders.filter((order) => orderIds.has(order.id)).map((order) => ({
        id: order.id, orderNumber: order.orderNumber, status: order.status, paymentStatus: order.paymentStatus, placedAt: order.placedAt, totalCents: order.totalCents,
      })),
      lines: database.orderItems.filter((line) => orderIds.has(line.orderId)).map((line) => ({
        id: line.id, orderId: line.orderId, productId: line.productId, sku: line.sku, productNameEs: line.productName.es, productNameEn: line.productName.en,
        categoryNameEs: line.categoryNameEs, quantity: line.quantity, lineTotalCents: line.lineTotalCents, status: line.status,
      })),
      payments: database.payments.filter((payment) => orderIds.has(payment.orderId)).map((payment) => ({
        orderId: payment.orderId, status: payment.status, capturedAmountCents: payment.capturedAmountCents, refundedAmountCents: payment.refundedAmountCents,
      })),
      // Sin costos históricos en la demostración: todas las líneas quedan con costo pendiente.
      costs: withCosts ? {} : null,
    }),
  );
}
