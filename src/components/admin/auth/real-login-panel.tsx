"use client";

import { useActionState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { buttonClasses } from "@/components/admin/ui/button";
import { TextField } from "@/components/admin/ui/form";
import { Notice } from "@/components/admin/ui/layout";
import { signInAction, type AuthFormState } from "@/lib/admin/auth-actions";
import { AuthError, AuthFrame } from "./auth-frame";

const INITIAL: AuthFormState = { error: null };

/** Inicio de sesión real con Supabase Auth (ADMIN_DATA_SOURCE=supabase). */
export function RealLoginPanel() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const [state, action, pending] = useActionState(signInAction, INITIAL);
  const message = state.error ? t(`auth.errors.${state.error}`) : null;

  return (
    <AuthFrame title={t("login.title")} subtitle={t("login.subtitle")}>
      <form action={action} aria-describedby="login-error" className="space-y-4" noValidate>
        <input type="hidden" name="locale" value={locale} />
        <TextField label={t("login.email")} name="email" type="email" autoComplete="username" required maxLength={254} />
        <TextField
          label={t("login.password")}
          name="password"
          type="password"
          autoComplete="current-password"
          required
          maxLength={512}
        />
        <AuthError id="login-error" message={message} />
        <button type="submit" disabled={pending} className={buttonClasses("primary", "md", "w-full")}>
          {pending ? t("auth.signingIn") : t("login.submit")}
        </button>
      </form>
      <div className="mt-5">
        <Notice>{t("auth.realNotice")}</Notice>
      </div>
    </AuthFrame>
  );
}
