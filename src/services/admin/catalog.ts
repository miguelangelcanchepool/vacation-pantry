/**
 * Servicio de catálogo: categorías, productos y fotografías.
 *
 * - Cada presentación comercial es un producto independiente (sin variantes).
 * - Precios en centavos MXN, IVA incluido cuando aplica.
 * - Sin borrado: se activa o desactiva (`is_active`).
 *
 * Modo demo: base en memoria. Modo Supabase: Server Actions de
 * `remote/catalog.ts` (sesión verificada en el servidor y RLS). La subida de
 * fotografías la hace el navegador (`catalog-images.ts`) y aquí solo se
 * registra la ruta.
 */
import {
  checkActivation,
  checkCategory,
  checkImageAlt,
  checkProduct,
  checkPublish,
  type RuleResult,
} from "@/lib/business-rules";
import { commitDemoChange, newDemoId } from "./_demo/db";
import {
  buildCategoryTree,
  categoryDepthError,
  normalizeCategoryInput,
  normalizeProductInput,
  toOptionalLocalized,
  trimLocalized,
  type CatalogOptions,
  type CategoryInput,
  type CategoryRow,
  type ImageUpload,
  type ProductCostInput,
  type ProductInput,
  type ProductRow,
} from "./catalog-shared";
import { allowed, db, denied, failure, notFound, snapshot, success } from "./core";
import { afterWrite, isSupabaseMode, unwrap } from "./mode";
import {
  addProductImageRemote,
  createCategoryRemote,
  createProductRemote,
  getCatalogOptionsRemote,
  getProductCostRemote,
  listCategoriesRemote,
  listProductCostsRemote,
  listProductsRemote,
  removeProductImageRemote,
  setCategoryActiveRemote,
  setCategoryImageRemote,
  setPrimaryProductImageRemote,
  setProductCostRemote,
  setProductHighlightsRemote,
  setProductActiveRemote,
  setProductAvailabilityRemote,
  updateCategoryRemote,
  updateProductImageAltRemote,
  publishProductRemote,
  submitProductForReviewRemote,
  updateProductPriceRemote,
  updateProductRemote,
} from "./remote/catalog";
import { exportCatalogRemote, importCatalogRemote, type CatalogExport, type ImportSummary } from "./remote/catalog-import";
import type { CatalogImportRow } from "@/lib/catalog/csv";
import { PRODUCT_HIGHLIGHTS, type Category, type Localized, type ProductAvailability, type ProductCostEstimate, type ProductHighlight, type ServiceResult } from "./types";

export type { CatalogOptions, CategoryInput, CategoryRow, ImageUpload, OptionalLocalized, ProductCostInput, ProductInput, ProductRow } from "./catalog-shared";

const asFailure = (rule: RuleResult): ServiceResult | null => (rule.ok ? null : failure(rule));

function checkDepth(categories: Category[], categoryId: string | null, parentId: string | null): ServiceResult | null {
  const code = categoryDepthError(categories, categoryId, parentId);
  return code ? { ok: false, code } : null;
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

export async function listProducts(): Promise<ProductRow[]> {
  if (isSupabaseMode()) return unwrap(await listProductsRemote());
  const database = db();
  return snapshot(
    database.products.map((product) => {
      const category = database.categories.find((item) => item.id === product.categoryId) ?? null;
      const parentCategory = category?.parentId ? (database.categories.find((item) => item.id === category.parentId) ?? null) : category;
      return {
        ...product,
        category,
        parentCategory,
        taxProfile: database.taxProfiles.find((item) => item.id === product.taxProfileId) ?? null,
        images: database.productImages
          .filter((image) => image.productId === product.id)
          .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder),
        highlights: PRODUCT_HIGHLIGHTS.filter((highlight) =>
          database.productHighlights.some((row) => row.productId === product.id && row.highlight === highlight),
        ),
      };
    }),
  );
}

export async function listCategories(): Promise<CategoryRow[]> {
  if (isSupabaseMode()) return unwrap(await listCategoriesRemote());
  const database = db();
  return snapshot(buildCategoryTree(database.categories, database.products.map((product) => product.categoryId)));
}

