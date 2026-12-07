import { defineRouting } from "next-intl/routing";

/**
 * Idiomas de la tienda pública.
 * Todas las rutas llevan prefijo de idioma: /es/... y /en/...
 */
export const routing = defineRouting({
  locales: ["es", "en"],
  defaultLocale: "es",
  localePrefix: "always",
});

export type Locale = (typeof routing.locales)[number];
