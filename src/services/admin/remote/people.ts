"use server";

/**
 * Cupones, clientes, villas, administradores y auditoría en modo Supabase.
 * Todo con la sesión del administrador (RLS). Invitar administradores
 * requiere la API de Auth con la llave secreta: queda pendiente.
 */
import { updateTag } from "next/cache";
import { slugify } from "@/lib/business-rules";
import { isCatalogImagePath } from "../catalog-shared";
import { checkCouponDefinition, checkUserAction, couponLifecycle, type CouponRules } from "@/lib/business-rules";
import type { AuditRow } from "../audit";
import type { CouponRow } from "../coupons";
import type { CustomerRow } from "../people";
import type { AdminUser, AuditAction, PartnerVilla, ServiceResult } from "../types";
import { dbFailure, ok, remoteContext, rpcFailure } from "./guard";
import { mapCoupon, mapCustomer, mapOrder, nameLookup, type Row } from "./order-mappers";

const UUID = /^[0-9a-f-]{36}$/i;

// ---------------------------------------------------------------------------
// Cupones
// ---------------------------------------------------------------------------

export async function listCouponsRemote(): Promise<ServiceResult<CouponRow[]>> {
  const context = await remoteContext("coupons.write");
  if (!context.ok) return context.failure;
  const { supabase } = context;
  const [coupons, redemptions] = await Promise.all([
    supabase.from("coupons").select("*").is("deleted_at", null).order("created_at", { ascending: false }),
    supabase.from("coupon_redemptions").select("coupon_id, customer_email, discount_cents, status, orders(order_number)"),
  ]);
  for (const result of [coupons, redemptions]) if (result.error) return dbFailure(result.error, "listCoupons");
  const now = new Date().toISOString();
  return ok(
    (coupons.data as Row[]).map((row) => {
      const coupon = mapCoupon(row);
      const own = (redemptions.data as Row[]).filter((item) => item.coupon_id === coupon.id);
      const usedCount = own.filter((item) => item.status !== "released").length;
      return {
        ...coupon,
        usedCount,
        lifecycle: couponLifecycle(coupon, now, usedCount),
        redemptions: own.map((item) => ({
          orderNumber: String((item.orders as Row | null)?.order_number ?? ""),
          customerEmail: String(item.customer_email),
          discountCents: Number(item.discount_cents),
          status: item.status as "reserved" | "confirmed" | "released",
        })),
      };
    }),
  );
}

export async function setCouponActiveRemote(couponId: string, isActive: boolean): Promise<ServiceResult> {
  const context = await remoteContext("coupons.write");
  if (!context.ok) return context.failure;
  if (!UUID.test(couponId)) return { ok: false, code: "invalidValue" };
  const { data, error } = await context.supabase.from("coupons").update({ is_active: isActive }).eq("id", couponId).select("id");
  if (error) return dbFailure(error, "setCouponActive");
  return data && data.length ? ok(undefined) : { ok: false, code: "notFound" };
}

export async function createCouponRemote(input: CouponRules & { description: string }): Promise<ServiceResult> {
  const context = await remoteContext("coupons.write");
  if (!context.ok) return context.failure;
  const code = input.code.trim().toUpperCase();
  const rule = checkCouponDefinition({ ...input, code });
  if (!rule.ok) return { ok: false, code: rule.code, params: rule.params };
  const { error } = await context.supabase.from("coupons").insert({
    code,
    description: input.description.trim() || null,
    discount_type: input.discountType,
    percent_off: input.discountType === "percentage" ? input.percentOff : null,
    amount_off_cents: input.discountType === "fixed_amount" ? input.amountOffCents : null,
    max_discount_cents: input.discountType === "percentage" ? input.maxDiscountCents : null,
    min_items_subtotal_cents: input.minItemsSubtotalCents,
    starts_at: input.startsAt,
    ends_at: input.endsAt,
    max_redemptions: input.maxRedemptions,
    max_redemptions_per_email: input.maxRedemptionsPerEmail,
    applies_to: "order",
    is_active: input.isActive,
    created_by: context.account.id,
  });
  if (error?.code === "23505") return { ok: false, code: "couponCodeInvalid" };
  return error ? dbFailure(error, "createCoupon") : ok(undefined);
}

