"use server";

/**
 * Módulo Usuarios en modo Supabase (solo Owner: `users.manage` + MFA).
 *
 * Tres capas validan cada acción:
 * 1. `remoteContext("users.manage")`: sesión verificada, cuenta activa, MFA.
 * 2. `checkUserAction`: reglas del panel (nadie toca a un Owner ni a sí mismo,
 *    el rol owner no se asigna).
 * 3. Funciones `admin_*` de la base (SECURITY DEFINER) y triggers: repiten
 *    las reglas aunque se llamen sin pasar por aquí, y la auditoría registra
 *    al Owner que actuó.
 *
 * Todo con la sesión del Owner (RLS). La llave secreta no se usa aquí.
 *
 * Correo (opcional): con SMTP configurado, el enlace se envía al empleado y
 * el resultado (enviado o código de error, sin contenido) queda en la base.
 * Si el envío falla o está apagado, el Owner copia el enlace a mano.
 */
import { routing } from "@/i18n/routing";
import { resolvePublicAppUrl } from "@/lib/public-app-url";
import {
  CONFIGURABLE_ADMIN_PERMISSIONS,
  isAdminRole,
  isAssignableRole,
  PERMISSIONS,
  type AdminRole,
  type Permission,
} from "@/lib/admin/permissions";
import { checkUserAction, type RuleCode } from "@/lib/business-rules";
import type { AccessLink, AdminUser, IssuedAccessLink, ServiceResult } from "../types";
import { dbFailure, ok, remoteContext, rpcFailure, type RemoteContext } from "./guard";
import type { Row } from "./order-mappers";
import { sendAccessLinkEmail, type EmailOutcome } from "@/lib/email/access-link-email";
import { EMAIL_ROLE_LABELS } from "@/lib/email/access-link-message";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Manager = Extract<RemoteContext, { ok: true }>;
type Failure = { ok: false; code: RuleCode };

function roleOf(row: Row): AdminRole | null {
  const roles = (row.user_roles as Row[] | Row | null) ?? [];
  const code = (Array.isArray(roles) ? roles[0] : roles)?.role_code;
  return isAdminRole(code) ? code : null;
}

/** Idioma del correo: el elegido por el Owner o el del portal. */
function emailLocale(value: string | undefined, fallback: string): "es" | "en" {
  const locale = value ?? fallback;
  return locale === "en" ? "en" : "es";
}

/**
 * Envía el enlace recién emitido y registra el resultado (sin contenido).
 * Nunca falla la acción: el enlace ya es válido y el Owner puede copiarlo.
 */
async function deliverLink(
  context: Manager,
  link: { id: string; url: string; expiresAt: string; kind: "invitation" | "reset" },
  recipient: { email: string; fullName: string; role: AdminRole | null; locale: "es" | "en" },
): Promise<IssuedAccessLink["emailStatus"]> {
  const outcome: EmailOutcome = await sendAccessLinkEmail({
    to: recipient.email,
    fullName: recipient.fullName,
    url: link.url,
    expiresAt: link.expiresAt,
    kind: link.kind,
    roleLabel: recipient.role && recipient.role !== "owner" ? EMAIL_ROLE_LABELS[recipient.locale][recipient.role] : null,
    locale: recipient.locale,
  });
  if (outcome.status === "disabled") return "disabled";
  const { error } = await context.supabase.rpc("admin_record_link_email", {
    p_link_id: link.id,
    p_sent: outcome.status === "sent",
    p_error: outcome.status === "failed" ? outcome.error : null,
  });
  if (error) console.error("[users] no se pudo registrar el envío", { code: error.code ?? null });
  return outcome.status;
}

/** URL pública del enlace (dominio configurado, nunca el host de la solicitud). El token va en el fragmento (#): no llega a registros ni a Referer. */
function accessUrl(token: string, locale: string): string {
  const safeLocale = (routing.locales as readonly string[]).includes(locale) ? locale : routing.defaultLocale;
  return `${resolvePublicAppUrl()}/${safeLocale}/admin/acceso#${token}`;
}

