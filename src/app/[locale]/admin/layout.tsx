import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { isAdminPortalEnabled } from "@/lib/admin/demo-guard";
import { getAdminMessages, getAdminTranslator } from "@/lib/admin/i18n";

/**
 * Raíz del portal administrativo (/es/admin, /en/admin).
 *
 * - Disponible solo si hay una fuente de datos válida (ver
 *   src/lib/admin/data-source.ts): demo en desarrollo, o Supabase con
 *   ADMIN_DATA_SOURCE=supabase. En cualquier otro caso responde 404.
 * - Nunca se indexa en buscadores.
 * - Entrega a los componentes de cliente los textos del portal ("Admin") sin
 *   mezclarlos con los de la tienda.
 */
export async function generateMetadata(): Promise<Metadata> {
  // Sin portal habilitado no se revela ni el título del portal en la página 404.
  if (!isAdminPortalEnabled()) return { robots: { index: false, follow: false } };
  const t = await getAdminTranslator();
  return {
    title: t("meta.title"),
    robots: { index: false, follow: false, nocache: true },
  };
}

export default async function AdminRootLayout({ children, params }: LayoutProps<"/[locale]/admin">) {
  if (!isAdminPortalEnabled()) notFound();

  const { locale } = await params;
  const storeMessages = await getMessages();

  return (
    <NextIntlClientProvider
      locale={locale}
      messages={{ Admin: getAdminMessages(locale), LocaleSwitcher: storeMessages.LocaleSwitcher }}
    >
      {children}
    </NextIntlClientProvider>
  );
}
