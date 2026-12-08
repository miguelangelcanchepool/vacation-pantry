"use client";

import { useActionState, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { buttonClasses } from "@/components/admin/ui/button";
import { TextField } from "@/components/admin/ui/form";
import {
  startTotpEnrollmentAction,
  verifyTotpAction,
  type AuthErrorCode,
  type AuthFormState,
} from "@/lib/admin/auth-actions";
import { AuthError, AuthFrame } from "./auth-frame";
import { SignOutButton } from "./sign-out-button";

const INITIAL: AuthFormState = { error: null };

type Enrollment = { factorId: string; qrCode: string; secret: string };

/** El QR llega como SVG; se muestra como imagen (data URL), nunca como HTML. */
function qrSource(qrCode: string): string {
  return qrCode.startsWith("data:") ? qrCode : `data:image/svg+xml;utf-8,${encodeURIComponent(qrCode)}`;
}

function CodeForm({ factorId }: { factorId?: string }) {
  const t = useTranslations("Admin.auth");
  const locale = useLocale();
  const [state, action, pending] = useActionState(verifyTotpAction, INITIAL);

  return (
    <form action={action} aria-describedby="mfa-error" className="space-y-4" noValidate>
      <input type="hidden" name="locale" value={locale} />
      {factorId && <input type="hidden" name="factorId" value={factorId} />}
      <TextField
        label={t("mfa.code")}
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required
        className="tracking-[0.3em]"
      />
      <AuthError id="mfa-error" message={state.error ? t(`errors.${state.error}`) : null} />
      <button type="submit" disabled={pending} className={buttonClasses("primary", "md", "w-full")}>
        {pending ? t("mfa.verifying") : t("mfa.verify")}
      </button>
    </form>
  );
}

/**
 * Segundo paso del acceso (TOTP).
 * - `enroll`: la cuenta aún no tiene factor verificado: muestra QR y clave.
 * - `verify`: la cuenta ya tiene factor: solo pide el código.
 */
export function MfaPanel({ mode, email }: { mode: "enroll" | "verify"; email: string }) {
  const t = useTranslations("Admin.auth");
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [startError, setStartError] = useState<AuthErrorCode | null>(null);
  const [starting, startTransition] = useTransition();

  const begin = () =>
    startTransition(async () => {
      setStartError(null);
      const result = await startTotpEnrollmentAction();
      if (result.ok) setEnrollment({ factorId: result.factorId, qrCode: result.qrCode, secret: result.secret });
      else setStartError(result.error);
    });

  return (
    <AuthFrame
      title={t("mfa.title")}
      subtitle={mode === "enroll" ? t("mfa.enrollSubtitle") : t("mfa.verifySubtitle")}
      footer={
        <div className="mt-6 flex flex-col items-center gap-3">
          <p className="text-xs text-ocean-900/60">{t("mfa.account", { email })}</p>
          <SignOutButton />
        </div>
      }
    >
      {mode === "verify" && <CodeForm />}

      {mode === "enroll" && !enrollment && (
        <div className="space-y-4">
          <AuthError id="mfa-start-error" message={startError ? t(`errors.${startError}`) : null} />
          <button type="button" onClick={begin} disabled={starting} className={buttonClasses("primary", "md", "w-full")}>
            {starting ? t("mfa.starting") : t("mfa.start")}
          </button>
        </div>
      )}

      {mode === "enroll" && enrollment && (
        <div className="space-y-5">
          <div className="flex flex-col items-center gap-3 text-center">
            <p className="text-sm text-ocean-900/75">{t("mfa.scan")}</p>
            {/* eslint-disable-next-line @next/next/no-img-element -- data URL generada por Supabase Auth */}
            <img
              src={qrSource(enrollment.qrCode)}
              alt={t("mfa.qrAlt")}
              width={176}
              height={176}
              className="size-44 rounded-xl border border-ocean-900/10 bg-white p-2"
            />
          </div>
          <div>
            <p className="text-xs text-ocean-900/65">{t("mfa.manual")}</p>
            <code className="mt-1.5 block break-all rounded-lg bg-shell-100 px-3 py-2 font-mono text-xs text-ocean-950">
              {enrollment.secret}
            </code>
          </div>
          <CodeForm factorId={enrollment.factorId} />
        </div>
      )}
    </AuthFrame>
  );
}
