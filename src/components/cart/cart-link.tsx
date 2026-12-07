"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useCartCount } from "./use-cart";

/** Botón del carrito con indicador de artículos. */
export function CartLink({ tone = "dark" }: { tone?: "dark" | "light" }) {
  const t = useTranslations("Store");
  const count = useCartCount() ?? 0;

  return (
    <Link
      href="/carrito"
      aria-label={t("cartLabel", { count })}
      className={`relative grid size-10 place-items-center rounded-full border transition-colors ${
        tone === "dark"
          ? "border-ocean-900/15 bg-white/60 text-ocean-950 hover:bg-white"
          : "border-white/25 bg-white/10 text-shell-50 hover:bg-white/20"
      }`}
    >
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
      {count > 0 && (
        <span
          aria-hidden="true"
          className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-mango-400 px-1 text-[11px] font-bold leading-5 text-ocean-950"
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
