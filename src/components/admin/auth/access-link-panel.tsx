"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { buttonClasses } from "@/components/admin/ui/button";
import { TextField } from "@/components/admin/ui/form";
import { Notice } from "@/components/admin/ui/layout";
import { Link } from "@/i18n/navigation";
import {
  acceptAccessLinkAction,
  lookupAccessLinkAction,
  type AccessLinkError,
  type AccessLinkInfo,
} from "@/lib/admin/access-link-actions";
import { ACCESS_PASSWORD_MIN } from "@/lib/admin/access-link-rules";
import { formatDateTime } from "@/lib/admin/format";
import { AuthError, AuthFrame } from "./auth-frame";

type State =
  | { step: "loading" }
  | { step: "invalid"; code: AccessLinkError }
  | { step: "form"; token: string; info: AccessLinkInfo }
  | { step: "done"; kind: AccessLinkInfo["kind"] };

/** Lee el token del fragmento (#) y lo quita de la barra de direcciones. */
function takeToken(): string {
  const token = window.location.hash.replace(/^#/, "").trim().toLowerCase();
  if (token) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  return token;
}

/** Definir contraseña desde una invitación o un restablecimiento de acceso. */
export function AccessLinkPanel() {
  const t = useTranslations("Admin.access");
  const locale = useLocale();
  const [state, setState] = useState<State>({ step: "loading" });
  const [error, setError] = useState<AccessLinkError | null>(null);
  const [pending, setPending] = useState(false);
  // El token se lee una sola vez: el efecto puede ejecutarse dos veces y la
  // primera ya lo quitó de la barra de direcciones.
  const tokenRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    tokenRef.current ??= takeToken();
    const token = tokenRef.current;
    lookupAccessLinkAction(token)
      .then((result) => {
        if (cancelled) return;
        setState(result.ok ? { step: "form", token, info: result.info } : { step: "invalid", code: result.code });
      })
      .catch(() => !cancelled && setState({ step: "invalid", code: "unavailable" }));
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.step === "loading") {
    return <AuthFrame title={t("title")} subtitle={t("checking")}><p className="text-sm text-ocean-900/60">{t("checking")}</p></AuthFrame>;
  }

  if (state.step === "invalid") {
    return (
      <AuthFrame title={t("title")} subtitle={t("invalidSubtitle")}>
        <Notice tone="warning">{t(`errors.${state.code}`)}</Notice>
      </AuthFrame>
    );
  }

  if (state.step === "done") {
    return (
      <AuthFrame title={t(state.kind === "invitation" ? "doneInvitation" : "doneReset")} subtitle={t("doneSubtitle")}>
        <Link href="/admin/login" className={buttonClasses("primary", "md", "w-full")}>{t("goToLogin")}</Link>
      </AuthFrame>
    );
  }

  const { info, token } = state;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      const result = await acceptAccessLinkAction({ token, password: String(form.get("password") ?? ""), confirm: String(form.get("confirm") ?? "") });
      if (result.ok) setState({ step: "done", kind: result.kind });
      else if (result.code === "linkInvalid") setState({ step: "invalid", code: result.code });
      else setError(result.code);
    } catch {
      setError("unavailable");
    } finally {
      setPending(false);
    }
  };

  return (
    <AuthFrame
      title={t(info.kind === "invitation" ? "invitationTitle" : "resetTitle", { name: info.fullName })}
      subtitle={t("subtitle", { email: info.email, date: formatDateTime(info.expiresAt, locale) })}
    >
      <form onSubmit={submit} aria-describedby="access-error" className="space-y-4" noValidate>
        {/* Ayuda a los gestores de contraseñas a guardar la cuenta correcta. */}
        <input type="email" name="username" value={info.email} autoComplete="username" readOnly hidden />
        <TextField label={t("password")} name="password" type="password" autoComplete="new-password" required
          minLength={ACCESS_PASSWORD_MIN} maxLength={72} hint={t("passwordHint", { min: ACCESS_PASSWORD_MIN })} />
        <TextField label={t("confirm")} name="confirm" type="password" autoComplete="new-password" required maxLength={72} />
        <AuthError id="access-error" message={error ? t(`errors.${error}`, { min: ACCESS_PASSWORD_MIN }) : null} />
        <button type="submit" disabled={pending} className={buttonClasses("primary", "md", "w-full")}>
          {pending ? t("saving") : t("submit")}
        </button>
      </form>
      <div className="mt-5">
        <Notice>{t("mfaNotice")}</Notice>
      </div>
    </AuthFrame>
  );
}
