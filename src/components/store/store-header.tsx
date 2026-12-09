import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { CartLink } from "@/components/cart/cart-link";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Link } from "@/i18n/navigation";
import { CurrencySwitcher } from "./currency-switcher";
import { StoreNav, StoreNavLinks } from "./store-nav";

export async function StoreHeader() {
  const t = await getTranslations("Store");
  const header = await getTranslations("Header");

  const links = [
    { href: "/tienda", label: t("shop") },
    { href: "/carrito", label: t("myPantry") },
    { href: "/#how-it-works", label: header("howItWorks") },
  ];

  return (
    <header className="sticky top-0 z-50 border-b border-ocean-900/10 bg-shell-50/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
        <Link href="/" aria-label={header("home")} className="shrink-0">
          <Logo />
        </Link>
        {/* Lo que depende de la URL va en Suspense para no bloquear el prerender de rutas dinámicas. */}
        <Suspense fallback={<StoreNavLinks links={links} label={t("navLabel")} className="hidden md:flex" />}>
          <StoreNav links={links} label={t("navLabel")} className="hidden md:flex" />
        </Suspense>
        <div className="flex items-center gap-2.5">
          <CurrencySwitcher />
          <Suspense fallback={<span aria-hidden="true" className="inline-block h-8 w-[5.25rem]" />}>
            <LocaleSwitcher />
          </Suspense>
          <CartLink />
        </div>
      </div>
      {/* En móvil, la navegación de la tienda queda siempre visible debajo */}
      <Suspense fallback={<StoreNavLinks links={links} label={t("navLabel")} className="no-scrollbar flex overflow-x-auto border-t border-ocean-900/10 px-5 py-2 md:hidden" />}>
        <StoreNav
          links={links}
          label={t("navLabel")}
          className="no-scrollbar flex overflow-x-auto border-t border-ocean-900/10 px-5 py-2 md:hidden"
        />
      </Suspense>
    </header>
  );
}
