import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

/**
 * Proxy (antes "middleware" en Next.js < 16).
 * Etapa 0: solo resuelve el idioma (/ → /es o /en según el navegador).
 * En etapas posteriores aquí se agregarán la sesión de Supabase y la
 * protección optimista de /admin (la seguridad real vive en RLS).
 */
export default createMiddleware(routing);

export const config = {
  // Excluye API, archivos internos de Next.js y archivos con extensión.
  matcher: ["/((?!api|_next|_vercel|.*\\..*).*)"],
};
