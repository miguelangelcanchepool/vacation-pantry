/**
 * Servicio de entregas: agenda, responsable y reprogramación.
 */
import { checkDeliverySchedule, deliveryWindow } from "@/lib/business-rules";
import { commitDemoChange, demoNow } from "./_demo/db";
import { allowed, db, denied, failure, notFound, snapshot, success, zoneForProperty } from "./core";
import { assigneeName } from "./orders";
import type { AdminUser, Delivery, DeliveryAssignee, DeliverySlot, Order, ServiceResult, Zone } from "./types";
import { afterWrite, isSupabaseMode, unwrap } from "./mode";
import { assignDeliveryRemote, listAssignableUsersRemote, listDeliveriesRemote, listDeliverySlotsRemote } from "./remote/operations";

export type DeliveryRow = {
  order: Order;
  delivery: Delivery;
  zone: Zone | null;
  assigneeName: string | null;
};

/** Entregas de pedidos pagados y no cancelados, por fecha y horario. */
export async function listDeliveries(): Promise<{ rows: DeliveryRow[]; now: string }> {
  if (isSupabaseMode()) return unwrap(await listDeliveriesRemote());
  const database = db();
  const rows = database.deliveries
    .map((delivery) => ({ delivery, order: database.orders.find((order) => order.id === delivery.orderId)! }))
    .filter(({ order }) => order.status !== "cancelled" && order.status !== "pending_payment")
    .sort((a, b) => a.order.deliveryWindowStart.localeCompare(b.order.deliveryWindowStart))
    .map(({ delivery, order }) => ({
      order,
      delivery,
      zone: zoneForProperty(database, order.propertyName),
      assigneeName: assigneeName(database, delivery),
    }));
  return snapshot({ rows, now: demoNow() });
}

export async function listDeliverySlots(): Promise<DeliverySlot[]> {
  if (isSupabaseMode()) return unwrap(await listDeliverySlotsRemote());
  return snapshot(db().deliverySlots);
}

/** Administradores activos que pueden recibir una entrega. */
export async function listAssignableUsers(): Promise<AdminUser[]> {
  if (isSupabaseMode()) return unwrap(await listAssignableUsersRemote());
  return snapshot(db().users.filter((user) => user.isActive));
}

/** DEMO: el repartidor externo (nombre libre) no es una decisión de base de datos. */
export async function assignDelivery(orderId: string, assignee: DeliveryAssignee | null): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await assignDeliveryRemote(orderId, assignee));
  if (!allowed("orders.deliver")) return denied();
  const database = db();
  const delivery = database.deliveries.find((item) => item.orderId === orderId);
  const order = database.orders.find((item) => item.id === orderId);
  if (!delivery || !order) return notFound();
  if (order.status === "delivered" || order.status === "cancelled") return { ok: false, code: "deliveryNotAssignable" };
  if (assignee?.kind === "external" && !assignee.name.trim()) return { ok: false, code: "invalidValue" };
  if (assignee?.kind === "admin" && !database.users.some((user) => user.id === assignee.userId && user.isActive)) return { ok: false, code: "invalidValue" };

  commitDemoChange(`Entrega ${order.orderNumber}: responsable`, () => {
    const old = assigneeName(database, delivery);
    delivery.assignee = assignee?.kind === "external" ? { kind: "external", name: assignee.name.trim() } : assignee;
    return [{ action: "update", tableName: "deliveries", recordId: order.id, recordLabel: order.orderNumber, oldData: { assigned_to: old }, newData: { assigned_to: assigneeName(database, delivery) } }];
  });
  return success(undefined);
}

/**
 * Reprograma la entrega. Mismas reglas que al crear el pedido: dentro de la
 * estancia y con 24 h de anticipación al inicio del horario, salvo
 * `orders.override_lead_time` con motivo.
 */
export async function rescheduleDelivery(input: {
  orderId: string;
  date: string;
  slotId: string;
  overrideReason?: string;
}): Promise<ServiceResult> {
  // V2 no define reprogramación de entregas: sin función en la base.
  if (isSupabaseMode()) return { ok: false, code: "unavailable" };
  if (!allowed("orders.operate")) return denied();
  const database = db();
  const order = database.orders.find((item) => item.id === input.orderId);
  const slot = database.deliverySlots.find((item) => item.id === input.slotId && item.isActive);
  if (!order || !slot) return notFound();
  if (order.status === "delivered" || order.status === "cancelled" || order.status === "out_for_delivery") return { ok: false, code: "deliveryNotAssignable" };
  const wantsOverride = Boolean(input.overrideReason?.trim());
  if (wantsOverride && !allowed("orders.override_lead_time")) return denied();
  const rule = checkDeliverySchedule({
    deliveryDate: input.date,
    slot,
    arrivalDate: order.arrivalDate,
    departureDate: order.departureDate,
    now: demoNow(),
    minLeadHours: database.settings.minLeadHours,
    override: wantsOverride ? { allowed: true, reason: input.overrideReason } : undefined,
  });
  if (!rule.ok) return failure(rule);

  commitDemoChange(`Entrega ${order.orderNumber}: reprogramada`, () => {
    const old = { delivery_date: order.deliveryDate, slot: order.deliverySlotLabel.es };
    const window = deliveryWindow(input.date, slot);
    order.deliveryDate = input.date;
    order.deliverySlotId = slot.id;
    order.deliverySlotLabel = slot.label;
    order.deliveryWindowStart = window.start;
    order.deliveryWindowEnd = window.end;
    return [{
      action: "update",
      tableName: "orders",
      recordId: order.id,
      recordLabel: order.orderNumber,
      oldData: old,
      newData: { delivery_date: input.date, slot: slot.label.es, ...(wantsOverride ? { lead_time_override: input.overrideReason?.trim() } : {}) },
    }];
  });
  return success(undefined);
}
