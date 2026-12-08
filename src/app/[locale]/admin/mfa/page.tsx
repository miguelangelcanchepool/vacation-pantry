import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";
import { AccessIssue } from "@/components/admin/auth/access-issue";
import { AuthLoading } from "@/components/admin/auth/auth-loading";
import { MfaPanel } from "@/components/admin/auth/mfa-panel";
import { redirect } from "@/i18n/navigation";
import { getAdminDataSource } from "@/lib/admin/data-source";
import { getAdminContext, getTotpMode } from "@/lib/admin/session";

/**
 * Sin validación de navegación instantánea: la página depende de la sesión
 * (nunca es instantánea) y en modo demo responde 404 a propósito.
 */
export const instant = false;

/** Segundo paso del acceso (TOTP). Solo existe en modo Supabase. */
export default function AdminMfaPage() {
  if (getAdminDataSource() !== "supabase") notFound();
  return (
    <Suspense fallback={<AuthLoading />}>
      <MfaGate />
    </Suspense>
  );
}

async function MfaGate() {
  const context = await getAdminContext();
  const locale = await getLocale();

  switch (context.status) {
    case "unauthenticated":
      return redirect({ href: "/admin/login", locale });
    case "ok":
      return redirect({ href: "/admin", locale });
    case "not_admin":
      return <AccessIssue kind="notAdmin" signedIn />;
    case "unavailable":
      return <AccessIssue kind="unavailable" signedIn />;
    case "not_configured":
      return <AccessIssue kind="notConfigured" signedIn={false} />;
    case "mfa_required": {
      const mode = await getTotpMode();
      if (!mode) return <AccessIssue kind="unavailable" signedIn />;
      return <MfaPanel mode={mode} email={context.account.email} />;
    }
  }
}
