import "server-only";
import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { readSupabasePublicEnv } from "@/lib/supabase/env";
import { isAdminRole, PERMISSIONS, type AdminRole, type Permission } from "./permissions";

/**
 * Contexto del administrador (modo Supabase). Se calcula en el SERVIDOR en
 * cada solicitud y es la fuente de verdad del portal; el proxy solo hace una
 * comprobación optimista.
 *
 * Pasos:
 * 1. Identidad: `auth.getClaims()` valida la firma y el vencimiento del JWT.
 *    No se usa `getSession()`, que solo lee la cookie sin verificarla.
 * 2. Cuenta activa: `admin_users` (RLS: propio perfil solo con cuenta activa).
 * 3. Rol: `user_roles` (un rol por usuario).
 * 4. Permisos: `role_permissions` del propio rol (RLS).
 * 5. MFA: `aal` del JWT verificado; el portal real exige `aal2`.
 *
 * Las consultas usan la sesión del usuario y la llave publicable: RLS decide
 * qué filas son visibles. No se usa la llave secreta.
 *
 * LIMITACIÓN CONOCIDA: las políticas RLS de la Etapa A todavía no exigen
 * `aal2`. Mientras no se apruebe ese cambio en la base de datos, MFA se
 * exige aquí (servidor) y no en la base.
 */
export type AdminAccount = {
  id: string;
  email: string;
  fullName: string;
  role: AdminRole;
  permissions: Permission[];
};

export type AdminContext =
  /** Faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. */
  | { status: "not_configured" }
  /** Sin sesión válida. */
  | { status: "unauthenticated" }
  /** La base no responde o aún no tiene las tablas de la Etapa A. */
  | { status: "unavailable" }
  /** Sesión válida, pero no está registrado en admin_users, está desactivado o no tiene rol. */
  | { status: "not_admin"; email: string | null }
  /** Administrador activo con sesión aal1: debe completar MFA. */
  | { status: "mfa_required"; account: AdminAccount }
  /** Administrador activo con MFA verificado (aal2). */
  | { status: "ok"; account: AdminAccount };

const KNOWN_PERMISSIONS = new Set<string>(PERMISSIONS);

type ServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

/**
 * Calcula el contexto con un cliente concreto. Las acciones de inicio de
 * sesión lo usan con el mismo cliente que acaba de autenticarse.
 */
export async function resolveAdminContext(supabase: ServerClient): Promise<AdminContext> {
  // 1. Identidad verificada.
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  if (claimsError || !claims || typeof claims.sub !== "string") return { status: "unauthenticated" };
  const userId = claims.sub;
  const email = typeof claims.email === "string" ? claims.email : null;

  // 2. Perfil administrativo (RLS solo lo muestra si la cuenta está activa).
  const profile = await supabase
    .from("admin_users")
    .select("id, full_name, email, is_active")
    .eq("id", userId)
    .maybeSingle();
  if (profile.error) {
    console.error(`[admin] No se pudo leer admin_users (código ${profile.error.code}).`);
    return { status: "unavailable" };
  }
  if (!profile.data || profile.data.is_active !== true) return { status: "not_admin", email };

  // 3. Rol asignado.
  const roleRow = await supabase.from("user_roles").select("role_code").eq("user_id", userId).maybeSingle();
  if (roleRow.error) {
    console.error(`[admin] No se pudo leer user_roles (código ${roleRow.error.code}).`);
    return { status: "unavailable" };
  }
  const role = roleRow.data?.role_code;
  if (!isAdminRole(role)) return { status: "not_admin", email };

  // 4. Permisos del rol, tal como están en la base (no se suponen por el nombre del rol).
  const permissionRows = await supabase.from("role_permissions").select("permission_code").eq("role_code", role);
  if (permissionRows.error) {
    console.error(`[admin] No se pudo leer role_permissions (código ${permissionRows.error.code}).`);
    return { status: "unavailable" };
  }
  const permissions = (permissionRows.data ?? [])
    .map((row) => row.permission_code as string)
    .filter((code): code is Permission => KNOWN_PERMISSIONS.has(code));
  if (permissions.length === 0) return { status: "not_admin", email };

  const account: AdminAccount = {
    id: userId,
    email: String(profile.data.email ?? email ?? ""),
    fullName: String(profile.data.full_name ?? ""),
    role,
    permissions,
  };

  // 5. MFA.
  if (claims.aal !== "aal2") return { status: "mfa_required", account };
  return { status: "ok", account };
}

/** Contexto del administrador para esta solicitud (memorizado por solicitud). */
export const getAdminContext = cache(async (): Promise<AdminContext> => {
  if (!readSupabasePublicEnv()) return { status: "not_configured" };
  return resolveAdminContext(await createSupabaseServerClient());
});

/**
 * Estado del factor TOTP de la sesión actual, para la pantalla de MFA:
 * `verify` si ya tiene un factor verificado, `enroll` si debe inscribirlo.
 */
export async function getTotpMode(): Promise<"enroll" | "verify" | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error || !data) return null;
  return data.totp.length > 0 ? "verify" : "enroll";
}

export type AdminAuthorization =
  | { ok: true; account: AdminAccount }
  | { ok: false; code: "unauthenticated" | "mfa_required" | "forbidden" | "unavailable" };

/**
 * Autorización para funciones de servidor del portal (Server Actions, Route
 * Handlers). Exige cuenta activa, MFA (aal2) y, si se indica, el permiso.
 * Toda operación real del portal debe llamarla antes de consultar o escribir;
 * RLS vuelve a comprobar los permisos en la base de datos.
 */
export async function authorizeAdmin(permission?: Permission): Promise<AdminAuthorization> {
  const context = await getAdminContext();
  switch (context.status) {
    case "ok":
      if (permission && !context.account.permissions.includes(permission)) return { ok: false, code: "forbidden" };
      return { ok: true, account: context.account };
    case "mfa_required":
      return { ok: false, code: "mfa_required" };
    case "unauthenticated":
      return { ok: false, code: "unauthenticated" };
    case "not_admin":
      return { ok: false, code: "forbidden" };
    default:
      return { ok: false, code: "unavailable" };
  }
}