// ---------------------------------------------------------------------------
// Clientes
// ---------------------------------------------------------------------------

export async function listCustomersRemote(): Promise<ServiceResult<CustomerRow[]>> {
  const context = await remoteContext("orders.read");
  if (!context.ok) return context.failure;
  const { supabase } = context;
  const [customers, orders, payments] = await Promise.all([
    supabase.from("customers").select("*").order("created_at", { ascending: false }).limit(1000),
    supabase.from("orders").select("*").order("placed_at", { ascending: false }).limit(2000),
    // Sin payments.read la lista llega vacía (el cobrado se muestra en 0).
    supabase.from("payments").select("order_id, captured_amount_cents, refunded_amount_cents"),
  ]);
  for (const result of [customers, orders, payments]) if (result.error) return dbFailure(result.error, "listCustomers");
  return ok(
    (customers.data as Row[]).map((row) => {
      const customer = mapCustomer(row);
      const own = (orders.data as Row[]).filter((order) => order.customer_id === customer.id).map(mapOrder);
      const paidCents = (payments.data as Row[])
        .filter((payment) => own.some((order) => order.id === payment.order_id))
        .reduce((sum, payment) => sum + Number(payment.captured_amount_cents ?? 0) - Number(payment.refunded_amount_cents ?? 0), 0);
      return { ...customer, orders: own, orderCount: own.length, paidCents, lastOrderAt: own[0]?.placedAt ?? null };
    }),
  );
}

// ---------------------------------------------------------------------------
// Villas (informativas)
// ---------------------------------------------------------------------------

export async function listVillasRemote(): Promise<ServiceResult<PartnerVilla[]>> {
  const context = await remoteContext("catalog.read");
  if (!context.ok) return context.failure;
  const { data, error } = await context.supabase.from("partner_villas").select("*").is("deleted_at", null).order("sort_order");
  if (error) return dbFailure(error, "listVillas");
  return ok(
    (data as Row[]).map((row) => ({
      id: String(row.id),
      slug: String(row.slug),
      name: String(row.name),
      location: { es: String(row.location_es), en: String(row.location_en) },
      description: row.description_es ? { es: String(row.description_es), en: String(row.description_en ?? row.description_es) } : null,
      websiteUrl: (row.website_url as string | null) ?? null,
      imagePath: (row.image_path as string | null) ?? null,
      imageAlt: { es: String(row.image_alt_es), en: String(row.image_alt_en) },
      isPublished: Boolean(row.is_published),
      sortOrder: Number(row.sort_order),
      updatedAt: String(row.updated_at),
    })),
  );
}

export type VillaInput = {
  name: string;
  location: { es: string; en: string };
  description: { es: string; en: string };
  websiteUrl: string;
  imagePath: string;
  imageAlt: { es: string; en: string };
};

/** Vence de inmediato las villas en caché de la tienda (solo desde Server Actions). */
const villasChanged = () => updateTag("villas");

/**
 * Alta o edición de una villa informativa (V2 4.3). El id de una villa nueva
 * lo genera el navegador para poder subir antes la foto a villas/{id}/….
 * Sin relación con pedidos (V2 6.7).
 */
