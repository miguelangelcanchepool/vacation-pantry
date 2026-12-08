/**
 * Cupones (V2 4.6 y 6.5). Un solo cupón por pedido; el descuento se calcula
 * sobre los artículos, salvo `free_delivery`, que lleva la tarifa a 0.
 */
import { fail, ok, type RuleResult } from "./result";

export type DiscountType = "percentage" | "fixed_amount" | "free_delivery";

export type CouponRules = {
  code: string;
  discountType: DiscountType;
  percentOff: number | null;
  amountOffCents: number | null;
  maxDiscountCents: number | null;
  minItemsSubtotalCents: number;
  startsAt: string | null;
  endsAt: string | null;
  maxRedemptions: number | null;
  maxRedemptionsPerEmail: number | null;
  isActive: boolean;
};

export const COUPON_CODE_PATTERN = /^[A-Z0-9_-]{3,30}$/;

export type CouponLifecycle = "active" | "scheduled" | "expired" | "inactive" | "exhausted";

/** Estado visible del cupón. `usedCount` cuenta usos `reserved` + `confirmed`. */
export function couponLifecycle(coupon: CouponRules, now: string, usedCount: number): CouponLifecycle {
  if (!coupon.isActive) return "inactive";
  if (coupon.endsAt && coupon.endsAt <= now) return "expired";
  if (coupon.startsAt && coupon.startsAt > now) return "scheduled";
  if (coupon.maxRedemptions !== null && usedCount >= coupon.maxRedemptions) return "exhausted";
  return "active";
}

/** Validación del servidor (6.5.1): activo, vigencia, mínimo y límites de uso. */
export function validateCoupon(
  coupon: CouponRules,
  input: {
    itemsSubtotalCents: number;
    now: string;
    usedCount: number;
    usedByEmailCount: number;
    orderAlreadyHasCoupon: boolean;
  },
): RuleResult {
  if (input.orderAlreadyHasCoupon) return fail("couponAlreadyApplied");
  const lifecycle = couponLifecycle(coupon, input.now, input.usedCount);
  if (lifecycle === "inactive") return fail("couponInactive");
  if (lifecycle === "scheduled") return fail("couponNotStarted");
  if (lifecycle === "expired") return fail("couponExpired");
  if (lifecycle === "exhausted") return fail("couponExhausted");
  if (input.itemsSubtotalCents < coupon.minItemsSubtotalCents)
    return fail("couponMinSubtotal", { min: coupon.minItemsSubtotalCents });
  if (coupon.maxRedemptionsPerEmail !== null && input.usedByEmailCount >= coupon.maxRedemptionsPerEmail)
    return fail("couponPerEmailLimit");
  return ok;
}

/** Descuento resultante, separado entre artículos y entrega. */
export function couponDiscount(
  coupon: CouponRules,
  itemsSubtotalCents: number,
  deliveryFeeCents: number | null,
): { itemsDiscountCents: number; deliveryDiscountCents: number } {
  if (coupon.discountType === "free_delivery") {
    return { itemsDiscountCents: 0, deliveryDiscountCents: deliveryFeeCents ?? 0 };
  }
  let discount =
    coupon.discountType === "percentage"
      ? Math.round((itemsSubtotalCents * (coupon.percentOff ?? 0)) / 100)
      : (coupon.amountOffCents ?? 0);
  if (coupon.maxDiscountCents !== null) discount = Math.min(discount, coupon.maxDiscountCents);
  return { itemsDiscountCents: Math.min(discount, itemsSubtotalCents), deliveryDiscountCents: 0 };
}

/** Restricciones de la tabla `coupons` (CK) para crear o editar. */
export function checkCouponDefinition(coupon: CouponRules): RuleResult {
  if (!COUPON_CODE_PATTERN.test(coupon.code)) return fail("couponCodeInvalid");
  if (coupon.discountType === "percentage" && !(coupon.percentOff && coupon.percentOff > 0 && coupon.percentOff <= 100))
    return fail("invalidValue");
  if (coupon.discountType === "fixed_amount" && !(coupon.amountOffCents && coupon.amountOffCents > 0))
    return fail("invalidValue");
  if (coupon.startsAt && coupon.endsAt && coupon.endsAt <= coupon.startsAt) return fail("invalidValue");
  if (coupon.minItemsSubtotalCents < 0) return fail("invalidValue");
  return ok;
}
