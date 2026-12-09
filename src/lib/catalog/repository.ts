import "server-only";
/**
 * Acceso al catálogo público (servidor).
 *
 * - Modo `supabase`: lee las tablas y vistas públicas con el rol `anon`
 *   (RLS decide qué es visible: producto, categoría y categoría padre activos,
 *   sin `discontinued`). Nunca lee costos ni perfil fiscal.
 * - Modo `demo` (solo `npm run dev`): catálogo ficticio local.
 *
 * Las lecturas se guardan en caché (`"use cache"`, etiqueta `catalog`); el
 * panel administrativo marca la etiqueta como vencida en cada cambio.
 */
import { cacheLife, cacheTag } from "next/cache";
import { getStoreDataSource } from "@/lib/store/data-source";
import { createSupabasePublicClient } from "@/lib/supabase/public";
import { demoCategories, demoProducts } from "./demo-data";
import { catalogImageUrl } from "./image";
import { HIGHLIGHTS, type Category, type Highlight, type Localized, type Product, type StorePublicSettings } from "./types";

type Catalog = { categories: Category[]; products: Product[] };

type CategoryDbRow = {
  id: string;
  parent_id: string | null;
  slug: string;
  name_es: string;
  name_en: string;
  description_es: string | null;
  description_en: string | null;
  image_path: string | null;
  sort_order: number;
};

type ProductDbRow = {
  id: string;
  category_id: string;
  slug: string;
  name_es: string;
  name_en: string;
  description_es: string | null;
  description_en: string | null;
  brand: string | null;
  unit_label_es: string;
  unit_label_en: string;
  price_cents: number;
  compare_at_price_cents: number | null;
  availability: "available" | "unavailable";
  max_per_order: number | null;
  sort_order: number;
  primary_image_path: string | null;
  primary_image_alt_es: string | null;
  primary_image_alt_en: string | null;
};

/** Descripción en inglés vacía → se usa la de español (V2 3.5). */
const localized = (es: string | null, en: string | null): Localized => ({ es: es ?? "", en: en?.trim() ? en : (es ?? "") });

async function loadCatalog(): Promise<Catalog> {
  "use cache";
  cacheTag("catalog");
  cacheLife("minutes");

  if (getStoreDataSource() === "demo") return { categories: demoCategories, products: demoProducts };

  const supabase = createSupabasePublicClient();
  const [categories, products, highlights] = await Promise.all([
    supabase
      .from("categories")
      .select("id, parent_id, slug, name_es, name_en, description_es, description_en, image_path, sort_order")
      .order("sort_order")
      .order("name_es")
      .returns<CategoryDbRow[]>(),
    supabase
      .from("public_catalog_products")
      .select(
        "id, category_id, slug, name_es, name_en, description_es, description_en, brand, unit_label_es, unit_label_en, price_cents, compare_at_price_cents, availability, max_per_order, sort_order, primary_image_path, primary_image_alt_es, primary_image_alt_en",
      )
      .order("sort_order")
      .order("name_es")
      .returns<ProductDbRow[]>(),
    supabase
      .from("product_highlights")
      .select("product_id, highlight, sort_order")
      .order("sort_order")
      .returns<Array<{ product_id: string; highlight: Highlight; sort_order: number }>>(),
  ]);

  // Un error de lectura no debe mostrar una tienda vacía como si fuera real.
  // Se informa estado HTTP y mensaje de Supabase (nunca la llave): 401 "Invalid API key"
  // = llave publicable incorrecta; estado 0 "fetch failed" = URL de Supabase incorrecta.
  for (const result of [categories, products, highlights]) {
    if (result.error) {
      throw new Error(
        `No se pudo leer el catálogo (código ${result.error.code || "sin código"}, HTTP ${result.status}: ${result.error.message}). ` +
          "Revisar NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY del entorno.",
      );
    }
  }

  return {
    categories: categories.data!.map((row) => ({
      id: row.id,
      slug: row.slug,
      parentId: row.parent_id,
      name: { es: row.name_es, en: row.name_en },
      description: localized(row.description_es, row.description_en),
      image: catalogImageUrl(row.image_path),
      sortOrder: row.sort_order,
    })),
    products: products.data!.map((row) => ({
      id: row.id,
      slug: row.slug,
      categoryId: row.category_id,
      brand: row.brand,
      name: { es: row.name_es, en: row.name_en },
      description: localized(row.description_es, row.description_en),
      unit: { es: row.unit_label_es, en: row.unit_label_en },
      priceCents: Number(row.price_cents),
      compareAtPriceCents: row.compare_at_price_cents === null ? null : Number(row.compare_at_price_cents),
      availability: row.availability,
      maxPerOrder: row.max_per_order,
      image: catalogImageUrl(row.primary_image_path),
      imageAlt: row.primary_image_alt_es ? { es: row.primary_image_alt_es, en: row.primary_image_alt_en ?? row.primary_image_alt_es } : null,
      highlights: HIGHLIGHTS.filter((highlight) => highlights.data!.some((item) => item.product_id === row.id && item.highlight === highlight)),
    })),
  };
}

