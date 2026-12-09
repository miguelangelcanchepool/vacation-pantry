import { Suspense, type ReactNode } from "react";
import { getLocale } from "next-intl/server";
import { AccessIssue } from "@/components/admin/auth/access-issue";
import { AuthLoading } from "@/components/admin/auth/auth-loading";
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
        <RealPortal>{children}</RealPortal>
      </Suspense>
    );
  }
  return <AdminShell>{children}</AdminShell>;
}

/**
 * Portal real. Los módulos conectados (dashboard, tienda, perfiles fiscales y
 * tipo de cambio) leen Supabase con la sesión del usuario y RLS; el resto
 * muestra "pendiente de conexión" (ver `lib/admin/connection`).
 */
async function RealPortal({ children }: { children: ReactNode }) {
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
          <AdminShell>{children}</AdminShell>
        </AdminRuntimeProvider>
      );
    }
  }
}
