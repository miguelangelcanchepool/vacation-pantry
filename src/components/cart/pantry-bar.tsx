"use client";

import { useTranslations } from "next-intl";
import { usePrice, useStoreContext } from "@/components/store/store-context";
import { Link, usePathname } from "@/i18n/navigation";
import { itemCount, subtotalCents, useResolvedCart } from "./use-cart";

/**
 * Resumen flotante de la despensa mientras se compra: artículos y subtotal,
 * con acceso directo al carrito. No aparece en el carrito ni en el checkout,
 * donde ya está el resumen completo.
 */
export function PantryBar() {
  const t = useTranslations("Store");
  const pathname = usePathname();
  const cart = useResolvedCart();
  const price = usePrice();
  const { demo } = useStoreContext();

  const hidden = pathname.startsWith("/carrito") || pathname.startsWith("/checkout") || pathname.startsWith("/pedido");
  const lines = cart?.lines ?? [];
  if (hidden || lines.length === 0) return null;

  const count = itemCount(lines);

  return (
    <>
      {/* Reserva espacio al final (con el color del pie) para que la barra no tape la firma ni los avisos. */}
      <div aria-hidden="true" className="h-24 bg-ocean-950" />
      <div className="fixed inset-x-0 bottom-0 z-40 px-3 pb-3 sm:px-6 sm:pb-5">
        <Link
          href="/carrito"
          className="mx-auto flex max-w-xl items-center gap-4 rounded-full bg-ocean-900 py-2.5 pl-3 pr-2.5 text-shell-50 shadow-xl shadow-ocean-950/25 ring-1 ring-white/10 transition-colors hover:bg-ocean-800"
        >
          <span className="relative grid size-10 shrink-0 place-items-center rounded-full bg-white/10">
            <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
              <path
                d="M5 7h14l-1.2 10.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8L5 7zM9 10V6a3 3 0 0 1 6 0v4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-mango-400 px-1 text-[11px] font-bold leading-5 text-ocean-950">
              {count > 99 ? "99+" : count}
            </span>
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block text-sm font-semibold">{t("pantryBarTitle")}</span>
            <span className="block truncate text-xs text-shell-50/70">
              {t("pantryBarItems", { count })} · {price(subtotalCents(lines)).text}
              {demo && <span className="uppercase"> {t("demoPrice")}</span>}
            </span>
          </span>
          <span className="shrink-0 rounded-full bg-lagoon-500 px-4 py-2.5 text-xs font-semibold text-ocean-950 sm:px-5 sm:text-sm">
            {t("pantryBarCta")}
          </span>
        </Link>
      </div>
    </>
  );
}