export async function getCatalogOptions(): Promise<CatalogOptions> {
  if (isSupabaseMode()) return unwrap(await getCatalogOptionsRemote());
  const database = db();
  return snapshot({ categories: database.categories, taxProfiles: database.taxProfiles });
}

// ---------------------------------------------------------------------------
// Categorías
// ---------------------------------------------------------------------------

export async function createCategory(raw: CategoryInput): Promise<ServiceResult<{ id: string }>> {
  if (isSupabaseMode()) return afterWrite(await createCategoryRemote(raw));
  if (!allowed("catalog.write")) return denied();
  const input = normalizeCategoryInput(raw);
  const invalid = asFailure(checkCategory(input));
  if (invalid) return invalid as ServiceResult<{ id: string }>;
  const database = db();
  const depth = checkDepth(database.categories, null, input.parentId);
  if (depth) return depth as ServiceResult<{ id: string }>;
  if (database.categories.some((item) => item.slug === input.slug)) return { ok: false, code: "duplicateSlug" };
  const id = newDemoId("cat");
  commitDemoChange(`Categoría ${input.name.es}: creada`, (data) => {
    data.categories.push({
      id,
      parentId: input.parentId,
      slug: input.slug,
      name: input.name,
      description: toOptionalLocalized(input.description),
      imagePath: null,
      sortOrder: input.sortOrder,
      isActive: input.isActive,
    });
    return [{ action: "insert", tableName: "categories", recordId: id, recordLabel: input.name.es, oldData: null, newData: { slug: input.slug, name_es: input.name.es, parent_id: input.parentId } }];
  });
  return success({ id });
}

export async function updateCategory(categoryId: string, raw: CategoryInput): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await updateCategoryRemote(categoryId, raw));
  if (!allowed("catalog.write")) return denied();
  const input = normalizeCategoryInput(raw);
  const invalid = asFailure(checkCategory(input));
  if (invalid) return invalid;
  const database = db();
  const category = database.categories.find((item) => item.id === categoryId);
  if (!category) return notFound();
  const depth = checkDepth(database.categories, categoryId, input.parentId);
  if (depth) return depth;
  if (database.categories.some((item) => item.id !== categoryId && item.slug === input.slug)) return { ok: false, code: "duplicateSlug" };
  commitDemoChange(`Categoría ${input.name.es}: editada`, () => {
    const oldData = { slug: category.slug, name_es: category.name.es, parent_id: category.parentId };
    Object.assign(category, {
      parentId: input.parentId,
      slug: input.slug,
      name: input.name,
      description: toOptionalLocalized(input.description),
      sortOrder: input.sortOrder,
      isActive: input.isActive,
    });
    return [{ action: "update", tableName: "categories", recordId: category.id, recordLabel: input.name.es, oldData, newData: { slug: input.slug, name_es: input.name.es, parent_id: input.parentId } }];
  });
  return success(undefined);
}

export async function setCategoryActive(categoryId: string, isActive: boolean): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await setCategoryActiveRemote(categoryId, isActive));
  if (!allowed("catalog.write")) return denied();
  const category = db().categories.find((item) => item.id === categoryId);
  if (!category) return notFound();
  commitDemoChange(`Categoría ${category.name.es}: ${isActive ? "activada" : "desactivada"}`, () => {
    category.isActive = isActive;
    return [{ action: "update", tableName: "categories", recordId: category.id, recordLabel: category.name.es, oldData: { is_active: !isActive }, newData: { is_active: isActive } }];
  });
  return success(undefined);
}

/** Foto de la categoría ya subida (`imagePath`) o `null` para quitarla. */
export async function setCategoryImage(categoryId: string, imagePath: string | null): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await setCategoryImageRemote(categoryId, imagePath));
  if (!allowed("catalog.write")) return denied();
  const category = db().categories.find((item) => item.id === categoryId);
  if (!category) return notFound();
  commitDemoChange(`Categoría ${category.name.es}: fotografía`, () => {
    const old = category.imagePath;
    category.imagePath = imagePath;
    return [{ action: "update", tableName: "categories", recordId: category.id, recordLabel: category.name.es, oldData: { image_path: old }, newData: { image_path: imagePath } }];
  });
  return success(undefined);
}

