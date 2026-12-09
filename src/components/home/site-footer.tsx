import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Link } from "@/i18n/navigation";
import { isStoreDemo } from "@/lib/store/data-source";
import { sectionIds } from "./nav-links";

export async function SiteFooter() {
  const t = await getTranslations("Footer");
  const header = await getTranslations("Header");
  const store = await getTranslations("Store");

  // Rutas absolutas ("/#…") para que funcionen también desde las páginas de la tienda.
  const columns = [
    {
      title: t("shopTitle"),
      links: [
        { href: "/tienda", label: store("shop") },
        { href: "/carrito", label: store("myPantry") },
        { href: "/checkout", label: t("checkout") },
      ],
    },
    {
      title: t("exploreTitle"),
      links: [
        { href: `/#${sectionIds.categories}`, label: header("categories") },
        { href: `/#${sectionIds.bestSellers}`, label: header("bestSellers") },
        { href: `/#${sectionIds.howItWorks}`, label: header("howItWorks") },
        { href: `/#${sectionIds.benefits}`, label: header("benefits") },
      ],
    },
  ];

  return (
    <footer className="bg-ocean-950 text-shell-50">
      <div className="mx-auto max-w-7xl px-5 pb-10 pt-16 sm:px-8">
        <div className="grid gap-12 md:grid-cols-[2fr_1fr_1fr_1fr]">
          <div className="max-w-sm">
            <Logo tone="light" />
            <p className="mt-5 text-sm leading-relaxed text-shell-50/70">{t("tagline")}</p>
          </div>

          {columns.map((column) => (
            <div key={column.title}>
              <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-lagoon-300">
                {column.title}
              </h2>
              <ul className="mt-4 space-y-3 text-sm">
                {column.links.map((link) => (
                  <li key={link.label}>
                    <Link
                      href={link.href}
                      className="text-shell-50/75 transition-colors hover:text-white"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <div>
            <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-lagoon-300">
              {t("languageTitle")}
            </h2>
            <div className="mt-4">
              <Suspense fallback={<span aria-hidden="true" className="inline-block h-8 w-[5.25rem]" />}>
                <LocaleSwitcher tone="light" />
              </Suspense>
            </div>
          </div>
        </div>

        <div className="mt-14 flex flex-col gap-3 border-t border-white/10 pt-6 text-xs text-shell-50/55 sm:flex-row sm:items-center sm:justify-between">
          <p>© {t("rights")}</p>
          <p>
            {/* El aviso de demostración solo aplica al catálogo ficticio. */}
            {isStoreDemo() ? `${t("notice")} · ${t("photos")}` : t("photos")}
          </p>
        </div>

        {/* Firma de autor: el texto se mantiene en español en ambos idiomas. */}
        <p lang="es" className="mt-8 text-center font-display text-sm italic tracking-wide text-shell-50/60">
          Hecho con amor por <span className="font-medium not-italic text-shell-50/85">NomiTech</span>{" "}
          <span className="not-italic text-shell-50">
            ❤️
          </span>
        </p>
      </div>
    </footer>
  );
}
