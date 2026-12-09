/**
 * Tipos del catálogo público (tienda). Reflejan las vistas y tablas públicas
 * de V2 (categories, public_catalog_products, product_highlights): nunca
 * incluyen costos ni perfil fiscal.
 *
 * Vacation Pantry es un supermercado digital: solo se venden productos
 * individuales; cada presentación comercial es un producto independiente.
 */
import type { Locale } from "@/i18n/routing";

/** Texto en los dos idiomas de la tienda (columnas *_es / *_en). */
export type Localized = Record<Locale, string>;

/** Categoría (`parentId` nulo) o subcategoría. Dos niveles como máximo. */
export type Category = {
  id: string;
  slug: string;
  parentId: string | null;
  name: Localized;
  description: Localized;
  /** URL absoluta de la foto, o `null` si no tiene. */
  image: string | null;
  sortOrder: number;
};

/**
 * Secciones comerciales de la tienda (V2 product_highlights).
 */
export const HIGHLIGHTS = ["bestSeller", "recommended", "popular", "featured"] as const;

export type Highlight = (typeof HIGHLIGHTS)[number];

/** `discontinued` nunca llega a la tienda (lo filtra la vista pública). */
export type PublicAvailability = "available" | "unavailable";

export type Product = {
  id: string;
  slug: string;
  /** Categoría o subcategoría a la que pertenece. */
  categoryId: string;
  brand: string | null;
  name: Localized;
  description: Localized;
  /** Presentación: "1 kg", "12 piezas"… */
  unit: Localized;
  /** Precio final al público en centavos MXN (IVA incluido cuando aplica). */
  priceCents: number;
  /** Precio anterior (tachado), mayor que el precio. */
  compareAtPriceCents: number | null;
  availability: PublicAvailability;
  /** Máximo por pedido (además del límite general de 99). */
  maxPerOrder: number | null;
  /** URL absoluta de la foto principal, o `null`. */
  image: string | null;
  imageAlt: Localized | null;
  highlights: Highlight[];
};

/** Datos públicos de la tienda (vistas public_store_settings y current_exchange_rate). */
export type StorePublicSettings = {
  timezone: string;
  minLeadHours: number;
  deliveryFeeCents: number;
  /** MXN por 1 USD vigente, o `null` si no hay tipo de cambio. */
  mxnPerUsd: number | null;
};
