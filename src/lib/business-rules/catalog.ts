/**
 * Validaciones del catálogo: reflejan las restricciones CK de V2 4.1
 * (migración 20261208000700_catalog). La base vuelve a comprobarlas.
 */
import { fail, ok, type RuleResult } from "./result";

export const SLUG_PATTERN = /^[a-z0-9-]+$/;

/** "Agua Mineral 1 L" → "agua-mineral-1-l" (sin acentos ni símbolos). */
export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const filled = (value: string) => value.trim().length > 0;

export function checkCategory(input: {
  slug: string;
  name: { es: string; en: string };
  sortOrder: number;
}): RuleResult {
  if (!SLUG_PATTERN.test(input.slug)) return fail("invalidSlug");
  for (const name of [input.name.es, input.name.en]) {
    if (!filled(name) || name.trim().length > 80) return fail("bilingualRequired");
  }
  if (!Number.isInteger(input.sortOrder)) return fail("invalidValue");
  return ok;
}

export function checkProduct(input: {
  slug: string;
  sku: string | null;
  name: { es: string; en: string };
  unitLabel: { es: string; en: string };
  priceCents: number | null;
  compareAtPriceCents: number | null;
  maxPerOrder: number | null;
  sortOrder: number;
}): RuleResult {
  if (!SLUG_PATTERN.test(input.slug)) return fail("invalidSlug");
  if (![input.name.es, input.name.en, input.unitLabel.es, input.unitLabel.en].every(filled)) return fail("bilingualRequired");
  if (input.sku !== null && !filled(input.sku)) return fail("invalidValue");
  // Sin precio solo como borrador (la publicación lo exige: checkPublish).
  if (input.priceCents !== null && (!Number.isInteger(input.priceCents) || input.priceCents <= 0)) return fail("invalidPrice");
  if (input.compareAtPriceCents !== null) {
    if (input.priceCents === null) return fail("priceRequired");
    if (!Number.isInteger(input.compareAtPriceCents) || input.compareAtPriceCents <= input.priceCents) return fail("compareAtPrice");
  }
  if (input.maxPerOrder !== null && (!Number.isInteger(input.maxPerOrder) || input.maxPerOrder <= 0)) return fail("invalidValue");
  if (!Number.isInteger(input.sortOrder)) return fail("invalidValue");
  return ok;
}

/**
 * Flujo de publicación (migración catalog_review): solo un producto publicado
 * se puede activar; publicar exige catalog.publish y precio.
 */
export function checkPublish(product: { publicationStatus: string; priceCents: number | null }, canPublish: boolean): RuleResult {
  if (!canPublish) return fail("publishForbidden");
  if (product.publicationStatus === "published") return fail("alreadyPublished");
  if (product.priceCents === null) return fail("priceRequired");
  return ok;
}

export function checkActivation(product: { publicationStatus: string }, active: boolean): RuleResult {
  return active && product.publicationStatus !== "published" ? fail("productNotPublished") : ok;
}

/** Texto alternativo obligatorio en ambos idiomas (accesibilidad). */
export function checkImageAlt(alt: { es: string; en: string }): RuleResult {
  return filled(alt.es) && filled(alt.en) ? ok : fail("altRequired");
}
