import { Suspense } from "react";
import { getLocale } from "next-intl/server";
import { AccessIssue } from "@/components/admin/auth/access-issue";
import { AuthLoading } from "@/components/admin/auth/auth-loading";
import { RealPortalHome } from "@/components/admin/auth/real-portal-home";
import { AdminRuntimeProvider } from "@/components/admin/runtime";
import { AdminShell } from "@/components/admin/shell/admin-shell";
import { redirect } from "@/i18n/navigation";
import { getAdminDataSource } from "@/lib/admin/data-source";
import { getAdminContext } from "@/lib/admin/session";

/**
 * Pantallas del portal con navegación lateral y encabezado.
 *
 * - Demo: el portal de siempre (rol simulado, datos ficticios).
 * - Supabase: antes de mostrar nada se verifican en el SERVIDOR la identidad
 *   (JWT), la cuenta activa, el rol, los permisos y MFA (aal2). El proxy solo
 *   hace una comprobación optimista.
 */
export default function PortalLayout({ children }: LayoutProps<"/[locale]/admin">) {
  if (getAdminDataSource() === "supabase") {
    return (
      <Suspense fallback={<AuthLoading />}>
        <RealPortal />
      </Suspense>
    );
  }
  return <AdminShell>{children}</AdminShell>;
}

/**
 * Portal real. En la Fase 1 los módulos aún no están conectados a la base:
 * se muestra la sesión verificada en lugar de las pantallas de demostración
 * (que nunca se renderizan en este modo).
 */
async function RealPortal() {
  const context = await getAdminContext();
  const locale = await getLocale();

  switch (context.status) {
    case "unauthenticated":
      return redirect({ href: "/admin/login", locale });
    case "mfa_required":
      return redirect({ href: "/admin/mfa", locale });
    case "not_admin":
      return <AccessIssue kind="notAdmin" signedIn />;
    case "unavailable":
      return <AccessIssue kind="unavailable" signedIn />;
    case "not_configured":
      return <AccessIssue kind="notConfigured" signedIn={false} />;
    case "ok": {
      const { fullName, email, role, permissions } = context.account;
      return (
        <AdminRuntimeProvider value={{ mode: "supabase", account: { fullName, email, role, permissions } }}>
          <AdminShell>
            <RealPortalHome />
          </AdminShell>
        </AdminRuntimeProvider>
      );
    }
  }
}
