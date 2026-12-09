/**
 * Servicios de personas y lugares: clientes, directorio operativo (DEMO) y
 * villas aliadas (informativas, sin relación con pedidos).
 */
import { commitDemoChange } from "./_demo/db";
import { allowed, db, denied, notFound, snapshot, success } from "./core";
import type { Customer, DirectoryEntry, Order, PartnerVilla, ServiceResult } from "./types";
import { afterWrite, isSupabaseMode, unwrap } from "./mode";
import { listCustomersRemote, listVillasRemote, moveVillaRemote, removeVillaRemote, saveVillaRemote, setVillaPublishedRemote, type VillaInput } from "./remote/people";

export type { VillaInput } from "./remote/people";

export type CustomerRow = Customer & {
  orderCount: number;
  /** Cobrado neto: pagos aprobados menos reembolsos. */
  paidCents: number;
  lastOrderAt: string | null;
  orders: Order[];
};

export async function listCustomers(): Promise<CustomerRow[]> {
  if (isSupabaseMode()) return unwrap(await listCustomersRemote());
  const database = db();
  return snapshot(
    database.customers.map((customer) => {
      const orders = database.orders
        .filter((order) => order.customerId === customer.id)
        .sort((a, b) => b.placedAt.localeCompare(a.placedAt));
      const paidCents = database.payments
        .filter((payment) => orders.some((order) => order.id === payment.orderId))
        .reduce((sum, payment) => sum + (payment.capturedAmountCents ?? 0) - payment.refundedAmountCents, 0);
      return { ...customer, orders, orderCount: orders.length, paidCents, lastOrderAt: orders[0]?.placedAt ?? null };
    }),
  );
}

export type DirectoryRow = DirectoryEntry & { upcomingOrders: Array<Pick<Order, "orderNumber" | "deliveryDate" | "status">> };

/** DEMO: los pedidos se relacionan por nombre de propiedad, sin llave foránea. */
export async function listDirectory(): Promise<DirectoryRow[]> {
  const database = db();
  return snapshot(
    database.directory.map((entry) => ({
      ...entry,
      upcomingOrders: database.orders
        .filter((order) => order.propertyName === entry.name && order.status !== "delivered" && order.status !== "cancelled")
        .sort((a, b) => a.deliveryWindowStart.localeCompare(b.deliveryWindowStart))
        .map(({ orderNumber, deliveryDate, status }) => ({ orderNumber, deliveryDate, status })),
    })),
  );
}

/**
 * PROVISIONAL: el permiso del directorio no está definido en V2. Para escribir
 * se usa `orders.operate` solo en esta demostración.
 */
export async function setDirectoryActive(entryId: string, isActive: boolean): Promise<ServiceResult> {
  if (!allowed("orders.operate")) return denied();
  const entry = db().directory.find((item) => item.id === entryId);
  if (!entry) return notFound();
  commitDemoChange(`Directorio ${entry.name}: ${isActive ? "activado" : "desactivado"}`, (_, now) => {
    entry.isActive = isActive;
    entry.updatedAt = now;
    return [{ action: "update", tableName: "directory (demo)", recordId: entry.id, recordLabel: entry.name, oldData: { is_active: !isActive }, newData: { is_active: isActive } }];
  });
  return success(undefined);
}

export async function listVillas(): Promise<PartnerVilla[]> {
  if (isSupabaseMode()) return unwrap(await listVillasRemote());
  return snapshot([...db().villas].sort((a, b) => a.sortOrder - b.sortOrder));
}

export async function setVillaPublished(villaId: string, isPublished: boolean): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await setVillaPublishedRemote(villaId, isPublished));
  if (!allowed("villas.write")) return denied();
  const villa = db().villas.find((item) => item.id === villaId);
  if (!villa) return notFound();
  commitDemoChange(`Villa ${villa.name}: ${isPublished ? "publicada" : "oculta"}`, (_, now) => {
    villa.isPublished = isPublished;
    villa.updatedAt = now;
    return [{ action: "update", tableName: "partner_villas", recordId: villa.id, recordLabel: villa.name, oldData: { is_published: !isPublished }, newData: { is_published: isPublished } }];
  });
  return success(undefined);
}

/** Cambia el orden de aparición en la página de inicio. */
export async function moveVilla(villaId: string, direction: -1 | 1): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await moveVillaRemote(villaId, direction));
  if (!allowed("villas.write")) return denied();
  const villas = [...db().villas].sort((a, b) => a.sortOrder - b.sortOrder);
  const index = villas.findIndex((item) => item.id === villaId);
  const target = villas[index + direction];
  if (index < 0 || !target) return { ok: false, code: "invalidValue" };
  const villa = villas[index];
  commitDemoChange(`Villa ${villa.name}: orden`, () => {
    const old = villa.sortOrder;
    villa.sortOrder = target.sortOrder;
    target.sortOrder = old;
    return [{ action: "update", tableName: "partner_villas", recordId: villa.id, recordLabel: villa.name, oldData: { sort_order: old }, newData: { sort_order: villa.sortOrder } }];
  });
  return success(undefined);
}

/** Alta o edición de una villa (solo modo Supabase: la demostración usa ejemplos fijos). */
export async function saveVilla(villaId: string, isNew: boolean, input: VillaInput): Promise<ServiceResult> {
  if (!isSupabaseMode()) return { ok: false, code: "unavailable" };
  return afterWrite(await saveVillaRemote(villaId, isNew, input));
}

export async function removeVilla(villaId: string): Promise<ServiceResult> {
  if (!isSupabaseMode()) return { ok: false, code: "unavailable" };
  return afterWrite(await removeVillaRemote(villaId));
}
