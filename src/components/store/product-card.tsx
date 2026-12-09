"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { Product } from "@/lib/catalog/types";
import { AddToCart } from "./add-to-cart";
import { PriceTag } from "./price-tag";
import { ProductPhoto } from "./product-photo";

type ProductCardProps = {
  product: Product;
  /** Carga inmediata para las primeras tarjetas (visibles sin desplazarse). */
  eager?: boolean;
};

export const productHref = (product: Pick<Product, "slug">) => `/tienda/${product.slug}`;

export function ProductCard({ product, eager = false }: ProductCardProps) {
  const locale = useLocale() as Locale;
  const t = useTranslations("Store");
  const name = product.name[locale];
  const href = productHref(product);
  const isBestSeller = product.highlights.includes("bestSeller");
  const unavailable = product.availability !== "available";

  return (
    <article className="group flex w-full flex-col overflow-hidden rounded-2xl bg-white ring-1 ring-ocean-900/10 transition-shadow hover:shadow-lg hover:shadow-ocean-950/5">
      <Link href={href} tabIndex={-1} aria-hidden="true" className="relative block aspect-square overflow-hidden bg-shell-100">
        <ProductPhoto
          src={product.image}
          alt={product.imageAlt?.[locale] ?? name}
          fallbackLabel={name}
          eager={eager}
          sizes="(min-width: 1280px) 280px, (min-width: 768px) 30vw, 50vw"
          className={`object-cover transition-transform duration-500 group-hover:scale-105 ${unavailable ? "opacity-60 grayscale" : ""}`}
        />
        {unavailable ? (
          <span className="absolute left-2.5 top-2.5 rounded-full bg-ocean-950/85 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-shell-50">
            {t("unavailable")}
          </span>
        ) : (
          isBestSeller && (
            <span className="absolute left-2.5 top-2.5 rounded-full bg-shell-50/95 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-ocean-950 shadow-sm">
              {t("bestSellerBadge")}
            </span>
          )
        )}
      </Link>
      <div className="flex flex-1 flex-col p-3 sm:p-4">
        <p className="text-[11px] font-medium uppercase tracking-wider text-ocean-900/50">
          {product.unit[locale]}
          {product.brand && <span className="normal-case tracking-normal"> · {product.brand}</span>}
        </p>
        <h3 className="mt-1 text-sm font-semibold leading-snug text-ocean-950 sm:text-base">
          <Link href={href} className="hover:text-lagoon-600">
            {name}
          </Link>
        </h3>
        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ocean-900/65 sm:text-sm">{product.description[locale]}</p>
        <div className="mt-auto pt-3">
          <PriceTag cents={product.priceCents} compareAtCents={product.compareAtPriceCents} />
          <div className="mt-3">
            <AddToCart product={product} />
          </div>
        </div>
      </div>
    </article>
  );
}
