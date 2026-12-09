import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { CartLink } from "@/components/cart/cart-link";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { CurrencySwitcher } from "@/components/store/currency-switcher";
import { Link } from "@/i18n/navigation";
import { MobileMenu } from "./mobile-menu";
import { navItems } from "./nav-links";

export async function SiteHeader() {
  const t = await getTranslations("Header");
  const links = navItems.map((item) => ({ href: item.href, label: t(item.key) }));
  const cta = { href: "/tienda", label: t("cta") };

  return (
    <header className="sticky top-0 z-50 border-b border-ocean-900/10 bg-shell-50/85 backdrop-blur-md">
      <div className="relative mx-auto flex h-16 max-w-7xl items-center justify-between gap-6 px-5 sm:px-8">
        <Link href="/" aria-label={t("home")} className="shrink-0">
          <Logo />
        </Link>

        <nav aria-label={t("nav")} className="hidden md:block">
          <ul className="flex items-center gap-8 text-sm font-medium text-ocean-900/80">
            {links.map((link) => (
              <li key={link.href}>
                <a href={link.href} className="transition-colors hover:text-lagoon-600">
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-2 sm:gap-3">
          <div className="hidden items-center gap-2 md:flex">
            <CurrencySwitcher />
            <LocaleSwitcher />
          </div>
          <CartLink />
          <Link
            href={cta.href}
            className="hidden rounded-full bg-ocean-900 px-5 py-2.5 text-sm font-semibold text-shell-50 transition-colors hover:bg-ocean-800 lg:inline-block"
          >
            {cta.label}
          </Link>
          <MobileMenu menuLabel={t("menu")} links={links} cta={cta}>
            <div className="flex items-center gap-2">
              <CurrencySwitcher />
              <LocaleSwitcher />
            </div>
          </MobileMenu>
        </div>
      </div>
    </header>
  );
}
