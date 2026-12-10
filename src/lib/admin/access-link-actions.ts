"use server";

/**
 * Aceptar un enlace de acceso (invitación o restablecimiento) sin sesión.
 *
 * El token es el único dato de confianza que trae el navegador: la base solo
 * guarda su hash, lo valida (vigente, sin usar, sin revocar, emitido por un
 * Owner activo) y lo marca como usado una sola vez (store_access_link_*,
 * ejecutables solo con la llave secreta).
 *
 * La llave secreta se usa aquí porque crear una cuenta en Supabase Auth o
 * cambiar su contraseña requiere la API de administración de Auth.
 * El rol, el nombre y el correo salen del enlace, nunca del formulario.
 */
import { getAdminDataSource } from "@/lib/admin/data-source";
import { createSupabaseSecretClient } from "@/lib/supabase/admin";

const TOKEN = /^[0-9a-f]{64}$/;
import { ACCESS_PASSWORD_MAX as PASSWORD_MAX, ACCESS_PASSWORD_MIN as PASSWORD_MIN } from "./access-link-rules";

export type AccessLinkInfo = { kind: "invitation" | "reset"; fullName: string; email: string; expiresAt: string };
export type AccessLinkError = "linkInvalid" | "passwordWeak" | "passwordMismatch" | "emailInUse" | "unavailable";

type Lookup = { ok: true; info: AccessLinkInfo } | { ok: false; code: AccessLinkError };

function secretClient() {
  return getAdminDataSource() === "supabase" ? createSupabaseSecretClient() : null;
}

async function lookup(token: string): Promise<Lookup> {
  if (typeof token !== "string" || !TOKEN.test(token)) return { ok: false, code: "linkInvalid" };
  const secret = secretClient();
  if (!secret) return { ok: false, code: "unavailable" };
  const { data, error } = await secret.rpc("store_access_link_lookup", { p_token: token });
  if (error) {
    if (/^link_invalid/.test(error.message ?? "")) return { ok: false, code: "linkInvalid" };
    console.error("[access-link] lookup falló", { code: error.code ?? null });
    return { ok: false, code: "unavailable" };
  }
  const row = data as { kind: string; full_name: string; email: string; expires_at: string };
  return {
    ok: true,
    info: { kind: row.kind === "reset" ? "reset" : "invitation", fullName: row.full_name, email: row.email, expiresAt: row.expires_at },
  };
}

/** Datos para mostrar en la página del enlace (nombre, correo, tipo, vencimiento). */
export async function lookupAccessLinkAction(token: string): Promise<Lookup> {
  return lookup(token);
}

/** Define la contraseña y consume el enlace. Después, la persona inicia sesión y registra su MFA. */
export async function acceptAccessLinkAction(input: {
  token: string;
  password: string;
  confirm: string;
}): Promise<{ ok: true; kind: AccessLinkInfo["kind"] } | { ok: false; code: AccessLinkError }> {
  const password = typeof input.password === "string" ? input.password : "";
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX || !/\S/.test(password)) return { ok: false, code: "passwordWeak" };
  if (password !== input.confirm) return { ok: false, code: "passwordMismatch" };

  const found = await lookup(input.token);
  if (!found.ok) return found;
  const secret = secretClient();
  if (!secret) return { ok: false, code: "unavailable" };

  if (found.info.kind === "invitation") {
    const created = await secret.auth.admin.createUser({ email: found.info.email, password, email_confirm: true });
    if (created.error || !created.data.user) {
      const code = created.error?.code ?? "";
      if (code === "email_exists" || code === "user_already_exists") return { ok: false, code: "emailInUse" };
      if (code === "weak_password") return { ok: false, code: "passwordWeak" };
      console.error("[access-link] createUser falló", { code: code || null });
      return { ok: false, code: "unavailable" };
    }
    const consumed = await secret.rpc("store_access_link_consume", { p_token: input.token, p_user_id: created.data.user.id });
    if (consumed.error) {
      // La cuenta de Auth queda sin perfil del portal: no puede entrar.
      console.error("[access-link] consumo de invitación falló", { code: consumed.error.code ?? null });
      return { ok: false, code: /^link_invalid/.test(consumed.error.message ?? "") ? "linkInvalid" : "unavailable" };
    }
    return { ok: true, kind: "invitation" };
  }

  // Restablecimiento: primero se consume (un solo uso; borra MFA y sesiones).
  const consumed = await secret.rpc("store_access_link_consume", { p_token: input.token });
  if (consumed.error) {
    if (/^link_invalid/.test(consumed.error.message ?? "")) return { ok: false, code: "linkInvalid" };
    console.error("[access-link] consumo de restablecimiento falló", { code: consumed.error.code ?? null });
    return { ok: false, code: "unavailable" };
  }
  const userId = String((consumed.data as { user_id: string }).user_id);
  const updated = await secret.auth.admin.updateUserById(userId, { password });
  if (updated.error) {
    console.error("[access-link] cambio de contraseña falló", { code: updated.error.code ?? null });
    return { ok: false, code: updated.error.code === "weak_password" ? "passwordWeak" : "unavailable" };
  }
  return { ok: true, kind: "reset" };
}
