import "server-only";
import { createTranslator } from "next-intl";
import { getLocale } from "next-intl/server";
import en from "@/i18n/messages/admin/en.json";
import es from "@/i18n/messages/admin/es.json";

/**
 * Textos del portal administrativo.
 *
 * Viven en archivos propios (src/i18n/messages/admin) para no mezclarlos con
 * los de la tienda pública: no se cargan en las páginas de la tienda ni se
 * modifica src/i18n/request.ts. El layout del portal los entrega a los
 * componentes de cliente con su propio NextIntlClientProvider (namespace "Admin").
 */
export type AdminMessages = typeof es;

const adminMessages: Record<string, AdminMessages> = { es, en };

export function getAdminMessages(locale: string): AdminMessages {
  return adminMessages[locale] ?? es;
}

/** Traductor para componentes de servidor del portal (equivale a getTranslations("Admin")). */
export async function getAdminTranslator() {
  const locale = await getLocale();
  return createTranslator({
    locale,
    messages: { Admin: getAdminMessages(locale) },
    namespace: "Admin",
  });
}