// ---------------------------------------------------------------------------
// Productos
// ---------------------------------------------------------------------------

export async function createProduct(raw: ProductInput): Promise<ServiceResult<{ id: string }>> {
  if (isSupabaseMode()) return afterWrite(await createProductRemote(raw));
  if (!allowed("catalog.write")) return denied();
  const input = normalizeProductInput(raw);
  const invalid = asFailure(checkProduct(input));
  if (invalid) return invalid as ServiceResult<{ id: string }>;
  if (!allowed("prices.write") && (input.priceCents !== null || input.compareAtPriceCents !== null || input.taxProfileId !== null)) {
    return { ok: false, code: "pricesForbidden" };
  }
  if (input.isActive) {
    const publish = asFailure(checkPublish({ publicationStatus: "draft", priceCents: input.priceCents }, allowed("catalog.publish")));
    if (publish) return publish as ServiceResult<{ id: string }>;
  }
  const database = db();
  const taxProfileId = input.taxProfileId ?? database.taxProfiles.find((item) => item.isDefault && item.isActive)?.id ?? null;
  if (!database.categories.some((item) => item.id === input.categoryId)) return notFound();
  if (!taxProfileId || !database.taxProfiles.some((item) => item.id === taxProfileId)) return notFound();
  if (database.products.some((item) => item.slug === input.slug || (input.sku && item.sku === input.sku))) return { ok: false, code: "duplicateSlug" };
  const id = newDemoId("prd");
  commitDemoChange(`Producto ${input.name.es}: creado`, (data, now) => {
    data.products.push({
      id,
      slug: input.slug,
      sku: input.sku,
      categoryId: input.categoryId,
      taxProfileId,
      name: input.name,
      description: toOptionalLocalized(input.description),
      brand: input.brand,
      unitLabel: input.unitLabel,
      priceCents: input.priceCents,
      compareAtPriceCents: input.compareAtPriceCents,
      availability: input.availability,
      maxPerOrder: input.maxPerOrder,
      isActive: input.isActive,
      sortOrder: input.sortOrder,
      updatedAt: now,
      publicationStatus: input.isActive ? "published" : "draft",
      submittedAt: null,
      publishedAt: input.isActive ? now : null,
    });
    return [{ action: "insert", tableName: "products", recordId: id, recordLabel: input.name.es, oldData: null, newData: { slug: input.slug, name_es: input.name.es, price_cents: input.priceCents, tax_profile_id: taxProfileId } }];
  });
  return success({ id });
}

export async function updateProduct(productId: string, raw: ProductInput): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await updateProductRemote(productId, raw));
  if (!allowed("catalog.write")) return denied();
  const input = normalizeProductInput(raw);
  const invalid = asFailure(checkProduct(input));
  if (invalid) return invalid;
  const database = db();
  const product = database.products.find((item) => item.id === productId);
  if (!product) return notFound();
  const taxProfileId = input.taxProfileId ?? product.taxProfileId;
  const pricesChanged =
    product.priceCents !== input.priceCents || product.compareAtPriceCents !== input.compareAtPriceCents || product.taxProfileId !== taxProfileId;
  if (pricesChanged && !allowed("prices.write")) return { ok: false, code: "pricesForbidden" };
  const publishing = input.isActive && product.publicationStatus !== "published";
  if (publishing) {
    const publish = asFailure(checkPublish({ publicationStatus: product.publicationStatus, priceCents: input.priceCents }, allowed("catalog.publish")));
    if (publish) return publish;
  }
  if (!database.categories.some((item) => item.id === input.categoryId)) return notFound();
  if (!database.taxProfiles.some((item) => item.id === taxProfileId)) return notFound();
  if (database.products.some((item) => item.id !== productId && (item.slug === input.slug || (input.sku && item.sku === input.sku))))
    return { ok: false, code: "duplicateSlug" };
  commitDemoChange(`Producto ${input.name.es}: editado`, (_, now) => {
    const oldData = { slug: product.slug, name_es: product.name.es, price_cents: product.priceCents, tax_profile_id: product.taxProfileId };
    if (publishing) Object.assign(product, { publicationStatus: "published", publishedAt: now });
    Object.assign(product, {
      slug: input.slug,
      sku: input.sku,
      categoryId: input.categoryId,
      taxProfileId,
      name: input.name,
      description: toOptionalLocalized(input.description),
      brand: input.brand,
      unitLabel: input.unitLabel,
      priceCents: input.priceCents,
      compareAtPriceCents: input.compareAtPriceCents,
      availability: input.availability,
      maxPerOrder: input.maxPerOrder,
      isActive: input.isActive,
      sortOrder: input.sortOrder,
      updatedAt: now,
    });
    return [{ action: "update", tableName: "products", recordId: product.id, recordLabel: input.name.es, oldData, newData: { slug: input.slug, name_es: input.name.es, price_cents: input.priceCents, tax_profile_id: taxProfileId } }];
  });
  return success(undefined);
}

