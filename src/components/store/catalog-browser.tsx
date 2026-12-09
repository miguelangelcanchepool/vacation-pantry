"use client";

import { useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import type { Locale } from "@/i18n/routing";
import { HIGHLIGHTS, type Category, type Product } from "@/lib/catalog/types";
import { ProductCard } from "./product-card";
import { ProductPhoto } from "./product-photo";
import { useStoreContext } from "./store-context";
import { ProductRail } from "./product-rail";

type CatalogBrowserProps = {
  products: Product[];
  /** Todas las categorías visibles (principales y subcategorías). */
  categories: Category[];
  /** Slug de la categoría o subcategoría elegida. */
  initialCategory?: string | null;
  initialQuery?: string;
};

/** Quita acentos y mayúsculas para buscar "pina" y encontrar "Piña". */
const normalize = (text: string) =>
  text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Refleja búsqueda y categoría en la URL (enlaces compartibles, botón atrás). */
function syncUrl(category: string | null, query: string) {
  const params = new URLSearchParams(window.location.search);
  if (category) params.set("category", category);
  else params.delete("category");
  if (query.trim()) params.set("q", query.trim());
  else params.delete("q");
  const search = params.toString();
  window.history.replaceState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`);
}

/** Productos por categoría que se muestran en la vista general. */
const PREVIEW_PER_CATEGORY = 4;

/**
 * Tienda: buscador, categorías con fotografía, secciones comerciales y
 * catálogo por categoría. Todo es estado local (sin servidor).
 */
export function CatalogBrowser({
  products,
  categories,
  initialCategory = null,
  initialQuery = "",
}: CatalogBrowserProps) {
  const t = useTranslations("Catalog");
  const locale = useLocale() as Locale;
  const { demo } = useStoreContext();
  const [category, setCategory] = useState<string | null>(initialCategory);
  const [query, setQuery] = useState(initialQuery);
  const topRef = useRef<HTMLDivElement>(null);

  // Una categoría principal incluye los productos de sus subcategorías.
  const topCategories = useMemo(() => categories.filter((c) => c.parentId === null), [categories]);
  const idsUnder = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const c of categories) {
      const ids = new Set([c.id, ...categories.filter((child) => child.parentId === c.id).map((child) => child.id)]);
      map.set(c.slug, ids);
    }
    return map;
  }, [categories]);
  const countFor = (c: Category) => products.filter((p) => idsUnder.get(c.slug)?.has(p.categoryId)).length;
  const shownTop = topCategories.filter((c) => countFor(c) > 0);

  const isFiltering = category !== null || normalize(query) !== "";
  const activeCategory = categories.find((c) => c.slug === category) ?? null;
  const activeTop = activeCategory?.parentId ? (categories.find((c) => c.id === activeCategory.parentId) ?? null) : activeCategory;
  const subcategories = activeTop ? categories.filter((c) => c.parentId === activeTop.id && countFor(c) > 0) : [];

  const visible = useMemo(() => {
    const q = normalize(query);
    const allowed = category ? idsUnder.get(category) : null;
    return products.filter((p) => {
      if (allowed && !allowed.has(p.categoryId)) return false;
      if (!q) return true;
      return [p.name.es, p.name.en, p.brand ?? "", p.description[locale]].some((text) => normalize(text).includes(q));
    });
  }, [products, category, query, locale, idsUnder]);

  function selectCategory(next: string | null) {
    setCategory(next);
    syncUrl(next, query);
    // Si el usuario eligió la categoría desde más abajo, lo regresamos a los resultados.
    const top = topRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function changeQuery(next: string) {
    setQuery(next);
    syncUrl(category, next);
  }

  function clearFilters() {
    setCategory(null);
    setQuery("");
    syncUrl(null, "");
  }

  return (
    <div ref={topRef} className="scroll-mt-40">
      {/* Buscador */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div role="search" className="relative w-full sm:max-w-md">
          <label htmlFor="catalog-search" className="sr-only">
            {t("searchLabel")}
          </label>
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-ocean-900/50"
          >
            <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M16 16l4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <input
            id="catalog-search"
            type="search"
            value={query}
            onChange={(e) => changeQuery(e.target.value)}
            placeholder={t("searchPlaceholder")}
            className="w-full rounded-full border border-ocean-900/15 bg-white py-3.5 pl-11 pr-4 text-sm shadow-sm shadow-ocean-950/5 outline-none transition focus:border-lagoon-500 focus:ring-2 focus:ring-lagoon-300/50"
          />
        </div>
        <p aria-live="polite" className="text-sm text-ocean-900/60">
          {isFiltering ? t("results", { count: visible.length }) : t("totalProducts", { count: products.length })}
        </p>
      </div>

      {/* Categorías con fotografía */}
      <nav aria-label={t("categoriesLabel")} className="no-scrollbar -mx-5 mt-6 overflow-x-auto px-5 sm:mx-0 sm:px-0">
        <ul className="flex gap-3 pb-2 lg:grid lg:grid-cols-10 lg:gap-3">
          <li className="shrink-0">
            <CategoryTile active={category === null} label={t("all")} onClick={() => selectCategory(null)}>
              <span className="grid size-full place-items-center bg-ocean-900 text-shell-50">
                <svg viewBox="0 0 24 24" aria-hidden="true" className="size-7">
                  <path
                    d="M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v6H4zM14 15h6v6h-6z"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
            </CategoryTile>
          </li>
          {shownTop.map((c) => (
            <li key={c.id} className="shrink-0">
              <CategoryTile active={activeTop?.id === c.id} label={c.name[locale]} onClick={() => selectCategory(c.slug)}>
                <ProductPhoto src={c.image} alt="" fallbackLabel={c.name[locale]} sizes="96px" />
              </CategoryTile>
            </li>
          ))}
        </ul>
      </nav>

      {subcategories.length > 0 && activeTop && (
        <nav aria-label={t("subcategoriesLabel")} className="mt-4 flex flex-wrap gap-2">
          {[activeTop, ...subcategories].map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={category === c.slug}
              onClick={() => selectCategory(c.slug)}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                category === c.slug ? "border-ocean-900 bg-ocean-900 text-shell-50" : "border-ocean-900/15 bg-white text-ocean-900/75 hover:text-ocean-950"
              }`}
            >
              {c.id === activeTop.id ? t("allIn", { name: c.name[locale] }) : c.name[locale]}
            </button>
          ))}
        </nav>
      )}

      {isFiltering ? (
        <section aria-labelledby="results-title" className="mt-10">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="results-title" className="font-display text-2xl font-medium tracking-tight sm:text-3xl">
                {activeCategory ? activeCategory.name[locale] : t("searchResults", { query: query.trim() })}
              </h2>
              {activeCategory && (
                <p className="mt-1 text-sm text-ocean-900/65">{activeCategory.description[locale]}</p>
              )}
            </div>
            <button
              type="button"
              onClick={clearFilters}
              className="text-sm font-semibold text-lagoon-600 underline-offset-4 hover:underline"
            >
              {t("clearFilters")}
            </button>
          </div>

          {visible.length > 0 ? (
            <ul className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 xl:grid-cols-4">
              {visible.map((product, index) => (
                <li key={product.id} className="flex">
                  <ProductCard product={product} eager={index < 4} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-8 rounded-2xl bg-white p-10 text-center ring-1 ring-ocean-900/10">
              <p className="font-medium text-ocean-950">{t("noResults")}</p>
              <button
                type="button"
                onClick={clearFilters}
                className="mt-4 text-sm font-semibold text-lagoon-600 underline underline-offset-4"
              >
                {t("clearFilters")}
              </button>
            </div>
          )}
        </section>
      ) : (
        <div className="mt-12 space-y-14 sm:space-y-20">
          {HIGHLIGHTS.map((highlight, index) => (
            <ProductRail
              key={highlight}
              id={`rail-${highlight}`}
              eyebrow={t(`sections.${highlight}.eyebrow`)}
              title={t(`sections.${highlight}.title`)}
              note={demo ? t("demoSelection") : undefined}
              products={products.filter((p) => p.highlights.includes(highlight))}
              eager={index === 0}
            />
          ))}

          <section aria-labelledby="by-category-title">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-lagoon-600">{t("aisleEyebrow")}</p>
            <h2 id="by-category-title" className="mt-1 font-display text-2xl font-medium tracking-tight sm:text-3xl">
              {t("aisleTitle")}
            </h2>
            <div className="mt-8 space-y-12">
              {shownTop.map((c) => {
                const inCategory = products.filter((p) => idsUnder.get(c.slug)?.has(p.categoryId));
                if (inCategory.length === 0) return null;
                return (
                  <section key={c.id} aria-labelledby={`aisle-${c.id}`}>
                    <div className="flex items-end justify-between gap-4 border-b border-ocean-900/10 pb-3">
                      <div className="flex items-center gap-3">
                        <span className="relative size-10 shrink-0 overflow-hidden rounded-full bg-shell-100">
                          <ProductPhoto src={c.image} alt="" fallbackLabel={c.name[locale]} sizes="40px" />
                        </span>
                        <h3 id={`aisle-${c.id}`} className="text-lg font-semibold text-ocean-950">
                          {c.name[locale]}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => selectCategory(c.slug)}
                        className="shrink-0 text-sm font-semibold text-lagoon-600 underline-offset-4 hover:underline"
                      >
                        {t("seeAll", { count: inCategory.length })}
                      </button>
                    </div>
                    <ul className="mt-5 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 xl:grid-cols-4">
                      {inCategory.slice(0, PREVIEW_PER_CATEGORY).map((product, index) => (
                        <li
                          key={product.id}
                          className={`flex ${index === 3 ? "md:hidden xl:flex" : ""}`}
                        >
                          <ProductCard product={product} />
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function CategoryTile({
  active,
  label,
  onClick,
  children,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className="group flex w-20 flex-col items-center gap-2 text-center sm:w-24 lg:w-full"
    >
      <span
        className={`relative block aspect-square w-full overflow-hidden rounded-2xl ring-2 transition ${
          active ? "ring-lagoon-500 ring-offset-2 ring-offset-shell-50" : "ring-transparent group-hover:ring-ocean-900/15"
        }`}
      >
        {children}
      </span>
      <span
        className={`text-[11px] leading-tight font-medium sm:text-xs ${
          active ? "text-ocean-950" : "text-ocean-900/70 group-hover:text-ocean-950"
        }`}
      >
        {label}
      </span>
    </button>
  );
}

/** Variante que lee ?category= y ?q= de la URL. Debe ir dentro de <Suspense>. */
export function CatalogBrowserFromUrl(props: Omit<CatalogBrowserProps, "initialCategory" | "initialQuery">) {
  const params = useSearchParams();
  const rawCategory = params.get("category");
  const initialCategory = props.categories.some((c) => c.slug === rawCategory) ? rawCategory : null;
  const initialQuery = params.get("q") ?? "";
  // Sin `key`: replaceState actualiza los parámetros en cada tecla y
  // remontar el componente haría perder el foco del buscador.
  return <CatalogBrowser {...props} initialCategory={initialCategory} initialQuery={initialQuery} />;
}