/** Todas las categorías visibles (principales y subcategorías). */
export async function listCategories(): Promise<Category[]> {
  return (await loadCatalog()).categories;
}

/** Solo las categorías principales que tienen productos visibles (directos o en subcategorías). */
export async function listTopCategories(): Promise<Category[]> {
  const { categories, products } = await loadCatalog();
  return categories.filter(
    (category) =>
      category.parentId === null &&
      products.some((product) => product.categoryId === category.id || categories.find((c) => c.id === product.categoryId)?.parentId === category.id),
  );
}

export async function listProducts(): Promise<Product[]> {
  return (await loadCatalog()).products;
}

export async function listHighlighted(highlight: Highlight, limit = 8): Promise<Product[]> {
  return (await loadCatalog()).products.filter((p) => p.highlights.includes(highlight)).slice(0, limit);
}

export async function getProductBySlug(slug: string): Promise<Product | undefined> {
  return (await loadCatalog()).products.find((p) => p.slug === slug);
}

export async function listProductSlugs(): Promise<string[]> {
  return (await loadCatalog()).products.map((p) => p.slug);
}

export async function listRelatedProducts(product: Product, limit = 4): Promise<Product[]> {
  return (await loadCatalog()).products
    .filter((p) => p.categoryId === product.categoryId && p.id !== product.id && p.availability === "available")
    .slice(0, limit);
}

/** Productos visibles por id (carrito). Los que ya no estén visibles se omiten. */
export async function getProductsByIds(ids: string[]): Promise<Product[]> {
  const wanted = new Set(ids);
  return (await loadCatalog()).products.filter((p) => wanted.has(p.id));
}

/** Configuración pública: tarifa, anticipación, zona horaria y tipo de cambio vigente. */
export async function getStorePublicSettings(): Promise<StorePublicSettings | null> {
  "use cache";
  cacheTag("store-settings");
  cacheLife("minutes");

  if (getStoreDataSource() === "demo") return null;

  const supabase = createSupabasePublicClient();
  const [settings, rate] = await Promise.all([
    supabase
      .from("public_store_settings")
      .select("timezone, min_lead_hours, delivery_fee_cents")
      .maybeSingle<{ timezone: string; min_lead_hours: number; delivery_fee_cents: number }>(),
    supabase
      .from("current_exchange_rate")
      .select("mxn_per_unit")
      .eq("quote_currency", "USD")
      .maybeSingle<{ mxn_per_unit: number | string }>(),
  ]);
  if (settings.error || !settings.data) return null;
  const mxnPerUsd = rate.data ? Number(rate.data.mxn_per_unit) : null;
  return {
    timezone: settings.data.timezone,
    minLeadHours: settings.data.min_lead_hours,
    deliveryFeeCents: Number(settings.data.delivery_fee_cents),
    mxnPerUsd: mxnPerUsd && mxnPerUsd > 0 ? mxnPerUsd : null,
  };
}