export async function setProductAvailability(productId: string, availability: ProductAvailability): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await setProductAvailabilityRemote(productId, availability));
  if (!allowed("catalog.write")) return denied();
  const product = db().products.find((item) => item.id === productId);
  if (!product) return notFound();
  commitDemoChange(`Producto ${product.name.es}: disponibilidad`, (_, now) => {
    const old = product.availability;
    product.availability = availability;
    product.updatedAt = now;
    return [{ action: "update", tableName: "products", recordId: product.id, recordLabel: product.name.es, oldData: { availability: old }, newData: { availability } }];
  });
  return success(undefined);
}

export async function setProductActive(productId: string, isActive: boolean): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await setProductActiveRemote(productId, isActive));
  if (!allowed("catalog.write")) return denied();
  const product = db().products.find((item) => item.id === productId);
  if (!product) return notFound();
  const notPublished = asFailure(checkActivation(product, isActive));
  if (notPublished) return notPublished;
  commitDemoChange(`Producto ${product.name.es}: ${isActive ? "activado" : "desactivado"}`, (_, now) => {
    product.isActive = isActive;
    product.updatedAt = now;
    return [{ action: "update", tableName: "products", recordId: product.id, recordLabel: product.name.es, oldData: { is_active: !isActive }, newData: { is_active: isActive } }];
  });
  return success(undefined);
}

/** Borrador → pendiente de aprobación. */
export async function submitProductForReview(productId: string): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await submitProductForReviewRemote(productId));
  if (!allowed("catalog.write")) return denied();
  const product = db().products.find((item) => item.id === productId);
  if (!product || product.publicationStatus !== "draft") return notFound();
  commitDemoChange(`Producto ${product.name.es}: enviado a aprobación`, (_, now) => {
    product.publicationStatus = "pending_review";
    product.submittedAt = now;
    product.updatedAt = now;
    return [{ action: "update", tableName: "products", recordId: product.id, recordLabel: product.name.es, oldData: { publication_status: "draft" }, newData: { publication_status: "pending_review" } }];
  });
  return success(undefined);
}

/** Aprobar y publicar (catalog.publish): exige precio y deja el producto activo. */
export async function publishProduct(productId: string): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await publishProductRemote(productId));
  const product = db().products.find((item) => item.id === productId);
  if (!product) return notFound();
  const rule = asFailure(checkPublish(product, allowed("catalog.publish")));
  if (rule) return rule;
  commitDemoChange(`Producto ${product.name.es}: publicado`, (_, now) => {
    const old = product.publicationStatus;
    Object.assign(product, { publicationStatus: "published", publishedAt: now, isActive: true, updatedAt: now });
    return [{ action: "update", tableName: "products", recordId: product.id, recordLabel: product.name.es, oldData: { publication_status: old }, newData: { publication_status: "published", is_active: true } }];
  });
  return success(undefined);
}

