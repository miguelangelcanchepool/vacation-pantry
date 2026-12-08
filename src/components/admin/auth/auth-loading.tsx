"use client";

import { useTranslations } from "next-intl";

/** Espera mientras el servidor verifica la sesión (sin datos del portal). */
export function AuthLoading() {
  const t = useTranslations("Admin.auth");
  return (
    <div role="status" className="flex min-h-dvh items-center justify-center bg-shell-100 px-5 text-sm text-ocean-900/65">
      {t("loading")}
    </div>
  );
}
