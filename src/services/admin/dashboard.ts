/**
 * Resumen del dashboard, calculado a partir de los mismos pedidos, pagos y
 * sustituciones que ven los módulos (sin cifras sueltas).
 */
import type { OrderStatus } from "@/lib/admin/statuses";
import {
  addDays,
  approxUsdCents,
  cancunDate,
  currentRate,
  isSubstitutionExpired,
  shouldExpireUnpaidOrder,
} from "@/lib/business-rules";
import { demoNow } from "./_demo/db";
import { db, snapshot, zoneForProperty } from "./core";
import { isSupabaseMode, ServiceQueryError, unwrap } from "./mode";
import { assigneeName } from "./orders";
import { getLiveOverviewRemote } from "./remote/dashboard";
import type { Order, Zone } from "./types";

export type DashboardAlert =
  | { kind: "unpaidOverdue"; orderNumber: string }
  | { kind: "transferToVerify"; orderNumber: string }
  | { kind: "substitutionExpired"; orderNumber: string }
  | { kind: "substitutionPending"; orderNumber: string; expiresAt: string }
  | { kind: "unassignedDelivery"; orderNumber: string; deliveryDate: string };

export type DashboardData = {
  now: string;
  today: string;
  netCollected7dCents: number;
  netCollected7dUsdCents: number | null;
  refunded7dCents: number;
  paidOrders7d: number;
  averageTicketCents: number;
  deliveriesToday: number;
  deliveriesTomorrow: number;
  pendingPayment: number;
  inOperation: number;
  statusCounts: Record<OrderStatus, number>;
  alerts: DashboardAlert[];
  upcoming: Array<Pick<Order, "orderNumber" | "customerName" | "propertyName" | "deliveryDate" | "deliveryWindowStart" | "deliveryWindowEnd" | "status" | "totalCents"> & { zone: Zone | null; assigneeName: string | null }>;
  recentOrders: Array<Pick<Order, "orderNumber" | "customerName" | "placedAt" | "status" | "paymentStatus" | "totalCents">>;
  exchangeRate: number | null;
};

/**
 * Resumen con datos reales (modo Supabase). Solo incluye lo que existe en la
 * base de la Etapa A: configuración, perfiles fiscales y tipo de cambio.
 */
export type LiveOverview = {
  now: string;
  settings: {
    minLeadHours: number;
    deliveryFeeCents: number;
    pricesIncludeTax: boolean;
    unpaidOrderExpiryHours: number;
    substitutionResponseHours: number;
    updatedAt: string;
  };
  exchangeRate: { mxnPerUnit: number; effectiveFrom: string } | null;
  scheduledRates: number;
  totalRates: number;
  taxProfiles: { total: number; active: number };
  /** Configuración necesaria antes de vender (true = completa). */
  setup: {
    exchangeRate: boolean;
    taxProfiles: boolean;
    deliveryFeeTaxProfile: boolean;
    transferWhatsapp: boolean;
    transferInstructions: boolean;
  };
};

/** Solo en modo Supabase: en la demostración se usa `getDashboard()`. */
export async function getLiveOverview(): Promise<LiveOverview> {
  if (!isSupabaseMode()) throw new ServiceQueryError("unavailable");
  return unwrap(await getLiveOverviewRemote());
}

const OPERATING: OrderStatus[] =["payment_confirmed", "preparing", "awaiting_substitution_approval", "ready_for_delivery", "out_for_delivery"];

