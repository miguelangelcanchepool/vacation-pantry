"use server";

import { redirect } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";
import { readSupabasePublicEnv } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAdminDataSource } from "./data-source";
import { getAdminContext, resolveAdminContext } from "./session";

/**
 * Acciones de autenticación del portal (modo Supabase). Se ejecutan en el
 * servidor con la llave publicable y la sesión del usuario; nunca con la llave
 * secreta. Los mensajes de error son códigos: la interfaz los traduce.
 */

export type AuthErrorCode =
  | "disabled"
  | "notConfigured"
  | "invalidInput"
  | "invalidCredentials"
  | "notAdmin"
  | "unavailable"
  | "invalidCode"
  | "mfaUnavailable";

export type AuthFormState = { error: AuthErrorCode | null };

const MFA_FRIENDLY_NAME = "Vacation Pantry";

function readLocale(formData: FormData): Locale {
  const value = formData.get("locale");
  return routing.locales.includes(value as Locale) ? (value as Locale) : routing.defaultLocale;
}

function readText(formData: FormData, name: string, maxLength: number): string | null {
  const value = formData.get(name);
  if (typeof value !== "string") return null;
  const trimmed = name === "password" ? value : value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) return null;
  return trimmed;
}

function realModeAvailable(): AuthErrorCode | null {
  if (getAdminDataSource() !== "supabase") return "disabled";
  if (!readSupabasePublicEnv()) return "notConfigured";
  return null;
}

/** Inicio de sesión con correo y contraseña. Después exige MFA. */
export async function signInAction(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const unavailable = realModeAvailable();
  if (unavailable) return { error: unavailable };

  const locale = readLocale(formData);
  const email = readText(formData, "email", 254);
  const password = readText(formData, "password", 512);
  if (!email || !password) return { error: "invalidInput" };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  // Mensaje genérico: no revela si el correo existe.
  if (error) return { error: "invalidCredentials" };

  // Mismo cliente: ya tiene la sesión recién creada.
  const context = await resolveAdminContext(supabase);
  if (context.status === "not_admin" || context.status === "unavailable" || context.status === "unauthenticated") {
    await supabase.auth.signOut({ scope: "local" });
    return { error: context.status === "unavailable" ? "unavailable" : "notAdmin" };
  }

  redirect({ href: context.status === "ok" ? "/admin" : "/admin/mfa", locale });
  return { error: null };
}

/** Cierra la sesión en este dispositivo y vuelve al inicio de sesión. */
export async function signOutAction(formData: FormData): Promise<void> {
  const locale = readLocale(formData);
  if (!realModeAvailable()) {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut({ scope: "local" });
  }
  redirect({ href: "/admin/login", locale });
}

export type TotpEnrollment =
  | { ok: true; factorId: string; qrCode: string; secret: string }
  | { ok: false; error: AuthErrorCode };

/**
 * Inicia la inscripción de un factor TOTP. Solo para administradores
 * registrados y activos que todavía no tienen un factor verificado.
 */
export async function startTotpEnrollmentAction(): Promise<TotpEnrollment> {
  const unavailable = realModeAvailable();
  if (unavailable) return { ok: false, error: unavailable };

  const context = await getAdminContext();
  if (context.status !== "mfa_required") return { ok: false, error: "notAdmin" };

  const supabase = await createSupabaseServerClient();
  const factors = await supabase.auth.mfa.listFactors();
  if (factors.error) return { ok: false, error: "mfaUnavailable" };
  if (factors.data.totp.length > 0) return { ok: false, error: "mfaUnavailable" };

  // Elimina inscripciones abandonadas (no verificadas) para poder reintentar.
  for (const factor of factors.data.all) {
    if (factor.factor_type === "totp" && factor.status !== "verified") {
      await supabase.auth.mfa.unenroll({ factorId: factor.id });
    }
  }

  const enrolled = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: MFA_FRIENDLY_NAME });
  if (enrolled.error || !enrolled.data) return { ok: false, error: "mfaUnavailable" };

  return {
    ok: true,
    factorId: enrolled.data.id,
    qrCode: enrolled.data.totp.qr_code,
    secret: enrolled.data.totp.secret,
  };
}

/**
 * Verifica un código TOTP: completa la inscripción o el segundo paso del
 * inicio de sesión. Al aceptarse, la sesión pasa a `aal2`.
 */
export async function verifyTotpAction(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const unavailable = realModeAvailable();
  if (unavailable) return { error: unavailable };

  const locale = readLocale(formData);
  const code = readText(formData, "code", 6);
  if (!code || !/^\d{6}$/.test(code)) return { error: "invalidCode" };

  const context = await getAdminContext();
  if (context.status === "ok") redirect({ href: "/admin", locale });
  if (context.status !== "mfa_required") return { error: "notAdmin" };

  const supabase = await createSupabaseServerClient();
  const factors = await supabase.auth.mfa.listFactors();
  if (factors.error) return { error: "mfaUnavailable" };

  // El factor se toma de la cuenta del usuario, no de lo que envía el navegador.
  const requested = formData.get("factorId");
  const totpFactors = factors.data.all.filter((factor) => factor.factor_type === "totp");
  const factor =
    typeof requested === "string" && requested
      ? totpFactors.find((item) => item.id === requested)
      : totpFactors.find((item) => item.status === "verified");
  if (!factor) return { error: "mfaUnavailable" };

  const verified = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (verified.error) return { error: "invalidCode" };

  redirect({ href: "/admin", locale });
  return { error: null };
}
