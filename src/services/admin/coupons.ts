/**
 * Servicio de cupones. Un solo cupón por pedido; los usos se cuentan con las
 * redenciones `reserved` + `confirmed` (V2 4.6).
 */
import { checkCouponDefinition, couponLifecycle, type CouponLifecycle, type CouponRules } from "@/lib/business-rules";
import { commitDemoChange, demoActor, demoNow, newDemoId } from "./_demo/db";
import { allowed, db, denied, failure, notFound, snapshot, success } from "./core";
import type { Coupon, ServiceResult } from "./types";
import { afterWrite, isSupabaseMode, unwrap } from "./mode";
import { createCouponRemote, listCouponsRemote, setCouponActiveRemote } from "./remote/people";

export type CouponRow = Coupon & {
  usedCount: number;
  lifecycle: CouponLifecycle;
  redemptions: Array<{ orderNumber: string; customerEmail: string; discountCents: number; status: "reserved" | "confirmed" | "released" }>;
};

export async function listCoupons(): Promise<CouponRow[]> {
  if (isSupabaseMode()) return unwrap(await listCouponsRemote());
  const database = db();
  const now = demoNow();
  return snapshot(
    database.coupons.map((coupon) => {
      const redemptions = database.couponRedemptions.filter((item) => item.couponId === coupon.id);
      const usedCount = redemptions.filter((item) => item.status !== "released").length;
      return {
        ...coupon,
        usedCount,
        lifecycle: couponLifecycle(coupon, now, usedCount),
        redemptions: redemptions.map((item) => ({
          orderNumber: database.orders.find((order) => order.id === item.orderId)?.orderNumber ?? "",
          customerEmail: item.customerEmail,
          discountCents: item.discountCents,
          status: item.status,
        })),
      };
    }),
  );
}

export async function setCouponActive(couponId: string, isActive: boolean): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await setCouponActiveRemote(couponId, isActive));
  if (!allowed("coupons.write")) return denied();
  const coupon = db().coupons.find((item) => item.id === couponId);
  if (!coupon) return notFound();
  commitDemoChange(`Cupón ${coupon.code}: ${isActive ? "activado" : "desactivado"}`, () => {
    coupon.isActive = isActive;
    return [{ action: "update", tableName: "coupons", recordId: coupon.id, recordLabel: coupon.code, oldData: { is_active: !isActive }, newData: { is_active: isActive } }];
  });
  return success(undefined);
}

export async function createCoupon(input: CouponRules & { description: string }): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await createCouponRemote(input));
  if (!allowed("coupons.write")) return denied();
  const database = db();
  const code = input.code.trim().toUpperCase();
  const rule = checkCouponDefinition({ ...input, code });
  if (!rule.ok) return failure(rule);
  if (database.coupons.some((item) => item.code === code)) return { ok: false, code: "couponCodeInvalid" };
  const actor = demoActor();
  commitDemoChange(`Cupón ${code}: creado`, (database, now) => {
    const coupon: Coupon = {
      id: newDemoId("cpn"),
      code,
      description: input.description.trim() || null,
      discountType: input.discountType,
      percentOff: input.discountType === "percentage" ? input.percentOff : null,
      amountOffCents: input.discountType === "fixed_amount" ? input.amountOffCents : null,
      maxDiscountCents: input.discountType === "percentage" ? input.maxDiscountCents : null,
      minItemsSubtotalCents: input.minItemsSubtotalCents,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      maxRedemptions: input.maxRedemptions,
      maxRedemptionsPerEmail: input.maxRedemptionsPerEmail,
      appliesTo: "order",
      isActive: input.isActive,
      createdBy: actor.userId,
      createdAt: now,
    };
    database.coupons.unshift(coupon);
    return [{ action: "insert", tableName: "coupons", recordId: coupon.id, recordLabel: code, oldData: null, newData: { code, discount_type: coupon.discountType } }];
  });
  return success(undefined);
}