/** Destino de una acción: existe, no es Owner ni el propio actor. */
async function manageableTarget(
  context: Manager,
  userId: string,
  action: "activate" | "deactivate" | "change_role" | "reset_access",
): Promise<Failure | { ok: true; isActive: boolean }> {
  if (!UUID.test(userId)) return { ok: false, code: "invalidValue" };
  const target = await context.supabase.from("admin_users").select("id, is_active, user_roles!user_roles_user_id_fkey(role_code)").eq("id", userId).maybeSingle();
  if (target.error) return dbFailure(target.error, "users/target") as Failure;
  if (!target.data) return { ok: false, code: "notFound" };
  const role = roleOf(target.data as Row) ?? "operator";
  const rule = checkUserAction({ actorRole: context.account.role, actorId: context.account.id, action, target: { id: userId, role } });
  if (!rule.ok) return { ok: false, code: rule.code };
  return { ok: true, isActive: Boolean((target.data as Row).is_active) };
}

export async function listUsersRemote(): Promise<ServiceResult<AdminUser[]>> {
  const context = await remoteContext("users.manage");
  if (!context.ok) return context.failure;
  const { data, error } = await context.supabase
    .from("admin_users")
    .select("id, full_name, email, is_active, last_seen_at, created_at, user_roles!user_roles_user_id_fkey(role_code)")
    .order("full_name");
  if (error) return dbFailure(error, "listUsers");
  const order: Record<AdminRole, number> = { owner: 0, admin: 1, manager: 2, operator: 3 };
  const users = (data as Row[]).flatMap((row) => {
    const role = roleOf(row);
    if (!role) return [];
    return [{
      id: String(row.id),
      fullName: String(row.full_name),
      email: String(row.email),
      role,
      isActive: Boolean(row.is_active),
      lastSeenAt: (row.last_seen_at as string | null) ?? null,
      createdAt: String(row.created_at),
    }];
  });
  return ok(users.sort((a, b) => order[a.role] - order[b.role] || a.fullName.localeCompare(b.fullName)));
}

export async function listAccessLinksRemote(): Promise<ServiceResult<AccessLink[]>> {
  const context = await remoteContext("users.manage");
  if (!context.ok) return context.failure;
  const { data, error } = await context.supabase
    .from("access_links")
    .select("id, kind, email, full_name, role_code, user_id, expires_at, used_at, revoked_at, created_at, emailed_at, email_error")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return dbFailure(error, "listAccessLinks");
  const now = Date.now();
  return ok(
    (data as Row[]).map((row) => ({
      id: String(row.id),
      kind: row.kind === "reset" ? "reset" : "invitation",
      email: String(row.email),
      fullName: String(row.full_name),
      role: isAdminRole(row.role_code) ? row.role_code : null,
      userId: (row.user_id as string | null) ?? null,
      expiresAt: String(row.expires_at),
      createdAt: String(row.created_at),
      emailStatus: row.emailed_at ? "sent" : row.email_error ? "failed" : "disabled",
      status: row.used_at ? "used" : row.revoked_at ? "revoked" : Date.parse(String(row.expires_at)) <= now ? "expired" : "pending",
    })),
  );
}

export async function inviteUserRemote(input: {
  fullName: string;
  email: string;
  role: string;
  locale: string;
  emailLocale?: string;
}): Promise<ServiceResult<IssuedAccessLink>> {
  const context = await remoteContext("users.manage");
  if (!context.ok) return context.failure;
  if (!isAssignableRole(input.role)) return { ok: false, code: input.role === "owner" ? "ownerRoleLocked" : "roleNotAssignable" };
  const rule = checkUserAction({ actorRole: context.account.role, actorId: context.account.id, action: "invite", newRole: input.role });
  if (!rule.ok) return { ok: false, code: rule.code };
  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  if (!fullName || fullName.length > 120 || !EMAIL.test(email) || email.length > 254) return { ok: false, code: "invalidValue" };

  const { data, error } = await context.supabase.rpc("admin_invite_user", { p_full_name: fullName, p_email: email, p_role: input.role });
  if (error) return rpcFailure(error, "admin_invite_user");
  const issued = data as { id: string; token: string; expires_at: string };
  const lang = emailLocale(input.emailLocale, input.locale);
  const url = accessUrl(issued.token, lang);
  const sent = await deliverLink(
    context,
    { id: issued.id, url, expiresAt: issued.expires_at, kind: "invitation" },
    { email, fullName, role: input.role, locale: lang },
  );
  return ok({ url, expiresAt: issued.expires_at, email, kind: "invitation", emailStatus: sent });
}

