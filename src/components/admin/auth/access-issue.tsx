"use client";

import { useTranslations } from "next-intl";
import { Notice } from "@/components/admin/ui/layout";
import { AuthFrame } from "./auth-frame";
import { SignOutButton } from "./sign-out-button";

export type AccessIssueKind = "notAdmin" | "unavailable" | "notConfigured";

/**
 * Pantalla para una sesión que no puede entrar al portal: cuenta no
 * registrada o desactivada, base de datos no disponible o Supabase sin
 * configurar. No muestra ningún dato del portal.
 */
export function AccessIssue({ kind, signedIn }: { kind: AccessIssueKind; signedIn: boolean }) {
  const t = useTranslations("Admin.auth");
  const title = t(`issue.${kind}Title`);
  const text = kind === "notConfigured" ? t("issue.notConfiguredText") : t(`errors.${kind}`);

  return (
    <AuthFrame title={title}>
      <div className="space-y-5">
        <Notice tone="warning">{text}</Notice>
        {signedIn && <SignOutButton className="w-full" />}
      </div>
    </AuthFrame>
  );
}