export async function saveVillaRemote(villaId: string, isNew: boolean, input: VillaInput): Promise<ServiceResult> {
  const context = await remoteContext("villas.write");
  if (!context.ok) return context.failure;
  if (!UUID.test(villaId)) return { ok: false, code: "invalidValue" };
  const name = input.name.trim();
  const website = input.websiteUrl.trim();
  const required = [name, input.location.es, input.location.en, input.imageAlt.es, input.imageAlt.en].map((value) => value.trim());
  if (required.some((value) => !value) || name.length > 120) return { ok: false, code: "invalidValue" };
  if (website && !/^https:\/\/\S{4,300}$/.test(website)) return { ok: false, code: "invalidValue" };
  if (!isCatalogImagePath(input.imagePath, "villas", villaId)) return { ok: false, code: "imageInvalid" };
  const slug = slugify(name).slice(0, 80);
  if (!slug) return { ok: false, code: "invalidValue" };

  const columns = {
    slug,
    name,
    location_es: input.location.es.trim().slice(0, 160),
    location_en: input.location.en.trim().slice(0, 160),
    description_es: input.description.es.trim().slice(0, 1000) || null,
    description_en: input.description.en.trim().slice(0, 1000) || null,
    website_url: website || null,
    image_path: input.imagePath,
    image_alt_es: input.imageAlt.es.trim().slice(0, 200),
    image_alt_en: input.imageAlt.en.trim().slice(0, 200),
  };
  const { supabase } = context;
  if (isNew) {
    const last = await supabase.from("partner_villas").select("sort_order").is("deleted_at", null).order("sort_order", { ascending: false }).limit(1);
    if (last.error) return dbFailure(last.error, "saveVilla/order");
    const sortOrder = last.data?.length ? Number(last.data[0].sort_order) + 1 : 0;
    const { error } = await supabase.from("partner_villas").insert({ id: villaId, ...columns, sort_order: sortOrder, is_published: false });
    if (error) return error.code === "23505" ? { ok: false, code: "duplicateSlug" } : dbFailure(error, "saveVilla/insert");
  } else {
    const previous = await supabase.from("partner_villas").select("image_path").eq("id", villaId).is("deleted_at", null).maybeSingle();
    if (previous.error) return dbFailure(previous.error, "saveVilla/read");
    if (!previous.data) return { ok: false, code: "notFound" };
    const { error } = await supabase.from("partner_villas").update(columns).eq("id", villaId);
    if (error) return error.code === "23505" ? { ok: false, code: "duplicateSlug" } : dbFailure(error, "saveVilla/update");
    const oldPath = previous.data.image_path as string | null;
    if (oldPath && oldPath !== input.imagePath && oldPath.startsWith("villas/")) {
      await supabase.storage.from("catalog").remove([oldPath]);
    }
  }
  villasChanged();
  return ok(undefined);
}

/** Retirar una villa (borrado lógico, V2 3.4). */
export async function removeVillaRemote(villaId: string): Promise<ServiceResult> {
  const context = await remoteContext("villas.write");
  if (!context.ok) return context.failure;
  if (!UUID.test(villaId)) return { ok: false, code: "invalidValue" };
  const { data, error } = await context.supabase
    .from("partner_villas")
    .update({ deleted_at: new Date().toISOString(), is_published: false })
    .eq("id", villaId)
    .is("deleted_at", null)
    .select("id");
  if (error) return dbFailure(error, "removeVilla");
  if (!data?.length) return { ok: false, code: "notFound" };
  villasChanged();
  return ok(undefined);
}

export async function setVillaPublishedRemote(villaId: string, isPublished: boolean): Promise<ServiceResult> {
  const context = await remoteContext("villas.write");
  if (!context.ok) return context.failure;
  if (!UUID.test(villaId)) return { ok: false, code: "invalidValue" };
  const { data, error } = await context.supabase.from("partner_villas").update({ is_published: isPublished }).eq("id", villaId).select("id");
  if (error) return dbFailure(error, "setVillaPublished");
  if (!data?.length) return { ok: false, code: "notFound" };
  villasChanged();
  return ok(undefined);
}

export async function moveVillaRemote(villaId: string, direction: -1 | 1): Promise<ServiceResult> {
  const context = await remoteContext("villas.write");
  if (!context.ok) return context.failure;
  const { supabase } = context;
  const { data, error } = await supabase.from("partner_villas").select("id, sort_order").is("deleted_at", null).order("sort_order");
  if (error) return dbFailure(error, "moveVilla/read");
  const list = data as Array<{ id: string; sort_order: number }>;
  const index = list.findIndex((villa) => villa.id === villaId);
  const target = list[index + direction];
  if (index < 0 || !target) return { ok: false, code: "invalidValue" };
  // Orden por posición para que dos villas con el mismo valor también se muevan.
  const first = await supabase.from("partner_villas").update({ sort_order: index + direction }).eq("id", villaId);
  if (first.error) return dbFailure(first.error, "moveVilla/update");
  const second = await supabase.from("partner_villas").update({ sort_order: index }).eq("id", target.id);
  if (second.error) return dbFailure(second.error, "moveVilla/update");
  villasChanged();
  return ok(undefined);
}