export async function resetUserAccessRemote(userId: string, locale: string, emailLocaleChoice?: string): Promise<ServiceResult<IssuedAccessLink>> {
  const context = await remoteContext("users.manage");
  if (!context.ok) return context.failure;
  const target = await manageableTarget(context, userId, "reset_access");
  if (!target.ok) return target;
  if (!target.isActive) return { ok: false, code: "userInactive" };
  const { data, error } = await context.supabase.rpc("admin_reset_user_access", { p_user_id: userId });
  if (error) return rpcFailure(error, "admin_reset_user_access");
  const issued = data as { id: string; token: string; expires_at: string };
  const profile = await context.supabase.from("admin_users").select("email, full_name").eq("id", userId).maybeSingle();
  const email = String(profile.data?.email ?? "");
  const lang = emailLocale(emailLocaleChoice, locale);
  const url = accessUrl(issued.token, lang);
  const sent = email
    ? await deliverLink(
        context,
        { id: issued.id, url, expiresAt: issued.expires_at, kind: "reset" },
        { email, fullName: String(profile.data?.full_name ?? ""), role: null, locale: lang },
      )
    : "failed";
  return ok({ url, expiresAt: issued.expires_at, email, kind: "reset", emailStatus: sent });
}

export async function revokeAccessLinkRemote(linkId: string): Promise<ServiceResult> {
  const context = await remoteContext("users.manage");
  if (!context.ok) return context.failure;
  if (!UUID.test(linkId)) return { ok: false, code: "invalidValue" };
  const { error } = await context.supabase.rpc("admin_revoke_access_link", { p_link_id: linkId });
  return error ? rpcFailure(error, "admin_revoke_access_link") : ok(undefined);
}

export async function setUserRoleRemote(userId: string, role: string): Promise<ServiceResult> {
  const context = await remoteContext("users.manage");
  if (!context.ok) return context.failure;
  if (!isAssignableRole(role)) return { ok: false, code: role === "owner" ? "ownerRoleLocked" : "roleNotAssignable" };
  const target = await manageableTarget(context, userId, "change_role");
  if (!target.ok) return target;
  const { error } = await context.supabase.rpc("admin_set_user_role", { p_user_id: userId, p_role: role });
  return error ? rpcFailure(error, "admin_set_user_role") : ok(undefined);
}

/** Activa o desactiva. Al desactivar, la base cierra sus sesiones y revoca sus enlaces. */
export async function setUserActiveRemote(userId: string, isActive: boolean): Promise<ServiceResult> {
  const context = await remoteContext("users.manage");
  if (!context.ok) return context.failure;
  const target = await manageableTarget(context, userId, isActive ? "activate" : "deactivate");
  if (!target.ok) return target;
  const { error } = await context.supabase.rpc("admin_set_user_active", { p_user_id: userId, p_active: isActive });
  return error ? rpcFailure(error, "admin_set_user_active") : ok(undefined);
}

/** Permisos actuales del rol Administrador. */
export async function getAdminPermissionsRemote(): Promise<ServiceResult<Permission[]>> {
  const context = await remoteContext("users.manage");
  if (!context.ok) return context.failure;
  const { data, error } = await context.supabase.from("role_permissions").select("permission_code").eq("role_code", "admin");
  if (error) return dbFailure(error, "getAdminPermissions");
  const known = new Set<string>(PERMISSIONS);
  return ok((data as Row[]).map((row) => String(row.permission_code)).filter((code): code is Permission => known.has(code)));
}

export async function setAdminPermissionRemote(permission: string, granted: boolean): Promise<ServiceResult> {
  const context = await remoteContext("users.manage");
  if (!context.ok) return context.failure;
  if (permission === "users.manage") return { ok: false, code: "permissionReserved" };
  if (!(CONFIGURABLE_ADMIN_PERMISSIONS as readonly string[]).includes(permission)) {
    return { ok: false, code: permission === "catalog.read" ? "permissionRequired" : "invalidValue" };
  }
  const { error } = await context.supabase.rpc("admin_set_admin_permission", { p_permission: permission, p_granted: granted });
  return error ? rpcFailure(error, "admin_set_admin_permission") : ok(undefined);
}
