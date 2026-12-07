"use client";

import type { MouseEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";

type LocaleSwitcherProps = {
  /** "dark" para fondos claros, "light" para fondos oscuros */
  tone?: "dark" | "light";
};

export function LocaleSwitcher({ tone = "dark" }: LocaleSwitcherProps) {
  const t = useTranslations("LocaleSwitcher");
  const current = useLocale();
  const pathname = usePathname();
  const router = useRouter();

  // Conserva los parámetros (?service=, ?category=, ?q=) y el ancla al cambiar de idioma.
  function switchTo(event: MouseEvent<HTMLAnchorElement>, locale: Locale) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    const { search, hash } = window.location;
    router.replace(`${pathname}${search}${hash}`, { locale, scroll: false });
  }

  const frame =
    tone === "dark"
      ? "border-ocean-900/15 bg-white/60"
      : "border-white/25 bg-white/10";
  const active =
    tone === "dark" ? "bg-ocean-900 text-shell-50" : "bg-shell-50 text-ocean-950";
  const idle =
    tone === "dark"
      ? "text-ocean-900/70 hover:text-ocean-950"
      : "text-shell-50/80 hover:text-white";

  return (
    <nav
      aria-label={t("label")}
      className={`inline-flex rounded-full border p-0.5 text-xs font-semibold tracking-wide ${frame}`}
    >
      {routing.locales.map((locale) => (
        <Link
          key={locale}
          href={pathname}
          locale={locale}
          lang={locale}
          onClick={(event) => switchTo(event, locale)}
          aria-label={t(locale)}
          aria-current={locale === current ? "true" : undefined}
          className={`rounded-full px-3 py-1.5 uppercase transition-colors ${
            locale === current ? active : idle
          }`}
        >
          {locale}
        </Link>
      ))}
    </nav>
  );
}
