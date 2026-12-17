import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { getAdminDataSource } from "./lib/admin/data-source";
import { readSupabasePublicEnv } from "./lib/supabase/env";
import { refreshSupabaseSession } from "./lib/supabase/proxy";

const handleI18n = createMiddleware(routing);

/** /es/admin, /en/admin y sus subrutas. Captura el idioma y el resto de la ruta. */
const ADMIN_PATH = new RegExp(`^/(${routing.locales.join("|")})/admin(?:/(.*))?$`);
/** Rutas del portal accesibles sin sesión. */
const PUBLIC_ADMIN_PATHS = new Set(["login", "acceso"]);

/**
 * Proxy (antes "middleware" en Next.js < 16). Se ejecuta antes de cada página.
 *
 * - Tienda: solo resuelve el idioma (/ → /es o /en).
 * - Portal con ADMIN_DATA_SOURCE=supabase: renueva la sesión de Supabase y
 *   redirige al inicio de sesión si no hay sesión válida. Es una comprobación
 *   OPTIMISTA: el layout del portal vuelve a verificar identidad, cuenta
 *   activa, rol, permisos y MFA en el servidor, y RLS protege los datos.
 * - Portal demo: sin cambios (no usa Supabase).
 */
export default async function proxy(request: NextRequest) {
  const match = ADMIN_PATH.exec(request.nextUrl.pathname);
  if (!match || getAdminDataSource() !== "supabase") return handleI18n(request);

  const env = readSupabasePublicEnv();
  // Sin configuración, el layout del portal muestra el aviso correspondiente.
  if (!env) return handleI18n(request);

  const [, locale, rest = ""] = match;
  const section = rest.split("/")[0];
  const session = await refreshSupabaseSession(request, env);

  if (!session.userId && !PUBLIC_ADMIN_PATHS.has(section)) {
    const loginUrl = new URL(`/${locale}/admin/login`, request.url);
    return session.apply(NextResponse.redirect(loginUrl));
  }

  return session.apply(handleI18n(request));
}

export const config = {
  // Excluye API, archivos internos de Next.js y archivos con extensión.
  matcher: ["/((?!api|_next|_vercel|.*\\..*).*)"],
};