/** Cambiar el precio no afecta pedidos existentes (copia histórica en las líneas). */
export async function updateProductPrice(productId: string, priceCents: number): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await updateProductPriceRemote(productId, priceCents));
  if (!allowed("prices.write")) return denied();
  const product = db().products.find((item) => item.id === productId);
  if (!product) return notFound();
  if (!Number.isInteger(priceCents) || priceCents <= 0) return { ok: false, code: "invalidPrice" };
  if (product.compareAtPriceCents !== null && product.compareAtPriceCents <= priceCents) return { ok: false, code: "compareAtPrice" };
  commitDemoChange(`Producto ${product.name.es}: precio`, (_, now) => {
    const old = product.priceCents;
    product.priceCents = priceCents;
    product.updatedAt = now;
    return [{ action: "update", tableName: "products", recordId: product.id, recordLabel: product.name.es, oldData: { price_cents: old }, newData: { price_cents: priceCents } }];
  });
  return success(undefined);
}

// ---------------------------------------------------------------------------
// Fotografías de producto
// ---------------------------------------------------------------------------

/** Registra una foto ya subida. La primera foto del producto queda como principal. */
export async function addProductImage(productId: string, upload: ImageUpload): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await addProductImageRemote(productId, upload));
  if (!allowed("catalog.write")) return denied();
  const invalid = asFailure(checkImageAlt(upload.alt));
  if (invalid) return invalid;
  const database = db();
  const product = database.products.find((item) => item.id === productId);
  if (!product) return notFound();
  const existing = database.productImages.filter((image) => image.productId === productId);
  const id = newDemoId("img");
  commitDemoChange(`Producto ${product.name.es}: fotografía agregada`, () => {
    database.productImages.push({
      id,
      productId,
      storagePath: upload.storagePath,
      alt: trimLocalized(upload.alt),
      width: upload.width,
      height: upload.height,
      isPrimary: existing.length === 0,
      sortOrder: existing.length,
    });
    return [{ action: "insert", tableName: "product_images", recordId: id, recordLabel: product.name.es, oldData: null, newData: { is_primary: existing.length === 0 } }];
  });
  return success(undefined);
}

export async function updateProductImageAlt(imageId: string, alt: Localized): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await updateProductImageAltRemote(imageId, alt));
  if (!allowed("catalog.write")) return denied();
  const invalid = asFailure(checkImageAlt(alt));
  if (invalid) return invalid;
  const image = db().productImages.find((item) => item.id === imageId);
  if (!image) return notFound();
  commitDemoChange("Fotografía: texto alternativo", () => {
    const old = image.alt;
    image.alt = trimLocalized(alt);
    return [{ action: "update", tableName: "product_images", recordId: image.id, recordLabel: image.id, oldData: { alt_es: old.es }, newData: { alt_es: image.alt.es } }];
  });
  return success(undefined);
}

export async function setPrimaryProductImage(imageId: string): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await setPrimaryProductImageRemote(imageId));
  if (!allowed("catalog.write")) return denied();
  const database = db();
  const image = database.productImages.find((item) => item.id === imageId);
  if (!image) return notFound();
  commitDemoChange("Fotografía principal", () => {
    for (const item of database.productImages) if (item.productId === image.productId) item.isPrimary = item.id === imageId;
    return [{ action: "update", tableName: "product_images", recordId: image.id, recordLabel: image.id, oldData: { is_primary: false }, newData: { is_primary: true } }];
  });
  return success(undefined);
}

/** Quita la foto (fila y archivo). Si era la principal, la siguiente toma su lugar. */
export async function removeProductImage(imageId: string): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await removeProductImageRemote(imageId));
  if (!allowed("catalog.write")) return denied();
  const database = db();
  const image = database.productImages.find((item) => item.id === imageId);
  if (!image) return notFound();
  commitDemoChange("Fotografía retirada", () => {
    database.productImages = database.productImages.filter((item) => item.id !== imageId);
    const rest = database.productImages.filter((item) => item.productId === image.productId).sort((a, b) => a.sortOrder - b.sortOrder);
    if (image.isPrimary && rest[0]) rest[0].isPrimary = true;
    return [{ action: "delete", tableName: "product_images", recordId: image.id, recordLabel: image.id, oldData: { storage_path: "(demo)" }, newData: null }];
  });
  return success(undefined);
}

// ---------------------------------------------------------------------------
// Secciones comerciales (product_highlights) y costo estimado
// ---------------------------------------------------------------------------

