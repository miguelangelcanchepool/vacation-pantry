/**
 * Resultado de una regla de negocio. `code` es un identificador estable que la
 * interfaz traduce (Admin.rules.<code>) y que la futura capa de servidor puede
 * devolver igual, para que los mensajes no dependan de dónde se validó.
 */
export type RuleCode =
  | "forbidden"
  | "notFound"
  | "transitionNotAllowed"
  | "systemOnly"
  | "viaPaymentOnly"
  | "reasonRequired"
  | "orderFinal"
  | "itemsNotResolved"
  | "pendingSubstitutions"
  | "paymentNotForTotal"
  | "leadTimeTooShort"
  | "departureBeforeArrival"
  | "deliveryDateOutOfStay"
  | "substituteMoreExpensive"
  | "invalidQuantity"
  | "substitutionNotPending"
  | "substitutionExpired"
  | "substitutionAlreadyOpen"
  | "substitutionNotExpired"
  | "itemNotSubstitutable"
  | "orderNotInPreparation"
  | "paymentNotVerifiable"
  | "transferReferenceRequired"
  | "paymentNotRefundable"
  | "refundAmountInvalid"
  | "refundExceedsCaptured"
  | "couponInactive"
  | "couponNotStarted"
  | "couponExpired"
  | "couponMinSubtotal"
  | "couponExhausted"
  | "couponPerEmailLimit"
  | "couponAlreadyApplied"
  | "couponCodeInvalid"
  | "ownerProtected"
  | "ownerRoleLocked"
  | "selfAction"
  // Usuarios
  | "roleNotAssignable"
  | "emailInUse"
  | "userInactive"
  | "permissionReserved"
  | "permissionRequired"
  | "linkInvalid"
  | "passwordWeak"
  | "passwordMismatch"
  | "rateLimited"
  | "invalidValue"
  | "notPaymentDue"
  | "deliveryNotAssignable"
  // Errores del servidor (modo Supabase).
  | "sessionExpired"
  | "unavailable"
  | "duplicateCode"
  | "taxDataRequired"
  // Módulo fiscal
  | "taxRateExists"
  | "taxRateLocked"
  | "taxRateBackdated"
  | "taxProfileDemo"
  | "taxProfileNotReady"
  | "deliveryFeeRequired"
  // Catálogo
  | "invalidSlug"
  | "duplicateSlug"
  | "bilingualRequired"
  | "invalidPrice"
  | "compareAtPrice"
  | "categoryDepth"
  | "altRequired"
  | "imageInvalid"
  | "imageTooLarge"
  | "uploadFailed"
  | "pricesForbidden"
  | "publishForbidden"
  | "priceRequired"
  | "productNotPublished"
  | "alreadyPublished"
  | "schemaPending";

export type RuleParams = Record<string, string | number>;

export type RuleResult = { ok: true } | { ok: false; code: RuleCode; params?: RuleParams };

export const ok: RuleResult = { ok: true };

export function fail(code: RuleCode, params?: RuleParams): RuleResult {
  return params ? { ok: false, code, params } : { ok: false, code };
}
