import "server-only";
import type { RuleCode } from "@/lib/business-rules";
import { getAdminDataSource } from "@/lib/admin/data-source";
import type { Permission } from "@/lib/admin/permissions";
import { authorizeAdmin, type AdminAccount } from "@/lib/admin/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ServiceResult } from "../types";

/**
 * Puerta común de las Server Actions del portal (modo Supabase).
 *
 * 1. Solo existe en modo Supabase.
 * 2. `authorizeAdmin()`: identidad verificada, cuenta activa, rol, permiso y
 *    MFA (aal2), con la misma lógica que el layout del portal.
 * 3. Cliente con la sesión del usuario y la llave publicable: RLS vuelve a
 *    comprobar cada lectura y escritura. Nunca se usa la llave secreta.
 */
export type RemoteClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export type RemoteContext =
  | { ok: true; supabase: RemoteClient; account: AdminAccount }
  | { ok: false; failure: { ok: false; code: RuleCode } };

export async function remoteContext(permission: Permission): Promise<RemoteContext> {
  if (getAdminDataSource() !== "supabase") return { ok: false, failure: { ok: false, code: "forbidden" } };

  const auth = await authorizeAdmin(permission);
  if (!auth.ok) {
    const code: RuleCode =
      auth.code === "forbidden" ? "forbidden" : auth.code === "unavailable" ? "unavailable" : "sessionExpired";
    return { ok: false, failure: { ok: false, code } };
  }

  return { ok: true, supabase: await createSupabaseServerClient(), account: auth.account };
}

/** Traduce un error de PostgREST/PostgreSQL a un código de regla estable. */
export function dbFailure<T = void>(error: { code?: string } | null, operation: string): ServiceResult<T> {
  const code = error?.code ?? "";
  if (code === "23505") return { ok: false, code: "duplicateCode" };
  // CHECK, NOT NULL, tipo inválido o fuera de rango, llave foránea.
  if (["23514", "23502", "22P02", "22003", "23503"].includes(code)) return { ok: false, code: "invalidValue" };
  if (code === "42501") return { ok: false, code: "forbidden" };
  // Tabla o vista inexistente: la migración del módulo aún no se aplica.
  if (code === "PGRST205" || code === "42P01") return { ok: false, code: "schemaPending" };
  console.error(`[admin] ${operation} falló (código ${code || "desconocido"}).`);
  return { ok: false, code: "unavailable" };
}

export function ok<T>(data: T): ServiceResult<T> {
  return { ok: true, data };
}

/** Códigos que lanzan las funciones de la base (`raise exception '<código>'`). */
const DB_RULE_CODES: Record<string, RuleCode> = {
  transition_not_allowed: "transitionNotAllowed",
  transition_system_only: "systemOnly",
  reason_required: "reasonRequired",
  order_final_state: "orderFinal",
  items_not_ready: "itemsNotResolved",
  payment_not_approved_for_total: "paymentNotForTotal",
  permission_denied: "forbidden",
  order_not_found: "notFound",
  item_not_found: "notFound",
  payment_not_found: "notFound",
  refund_not_found: "notFound",
  substitution_not_found: "notFound",
  order_not_in_preparation: "orderNotInPreparation",
  item_status_not_allowed: "transitionNotAllowed",
  payment_not_verifiable: "paymentNotVerifiable",
  transfer_data_required: "transferReferenceRequired",
  refund_reference_required: "transferReferenceRequired",
  refund_data_required: "refundAmountInvalid",
  no_refundable_payment: "paymentNotRefundable",
  refund_exceeds_captured: "refundExceedsCaptured",
  response_evidence_required: "reasonRequired",
  product_unavailable: "invalidValue",
  itemNotSubstitutable: "itemNotSubstitutable",
  substitutionAlreadyOpen: "substitutionAlreadyOpen",
  substituteMoreExpensive: "substituteMoreExpensive",
  invalidQuantity: "invalidQuantity",
  substitutionNotPending: "substitutionNotPending",
  substitutionExpired: "substitutionExpired",
  // Módulo Usuarios (20261210002100)
  owner_role_locked: "ownerRoleLocked",
  owner_protected: "ownerProtected",
  self_action_forbidden: "selfAction",
  role_not_assignable: "roleNotAssignable",
  role_not_configurable: "forbidden",
  email_in_use: "emailInUse",
  email_locked: "forbidden",
  user_not_found: "notFound",
  user_inactive: "userInactive",
  link_not_found: "notFound",
  link_invalid: "linkInvalid",
  permission_reserved: "permissionReserved",
  permission_required: "permissionRequired",
  invalid_value: "invalidValue",
  rate_limited: "rateLimited",
  // Catálogo con aprobación (20261210002200)
  prices_forbidden: "pricesForbidden",
  publish_forbidden: "publishForbidden",
  product_published: "alreadyPublished",
};

/** Error de una función RPC: usa el código de la base si se conoce. */
export function rpcFailure<T = void>(error: { code?: string; message?: string } | null, operation: string): ServiceResult<T> {
  // Función inexistente: la migración aún no se aplica.
  if (error?.code === "PGRST202" || error?.code === "42883") return { ok: false, code: "schemaPending" };
  const match = /^([A-Za-z_]+)/.exec(error?.message ?? "");
  const known = match ? DB_RULE_CODES[match[1]] : undefined;
  if (known) return { ok: false, code: known };
  return dbFailure<T>(error, operation);
}