/** Reemplaza las secciones comerciales del producto (V2: catalog.write, incluye borrar). */
export async function setProductHighlights(productId: string, highlights: ProductHighlight[]): Promise<ServiceResult> {
  const wanted = PRODUCT_HIGHLIGHTS.filter((highlight) => highlights.includes(highlight));
  if (isSupabaseMode()) return afterWrite(await setProductHighlightsRemote(productId, wanted));
  if (!allowed("catalog.write")) return denied();
  const database = db();
  const product = database.products.find((item) => item.id === productId);
  if (!product) return notFound();
  const current = database.productHighlights.filter((row) => row.productId === productId).map((row) => row.highlight);
  commitDemoChange(`Producto ${product.name.es}: secciones comerciales`, () => {
    database.productHighlights = [
      ...database.productHighlights.filter((row) => row.productId !== productId),
      ...wanted.map((highlight) => ({ productId, highlight, sortOrder: 0 })),
    ];
    return [{ action: "update", tableName: "product_highlights", recordId: productId, recordLabel: product.name.es, oldData: { highlights: current }, newData: { highlights: wanted } }];
  });
  return success(undefined);
}

/** Costo estimado del producto, o `null` si no se ha capturado (requiere costs.read). */
export async function getProductCost(productId: string): Promise<ProductCostEstimate | null> {
  if (isSupabaseMode()) return unwrap(await getProductCostRemote(productId));
  if (!allowed("costs.read")) return null;
  return snapshot(db().productCosts.find((row) => row.productId === productId) ?? null);
}

/** Precio de compra por producto para el listado (product_id → centavos). Sin costs.read: vacío, sin consultar. */
export async function listProductCosts(): Promise<Record<string, number>> {
  if (isSupabaseMode()) return unwrap(await listProductCostsRemote());
  if (!allowed("costs.read")) return {};
  return Object.fromEntries(db().productCosts.map((row) => [row.productId, row.estimatedCostCents]));
}

export async function setProductCost(productId: string, input: ProductCostInput): Promise<ServiceResult> {
  if (!Number.isInteger(input.estimatedCostCents) || input.estimatedCostCents < 0) return { ok: false, code: "invalidValue" };
  const supplier = input.preferredSupplier.trim();
  if (supplier.length > 120) return { ok: false, code: "invalidValue" };
  const clean = { estimatedCostCents: input.estimatedCostCents, preferredSupplier: supplier };
  if (isSupabaseMode()) return afterWrite(await setProductCostRemote(productId, clean));
  if (!allowed("costs.write")) return denied();
  const database = db();
  const product = database.products.find((item) => item.id === productId);
  if (!product) return notFound();
  commitDemoChange(`Producto ${product.name.es}: costo estimado`, (_, now) => {
    const existing = database.productCosts.find((row) => row.productId === productId);
    const old = existing ? { estimated_cost_cents: existing.estimatedCostCents } : null;
    const next = { productId, estimatedCostCents: clean.estimatedCostCents, preferredSupplier: supplier || null, updatedAt: now };
    database.productCosts = [...database.productCosts.filter((row) => row.productId !== productId), next];
    return [{ action: existing ? "update" : "insert", tableName: "product_cost_estimates", recordId: productId, recordLabel: product.name.es, oldData: old, newData: { estimated_cost_cents: clean.estimatedCostCents } }];
  });
  return success(undefined);
}

// ---------------------------------------------------------------------------
// Importación y exportación del catálogo comercial (CSV). Solo modo Supabase.
// ---------------------------------------------------------------------------

export type { CatalogExport, ImportRowResult, ImportSummary } from "./remote/catalog-import";

export async function importCatalog(rows: CatalogImportRow[], apply: boolean): Promise<ServiceResult<ImportSummary>> {
  if (!isSupabaseMode()) return { ok: false, code: "unavailable" };
  const result = await importCatalogRemote(rows, apply);
  return apply ? afterWrite(result) : result;
}

/** CSV de todos los productos (activos e inactivos). Solo lectura. */
export async function exportCatalog(): Promise<ServiceResult<CatalogExport>> {
  if (!isSupabaseMode()) return { ok: false, code: "unavailable" };
  return exportCatalogRemote();
}