// ---------------------------------------------------------------------------
// Administradores
// ---------------------------------------------------------------------------

export async function listUsersRemote(): Promise<ServiceResult<AdminUser[]>> {
  const context = await remoteContext("users.manage");
  if (!context.ok) return context.failure;
  const { data, error } = await context.supabase
    .from("admin_users")
    .select("id, full_name, email, is_active, last_seen_at, created_at, user_roles(role_code)")
    .order("full_name");
  if (error) return dbFailure(error, "listUsers");
  const users = (data as Row[]).map((row) => ({
    id: String(row.id),
    fullName: String(row.full_name),
    email: String(row.email),
    role: ((row.user_roles as Row[] | null)?.some((role) => role.role_code === "owner") ? "owner" : "admin") as AdminUser["role"],
    isActive: Boolean(row.is_active),
    lastSeenAt: (row.last_seen_at as string | null) ?? null,
    createdAt: String(row.created_at),
  }));
  return ok(users.sort((a, b) => (a.role === b.role ? a.fullName.localeCompare(b.fullName) : a.role === "owner" ? -1 : 1)));
}

/** Activa o desactiva un admin. Los owners están protegidos por la base (0600). */
export async function setUserActiveRemote(userId: string, isActive: boolean): Promise<ServiceResult> {
  const context = await remoteContext("users.manage");
  if (!context.ok) return context.failure;
  if (!UUID.test(userId)) return { ok: false, code: "invalidValue" };
  const { supabase, account } = context;
  const target = await supabase.from("admin_users").select("id, user_roles(role_code)").eq("id", userId).maybeSingle();
  if (target.error) return dbFailure(target.error, "setUserActive/read");
  if (!target.data) return { ok: false, code: "notFound" };
  const role = ((target.data.user_roles as Row[] | null) ?? []).some((item) => item.role_code === "owner") ? "owner" : "admin";
  const rule = checkUserAction({
    actorRole: account.role,
    actorId: account.id,
    action: isActive ? "activate" : "deactivate",
    target: { id: userId, role },
  });
  if (!rule.ok) return { ok: false, code: rule.code };
  const { error } = await supabase.from("admin_users").update({ is_active: isActive }).eq("id", userId);
  return error ? rpcFailure(error, "setUserActive") : ok(undefined);
}

// ---------------------------------------------------------------------------
// Auditoría
// ---------------------------------------------------------------------------

export async function listAuditRemote(): Promise<ServiceResult<AuditRow[]>> {
  const context = await remoteContext("audit.read");
  if (!context.ok) return context.failure;
  const { supabase } = context;
  const [entries, names] = await Promise.all([supabase.rpc("admin_list_audit", { p_limit: 300 }), nameLookup(supabase)]);
  if (entries.error) return rpcFailure(entries.error, "admin_list_audit");
  return ok(
    ((entries.data ?? []) as Row[]).map((row) => {
      const data = (row.new_data ?? row.old_data ?? {}) as Row;
      const label = data.order_number ?? data.code ?? data.name_es ?? data.name ?? data.full_name ?? data.slug ?? row.record_id;
      return {
        id: String(row.id),
        occurredAt: String(row.occurred_at),
        actorUserId: (row.actor_user_id as string | null) ?? null,
        actorSource: row.actor_source as AuditRow["actorSource"],
        action: row.action as AuditAction,
        tableName: String(row.table_name).replace(/^public\./, ""),
        recordId: String(row.record_id),
        recordLabel: String(label),
        oldData: (row.old_data as Record<string, unknown> | null) ?? null,
        newData: (row.new_data as Record<string, unknown> | null) ?? null,
        temporary: false,
        actorName: row.actor_user_id ? names(String(row.actor_user_id)) : null,
      };
    }),
  );
}