export async function getDashboard(): Promise<DashboardData> {
  const database = db();
  const now = demoNow();
  const today = cancunDate(now);
  const tomorrow = addDays(today, 1);
  const weekAgo = new Date(new Date(now).getTime() - 7 * 24 * 3600 * 1000).toISOString();
  const active = database.orders.filter((order) => order.status !== "cancelled");

  const approved7d = database.payments.filter((payment) => payment.approvedAt && payment.approvedAt >= weekAgo);
  const collected = approved7d.reduce((sum, payment) => sum + (payment.capturedAmountCents ?? 0), 0);
  const refunded7d = database.refunds.filter((refund) => refund.createdAt >= weekAgo).reduce((sum, refund) => sum + refund.amountCents, 0);
  const rate = currentRate(database.exchangeRates, now);

  const statusCounts = Object.fromEntries(
    (["pending_payment", "payment_confirmed", "preparing", "awaiting_substitution_approval", "ready_for_delivery", "out_for_delivery", "delivered", "cancelled"] as OrderStatus[]).map((status) => [
      status,
      database.orders.filter((order) => order.status === status).length,
    ]),
  ) as Record<OrderStatus, number>;

  const alerts: DashboardAlert[] = [];
  for (const order of database.orders) {
    const payments = database.payments.filter((payment) => payment.orderId === order.id);
    if (shouldExpireUnpaidOrder({ status: order.status, paymentDueAt: order.paymentDueAt, paymentStatuses: payments.map((payment) => payment.status), now })) {
      alerts.push({ kind: "unpaidOverdue", orderNumber: order.orderNumber });
    } else if (order.status === "pending_payment" && payments.some((payment) => payment.providerCode === "bank_transfer" && payment.status === "pending")) {
      alerts.push({ kind: "transferToVerify", orderNumber: order.orderNumber });
    }
  }
  for (const request of database.substitutions.filter((item) => item.status === "pending")) {
    const orderNumber = database.orders.find((order) => order.id === request.orderId)!.orderNumber;
    alerts.push(
      isSubstitutionExpired(request.expiresAt, now)
        ? { kind: "substitutionExpired", orderNumber }
        : { kind: "substitutionPending", orderNumber, expiresAt: request.expiresAt },
    );
  }
  for (const order of active.filter((item) => OPERATING.includes(item.status) && item.deliveryDate <= tomorrow)) {
    const delivery = database.deliveries.find((item) => item.orderId === order.id);
    if (delivery && !delivery.assignee) alerts.push({ kind: "unassignedDelivery", orderNumber: order.orderNumber, deliveryDate: order.deliveryDate });
  }

  const upcoming = active
    .filter((order) => OPERATING.includes(order.status) && order.deliveryDate >= today && order.deliveryDate <= tomorrow)
    .sort((a, b) => a.deliveryWindowStart.localeCompare(b.deliveryWindowStart))
    .map((order) => ({
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      propertyName: order.propertyName,
      deliveryDate: order.deliveryDate,
      deliveryWindowStart: order.deliveryWindowStart,
      deliveryWindowEnd: order.deliveryWindowEnd,
      status: order.status,
      totalCents: order.totalCents,
      zone: zoneForProperty(database, order.propertyName),
      assigneeName: assigneeName(database, database.deliveries.find((item) => item.orderId === order.id) ?? null),
    }));

  return snapshot({
    now,
    today,
    netCollected7dCents: collected - refunded7d,
    netCollected7dUsdCents: rate ? approxUsdCents(collected - refunded7d, rate.mxnPerUnit) : null,
    refunded7dCents: refunded7d,
    paidOrders7d: approved7d.length,
    averageTicketCents: approved7d.length ? Math.round(collected / approved7d.length) : 0,
    deliveriesToday: active.filter((order) => order.deliveryDate === today && order.status !== "pending_payment").length,
    deliveriesTomorrow: active.filter((order) => order.deliveryDate === tomorrow && order.status !== "pending_payment").length,
    pendingPayment: statusCounts.pending_payment,
    inOperation: OPERATING.reduce((sum, status) => sum + statusCounts[status], 0),
    statusCounts,
    alerts,
    upcoming,
    recentOrders: [...database.orders]
      .sort((a, b) => b.placedAt.localeCompare(a.placedAt))
      .slice(0, 5)
      .map(({ orderNumber, customerName, placedAt, status, paymentStatus, totalCents }) => ({ orderNumber, customerName, placedAt, status, paymentStatus, totalCents })),
    exchangeRate: rate?.mxnPerUnit ?? null,
  });
}
