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

  // Paso 1: marcar el enlace como usado antes de tocar Auth. Si dos envíos
  // llegan a la vez, solo uno pasa; el enlace ya no sirve aunque falle lo demás.
  const claimed = await secret.rpc("store_access_link_claim", { p_token: input.token });
  if (claimed.error) {
    if (/^link_invalid/.test(claimed.error.message ?? "")) return { ok: false, code: "linkInvalid" };
    console.error("[access-link] uso del enlace falló", { code: claimed.error.code ?? null });
    return { ok: false, code: "unavailable" };
  }
  const link = claimed.data as { link_id: string; kind: string; email: string; user_id: string | null };

  if (link.kind === "invitation") {
    const created = await secret.auth.admin.createUser({ email: link.email, password, email_confirm: true });
    if (created.error || !created.data.user) {
      const code = created.error?.code ?? "";
      console.error("[access-link] createUser falló", { code: code || null });
      // El enlace ya quedó usado: el Owner emite otra invitación.
      if (code === "email_exists" || code === "user_already_exists") return { ok: false, code: "emailInUse" };
      return { ok: false, code: "unavailable" };
    }
    const userId = created.data.user.id;
    // Paso 2: asociar la cuenta. Un reintento con la misma cuenta es inocuo.
    let attached = await secret.rpc("store_access_link_attach", { p_link_id: link.link_id, p_user_id: userId });
    if (attached.error) attached = await secret.rpc("store_access_link_attach", { p_link_id: link.link_id, p_user_id: userId });
    if (attached.error) {
      // Sin perfil del portal la cuenta no sirve: se borra para que el Owner
      // pueda invitar de nuevo al mismo correo.
      console.error("[access-link] asociación de invitación falló", { code: attached.error.code ?? null });
      const removed = await secret.auth.admin.deleteUser(userId);
      if (removed.error) console.error("[access-link] no se pudo borrar la cuenta sin perfil", { code: removed.error.code ?? null });
      return { ok: false, code: "unavailable" };
    }
    return { ok: true, kind: "invitation" };
  }

  // Restablecimiento: el claim ya borró MFA y cerró sesiones.
  const userId = String(link.user_id);
  const updated = await secret.auth.admin.updateUserById(userId, { password });
  if (updated.error) {
    console.error("[access-link] cambio de contraseña falló", { code: updated.error.code ?? null });
    return { ok: false, code: updated.error.code === "weak_password" ? "passwordWeak" : "unavailable" };
  }
  return { ok: true, kind: "reset" };
}
