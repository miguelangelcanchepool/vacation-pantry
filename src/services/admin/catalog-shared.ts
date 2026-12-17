/**
 * Tipos y utilidades del catálogo compartidos por el modo demo y las Server
 * Actions (`remote/catalog.ts`). Sin estado ni dependencias de la demostración.
 */
import type { RuleCode } from "@/lib/business-rules";
import type { Category, Localized, Product, ProductAvailability, ProductHighlight, ProductImage, TaxProfile } from "./types";

export type ProductRow = Product & {
  category: Category | null;
  parentCategory: Category | null;
  taxProfile: TaxProfile | null;
  images: ProductImage[];
  highlights: ProductHighlight[];
};

/** Costo estimado editable (centavos MXN) y proveedor preferido. */
export type ProductCostInput = { estimatedCostCents: number; preferredSupplier: string };

export type CategoryRow = Category & { productCount: number; children: Array<Category & { productCount: number }> };

/** Datos para los formularios: categorías (planas) y perfiles fiscales. */
export type CatalogOptions = { categories: Category[]; taxProfiles: TaxProfile[] };

/** Texto opcional por idioma: vacío = sin dato. */
export type OptionalLocalized = { es: string; en: string };

export type CategoryInput = {
  parentId: string | null;
  slug: string;
  name: Localized;
  description: OptionalLocalized;
  sortOrder: number;
  isActive: boolean;
};

export type ProductInput = {
  categoryId: string;
  /** null = sin perfil elegido (la base asigna el predeterminado al crear). */
  taxProfileId: string | null;
  slug: string;
  sku: string | null;
  name: Localized;
  description: OptionalLocalized;
  brand: string | null;
  unitLabel: Localized;
  /** null = sin precio (borrador). Publicar exige precio. */
  priceCents: number | null;
  compareAtPriceCents: number | null;
  availability: ProductAvailability;
  maxPerOrder: number | null;
  sortOrder: number;
  isActive: boolean;
};

export type ImageUpload = { storagePath: string; alt: Localized; width: number | null; height: number | null };

/** Quita espacios; un texto vacío queda como `null`. */
export const cleanText = (value: string | null | undefined) => (value?.trim() ? value.trim() : null);

export const trimLocalized = (value: Localized): Localized => ({ es: value.es.trim(), en: value.en.trim() });

/** Descripción opcional bilingüe del tipo de dominio. */
export function toOptionalLocalized(value: OptionalLocalized): Localized | null {
  const es = value.es.trim();
  const en = value.en.trim();
  return es || en ? { es, en } : null;
}

export function normalizeCategoryInput(input: CategoryInput): CategoryInput {
  return { ...input, slug: input.slug.trim(), name: trimLocalized(input.name) };
}

export function normalizeProductInput(input: ProductInput): ProductInput {
  return {
    ...input,
    slug: input.slug.trim(),
    sku: cleanText(input.sku),
    brand: cleanText(input.brand),
    name: trimLocalized(input.name),
    unitLabel: trimLocalized(input.unitLabel),
  };
}

/**
 * Máximo dos niveles (V2 4.1): el padre debe ser una categoría principal,
 * distinta de la propia, y una categoría con subcategorías no puede bajar de
 * nivel. Devuelve el código de error o `null`.
 */
export function categoryDepthError(
  categories: Array<Pick<Category, "id" | "parentId">>,
  categoryId: string | null,
  parentId: string | null,
): RuleCode | null {
  if (!parentId) return null;
  const parent = categories.find((item) => item.id === parentId);
  if (!parent) return "notFound";
  if (parent.parentId || parentId === categoryId) return "categoryDepth";
  if (categoryId && categories.some((item) => item.parentId === categoryId)) return "categoryDepth";
  return null;
}

/** Árbol de dos niveles a partir de la lista plana. */
export function buildCategoryTree(categories: Category[], productCategoryIds: string[]): CategoryRow[] {
  const count = (id: string) => productCategoryIds.filter((categoryId) => categoryId === id).length;
  const order = (a: Category, b: Category) => a.sortOrder - b.sortOrder || a.name.es.localeCompare(b.name.es);
  return categories
    .filter((category) => category.parentId === null)
    .sort(order)
    .map((category) => {
      const children = categories
        .filter((child) => child.parentId === category.id)
        .sort(order)
        .map((child) => ({ ...child, productCount: count(child.id) }));
      return { ...category, children, productCount: count(category.id) + children.reduce((sum, child) => sum + child.productCount, 0) };
    });
}

/** Ruta válida de una foto (V2 12.2): `{carpeta}/{id}/{uuid}.webp`. */
export function isCatalogImagePath(path: string, folder: "products" | "categories" | "villas", ownerId: string): boolean {
  const prefix = `${folder}/${ownerId}/`;
  return path.startsWith(prefix) && /^[0-9a-f-]{36}\.webp$/.test(path.slice(prefix.length));
}
