"use client";

import { useRef } from "react";
import { useTranslations } from "next-intl";
import type { Product } from "@/lib/catalog/types";
import { ProductCard } from "./product-card";

type ProductRailProps = {
  id: string;
  eyebrow?: string;
  title: string;
  note?: string;
  products: Product[];
  eager?: boolean;
};

/** Fila horizontal de productos (Best Sellers, Recommended…). Se desliza en móvil; flechas en escritorio. */
export function ProductRail({ id, eyebrow, title, note, products, eager = false }: ProductRailProps) {
  const t = useTranslations("Catalog");
  const listRef = useRef<HTMLUListElement>(null);

  if (products.length === 0) return null;

  function scroll(direction: 1 | -1) {
    const list = listRef.current;
    if (!list) return;
    list.scrollBy({ left: direction * list.clientWidth * 0.9, behavior: "smooth" });
  }

  const arrow =
    "grid size-10 place-items-center rounded-full border border-ocean-900/15 bg-white text-ocean-950 transition-colors hover:bg-shell-100";

  return (
    <section aria-labelledby={id}>
      <div className="flex items-end justify-between gap-6">
        <div>
          {eyebrow && (
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-lagoon-600">{eyebrow}</p>
          )}
          <h2 id={id} className="mt-1 font-display text-2xl font-medium tracking-tight sm:text-3xl">
            {title}
          </h2>
          {note && <p className="mt-1 text-xs text-ocean-900/55">{note}</p>}
        </div>
        <div className="hidden shrink-0 gap-2 sm:flex">
          <button type="button" onClick={() => scroll(-1)} aria-label={t("previous")} className={arrow}>
            <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4">
              <path d="M12.5 4.5L7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button type="button" onClick={() => scroll(1)} aria-label={t("next")} className={arrow}>
            <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4">
              <path d="M7.5 4.5L13 10l-5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>
      <ul
        ref={listRef}
        className="no-scrollbar -mx-5 mt-5 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-5 px-5 pb-2 sm:mx-0 sm:gap-5 sm:scroll-px-0 sm:px-0"
      >
        {products.map((product, index) => (
          <li key={product.id} className="flex w-[46%] shrink-0 snap-start sm:w-[31%] lg:w-[23%]">
            <ProductCard product={product} eager={eager && index < 4} />
          </li>
        ))}
      </ul>
    </section>
  );
}
