/**
 * Tipos del catálogo. Reflejan (simplificado) el diseño de base de datos
 * aprobado, para que sustituir los datos de demostración por Supabase no
 * cambie los componentes.
 *
 * Vacation Pantry es un supermercado digital: solo se venden productos
 * individuales (no hay paquetes, combos ni despensas prediseñadas).
 */
import type { Locale } from "@/i18n/routing";

/** Texto en los dos idiomas de la tienda (columnas *_es / *_en). */
export type Localized = Record<Locale, string>;

export const CATEGORY_IDS = [
  "produce",
  "dairy",
  "bakery",
  "meat",
  "snacks",
  "beverages",
  "pantry",
  "cleaning",
  "personal",
] as const;

export type CategoryId = (typeof CATEGORY_IDS)[number];

export type Category = {
  id: CategoryId;
  name: Localized;
  description: Localized;
  image: string;
};

/**
 * Secciones comerciales de la tienda. En la demostración se asignan a mano;
 * con datos reales saldrán de ventas o de una selección editorial.
 */
export const HIGHLIGHTS = ["bestSeller", "recommended", "popular", "featured"] as const;

export type Highlight = (typeof HIGHLIGHTS)[number];

export type Product = {
  id: string;
  slug: string;
  categoryId: CategoryId;
  name: Localized;
  description: Localized;
  /** Presentación: "1 kg", "12 piezas"… */
  unit: Localized;
  /** Precio de DEMOSTRACIÓN, en centavos de MXN. No es un precio real. */
  priceCents: number;
  image: string;
  highlights: Highlight[];
};
