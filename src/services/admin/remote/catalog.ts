"use server";

/**
 * Server Actions del catálogo (modo Supabase). Tablas y columnas de la
 * migración 20261208000700_catalog (V2 4.1); fotos en el bucket `catalog`
 * (20261208000800_storage, V2 12).
 *
 * Cada acción pasa por `remoteContext()` (sesión, cuenta activa, permiso y
 * MFA) y después RLS vuelve a decidir en la base. Nunca se usa la llave
 * secreta. La subida del archivo la hace el navegador con la sesión del
 * usuario; aquí se registra la ruta y se borran archivos retirados.
 */
import { updateTag } from "next/cache";
import { checkActivation, checkCategory, checkImageAlt, checkProduct, checkPublish } from "@/lib/business-rules";
import {
  buildCategoryTree,
  categoryDepthError,
  cleanText,
  isCatalogImagePath,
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
} from "../catalog-shared";
import {
  PRODUCT_HIGHLIGHTS,
  type Category,
  type Localized,
  type Product,
  type ProductAvailability,
  type ProductCostEstimate,
  type ProductPublication,
  type ProductHighlight,
  type ProductImage,
  type ServiceResult,
} from "../types";
import { dbFailure, ok, remoteContext, rpcFailure, type RemoteClient } from "./guard";
import { readTaxProfiles } from "./tax-read";

const BUCKET = "catalog";

const CATEGORY_COLUMNS = "id, parent_id, slug, name_es, name_en, description_es, description_en, image_path, sort_order, is_active";
const PRODUCT_COLUMNS =
  "id, category_id, tax_profile_id, slug, sku, name_es, name_en, description_es, description_en, brand, unit_label_es, unit_label_en, price_cents, compare_at_price_cents, availability, max_per_order, is_active, sort_order, updated_at, publication_status, submitted_at, published_at";
const IMAGE_COLUMNS = "id, product_id, storage_path, alt_es, alt_en, width, height, is_primary, sort_order";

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
  is_active: boolean;
};

type ProductDbRow = {
  id: string;
  category_id: string;
  tax_profile_id: string;
  slug: string;
  sku: string | null;
  name_es: string;
  name_en: string;
  description_es: string | null;
  description_en: string | null;
  brand: string | null;
  unit_label_es: string;
  unit_label_en: string;
  price_cents: number | string | null;
  compare_at_price_cents: number | string | null;
  availability: ProductAvailability;
  max_per_order: number | null;
  is_active: boolean;
  sort_order: number;
  updated_at: string;
  publication_status: ProductPublication;
  submitted_at: string | null;
  published_at: string | null;
};

const centsOrNull = (value: number | string | null) => (value === null ? null : Number(value));

type ImageDbRow = {
  id: string;
  product_id: string;
  storage_path: string;
  alt_es: string;
  alt_en: string;
  width: number | null;
  height: number | null;
  is_primary: boolean;
  sort_order: number;
};

// ---------------------------------------------------------------------------
// Conversión fila → dominio y dominio → fila
// ---------------------------------------------------------------------------

const optionalLocalized = (es: string | null, en: string | null): Localized | null =>
  toOptionalLocalized({ es: es ?? "", en: en ?? "" });

function toCategory(row: CategoryDbRow): Category {
  return {
    id: row.id,
    parentId: row.parent_id,
    slug: row.slug,
    name: { es: row.name_es, en: row.name_en },
    description: optionalLocalized(row.description_es, row.description_en),
    imagePath: row.image_path,
    sortOrder: row.sort_order,
    isActive: row.is_active,
  };
}

function toProduct(row: ProductDbRow): Product {
  return {
    id: row.id,
    slug: row.slug,
    sku: row.sku,
    categoryId: row.category_id,
    taxProfileId: row.tax_profile_id,
    name: { es: row.name_es, en: row.name_en },
    description: optionalLocalized(row.description_es, row.description_en),
    brand: row.brand,
    unitLabel: { es: row.unit_label_es, en: row.unit_label_en },
    priceCents: centsOrNull(row.price_cents),
    compareAtPriceCents: centsOrNull(row.compare_at_price_cents),
    availability: row.availability,
    maxPerOrder: row.max_per_order,
    isActive: row.is_active,
    sortOrder: row.sort_order,
    updatedAt: new Date(row.updated_at).toISOString(),
    publicationStatus: row.publication_status,
    submittedAt: row.submitted_at,
    publishedAt: row.published_at,
  };
}

function toImage(row: ImageDbRow): ProductImage {
  return {
    id: row.id,
    productId: row.product_id,
    storagePath: row.storage_path,
    alt: { es: row.alt_es, en: row.alt_en },
    width: row.width,
    height: row.height,
    isPrimary: row.is_primary,
    sortOrder: row.sort_order,
  };
}

function categoryColumns(input: CategoryInput) {
  return {
    parent_id: input.parentId,
    slug: input.slug,
    name_es: input.name.es,
    name_en: input.name.en,
    description_es: cleanText(input.description.es),
    description_en: cleanText(input.description.en),
    sort_order: input.sortOrder,
    is_active: input.isActive,
  };
}

function productColumns(input: ProductInput, currentTaxProfileId: string | null = null) {
  return {
    category_id: input.categoryId,
    tax_profile_id: input.taxProfileId ?? currentTaxProfileId,
    slug: input.slug,
    sku: input.sku,
    name_es: input.name.es,
    name_en: input.name.en,
    description_es: cleanText(input.description.es),
    description_en: cleanText(input.description.en),
    brand: input.brand,
    unit_label_es: input.unitLabel.es,
    unit_label_en: input.unitLabel.en,
    price_cents: input.priceCents,
    compare_at_price_cents: input.compareAtPriceCents,
    availability: input.availability,
    max_per_order: input.maxPerOrder,
    sort_order: input.sortOrder,
    is_active: input.isActive,
  };
}

/** Slug o SKU repetidos (índices únicos parciales) → mensaje propio. */
function catalogFailure<T = void>(error: { code?: string; message?: string } | null, operation: string): ServiceResult<T> {
  if (error?.code === "23505") return { ok: false, code: "duplicateSlug" };
  // prices_forbidden / publish_forbidden / product_published de la base.
  return rpcFailure<T>(error, operation);
}

async function readCategories(supabase: RemoteClient) {
  return supabase.from("categories").select(CATEGORY_COLUMNS).is("deleted_at", null).returns<CategoryDbRow[]>();
}

/**
 * La tienda pública guarda el catálogo en caché (etiqueta `catalog`); cada
 * escritura correcta la vence con `updateTag`: la siguiente visita ya lee los
 * datos nuevos (con el vencimiento diferido, perfil "max", la primera visita
 * recibía la versión anterior). Solo se puede llamar desde Server Actions, como aquí.
 */
function storeChanged<T>(data: T): ServiceResult<T> {
  updateTag("catalog");
  return ok(data);
}

/** Borra archivos retirados del bucket; si falla, solo queda registrado. */
async function removeObjects(supabase: RemoteClient, paths: string[]) {
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(BUCKET).remove(paths);
  if (error) console.error("[admin] No se pudo borrar un archivo del bucket catalog.");
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

export async function listProductsRemote(): Promise<ServiceResult<ProductRow[]>> {
  const context = await remoteContext("catalog.read");
  if (!context.ok) return context.failure;
  const { supabase } = context;

  const [categories, products, taxProfiles, images, highlights] = await Promise.all([
    readCategories(supabase),
    supabase.from("products").select(PRODUCT_COLUMNS).is("deleted_at", null).order("sort_order").returns<ProductDbRow[]>(),
    readTaxProfiles(supabase),
    supabase.from("product_images").select(IMAGE_COLUMNS).order("sort_order").returns<ImageDbRow[]>(),
    supabase.from("product_highlights").select("product_id, highlight").returns<Array<{ product_id: string; highlight: ProductHighlight }>>(),
  ]);
  for (const result of [categories, products, taxProfiles, images, highlights]) {
    if (result.error) return dbFailure(result.error, "Leer catálogo");
  }

  const categoryList = categories.data!.map(toCategory);
  const taxList = taxProfiles.data!;
  const imageList = images.data!.map(toImage);

  return ok(
    products.data!.map(toProduct).map((product) => {
      const category = categoryList.find((item) => item.id === product.categoryId) ?? null;
      const parentCategory = category?.parentId ? (categoryList.find((item) => item.id === category.parentId) ?? null) : category;
      return {
        ...product,
        category,
        parentCategory,
        taxProfile: taxList.find((item) => item.id === product.taxProfileId) ?? null,
        images: imageList
          .filter((image) => image.productId === product.id)
          .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder),
        highlights: PRODUCT_HIGHLIGHTS.filter((highlight) =>
          highlights.data!.some((row) => row.product_id === product.id && row.highlight === highlight),
        ),
      };
    }),
  );
}

export async function listCategoriesRemote(): Promise<ServiceResult<CategoryRow[]>> {
  const context = await remoteContext("catalog.read");
  if (!context.ok) return context.failure;
  const { supabase } = context;

  const [categories, products] = await Promise.all([
    readCategories(supabase),
    supabase.from("products").select("category_id").is("deleted_at", null).returns<Array<{ category_id: string }>>(),
  ]);
  if (categories.error) return dbFailure(categories.error, "Leer categories");
  if (products.error) return dbFailure(products.error, "Leer products");

  return ok(buildCategoryTree(categories.data.map(toCategory), products.data.map((row) => row.category_id)));
}

export async function getCatalogOptionsRemote(): Promise<ServiceResult<CatalogOptions>> {
  const context = await remoteContext("catalog.read");
  if (!context.ok) return context.failure;
  const { supabase } = context;

  const [categories, taxProfiles] = await Promise.all([
    readCategories(supabase),
    readTaxProfiles(supabase),
  ]);
  if (categories.error) return dbFailure(categories.error, "Leer categories");
  if (taxProfiles.error) return dbFailure(taxProfiles.error, "Leer tax_profiles");

  return ok({ categories: categories.data.map(toCategory), taxProfiles: taxProfiles.data });
}

// ---------------------------------------------------------------------------
// Categorías
// ---------------------------------------------------------------------------

async function depthError(supabase: RemoteClient, categoryId: string | null, parentId: string | null): Promise<ServiceResult | null> {
  if (!parentId) return null;
  const { data, error } = await supabase
    .from("categories")
    .select("id, parent_id")
    .is("deleted_at", null)
    .returns<Array<{ id: string; parent_id: string | null }>>();
  if (error) return dbFailure(error, "Leer categories");
  const code = categoryDepthError(
    data.map((row) => ({ id: row.id, parentId: row.parent_id })),
    categoryId,
    parentId,
  );
  return code ? { ok: false, code } : null;
}

export async function createCategoryRemote(raw: CategoryInput): Promise<ServiceResult<{ id: string }>> {
  const context = await remoteContext("catalog.write");
  if (!context.ok) return context.failure;
  const { supabase } = context;

  const input = normalizeCategoryInput(raw);
  const rule = checkCategory(input);
  if (!rule.ok) return rule;
  const depth = await depthError(supabase, null, input.parentId);
  if (depth && !depth.ok) return depth;

  const { data, error } = await supabase.from("categories").insert(categoryColumns(input)).select("id").single<{ id: string }>();
  if (error) return catalogFailure(error, "Crear categories");
  return storeChanged({ id: data.id });
}

export async function updateCategoryRemote(categoryId: string, raw: CategoryInput): Promise<ServiceResult> {
  const context = await remoteContext("catalog.write");
  if (!context.ok) return context.failure;
  const { supabase } = context;

  const input = normalizeCategoryInput(raw);
  const rule = checkCategory(input);
  if (!rule.ok) return rule;
  const depth = await depthError(supabase, categoryId, input.parentId);
  if (depth) return depth;

  const { error, count } = await supabase
    .from("categories")
    .update(categoryColumns(input), { count: "exact" })
    .eq("id", categoryId)
    .is("deleted_at", null);
  if (error) return catalogFailure(error, "Editar categories");
  if (count === 0) return { ok: false, code: "notFound" };
  return storeChanged(undefined);
}

export async function setCategoryActiveRemote(categoryId: string, isActive: boolean): Promise<ServiceResult> {
  const context = await remoteContext("catalog.write");
  if (!context.ok) return context.failure;

  const { error, count } = await context.supabase
    .from("categories")
    .update({ is_active: isActive }, { count: "exact" })
    .eq("id", categoryId)
    .is("deleted_at", null);
  if (error) return dbFailure(error, "Actualizar categories");
  if (count === 0) return { ok: false, code: "notFound" };
  return storeChanged(undefined);
}

/** Registra la foto ya subida (o `null` para quitarla) y borra la anterior. */
export async function setCategoryImageRemote(categoryId: string, imagePath: string | null): Promise<ServiceResult> {
  const context = await remoteContext("catalog.write");
  if (!context.ok) return context.failure;
  const { supabase } = context;

  if (imagePath !== null && !isCatalogImagePath(imagePath, "categories", categoryId)) return { ok: false, code: "imageInvalid" };

  const current = await supabase.from("categories").select("image_path").eq("id", categoryId).maybeSingle<{ image_path: string | null }>();
  if (current.error) return dbFailure(current.error, "Leer categories");
  if (!current.data) return { ok: false, code: "notFound" };

  const { error } = await supabase.from("categories").update({ image_path: imagePath }).eq("id", categoryId);
  if (error) return dbFailure(error, "Actualizar categories");

  const old = current.data.image_path;
  if (old && old !== imagePath) await removeObjects(supabase, [old]);
  return storeChanged(undefined);
}

// ---------------------------------------------------------------------------
// Productos
// ---------------------------------------------------------------------------

/**
 * Alta de producto (migración catalog_review):
 * - Sin prices.write no se envía precio ni perfil fiscal (la base asigna el
 *   predeterminado) y el producto nace en borrador, inactivo.
 * - Crear un producto activo equivale a publicarlo: exige catalog.publish y precio.
 * La base vuelve a exigir todo esto (products_guard_review y restricciones).
 */
export async function createProductRemote(raw: ProductInput): Promise<ServiceResult<{ id: string }>> {
  const context = await remoteContext("catalog.write");
  if (!context.ok) return context.failure;
  const { account } = context;

  const input = normalizeProductInput(raw);
  const rule = checkProduct(input);
  if (!rule.ok) return rule;
  const canPrice = account.permissions.includes("prices.write");
  if (!canPrice && (input.priceCents !== null || input.compareAtPriceCents !== null || input.taxProfileId !== null)) {
    return { ok: false, code: "pricesForbidden" };
  }
  let publicationStatus: ProductPublication = "draft";
  if (input.isActive) {
    const publish = checkPublish({ publicationStatus: "draft", priceCents: input.priceCents }, account.permissions.includes("catalog.publish"));
    if (!publish.ok) return publish;
    publicationStatus = "published";
  }

  const { data, error } = await context.supabase
    .from("products")
    .insert({ ...productColumns(input), publication_status: publicationStatus })
    .select("id")
    .single<{ id: string }>();
  if (error) return catalogFailure(error, "Crear products");
  return storeChanged({ id: data.id });
}

export async function updateProductRemote(productId: string, raw: ProductInput): Promise<ServiceResult> {
  const context = await remoteContext("catalog.write");
  if (!context.ok) return context.failure;
  const { supabase, account } = context;

  const input = normalizeProductInput(raw);
  const rule = checkProduct(input);
  if (!rule.ok) return rule;

  // Precio y perfil fiscal requieren prices.write (V2 10.1); la base lo
  // vuelve a exigir con el trigger products_guard_prices.
  const current = await supabase
    .from("products")
    .select("price_cents, compare_at_price_cents, tax_profile_id, publication_status")
    .eq("id", productId)
    .is("deleted_at", null)
    .maybeSingle<{ price_cents: number | string | null; compare_at_price_cents: number | string | null; tax_profile_id: string; publication_status: ProductPublication }>();
  if (current.error) return dbFailure(current.error, "Leer products");
  if (!current.data) return { ok: false, code: "notFound" };
  const taxProfileId = input.taxProfileId ?? current.data.tax_profile_id;
  const pricesChanged =
    centsOrNull(current.data.price_cents) !== input.priceCents ||
    centsOrNull(current.data.compare_at_price_cents) !== input.compareAtPriceCents ||
    current.data.tax_profile_id !== taxProfileId;
  if (pricesChanged && !account.permissions.includes("prices.write")) return { ok: false, code: "pricesForbidden" };

  // Activar un producto sin publicar = publicarlo (catalog.publish y precio).
  const extra: { publication_status?: ProductPublication } = {};
  if (input.isActive && current.data.publication_status !== "published") {
    const publish = checkPublish({ publicationStatus: current.data.publication_status, priceCents: input.priceCents }, account.permissions.includes("catalog.publish"));
    if (!publish.ok) return publish;
    extra.publication_status = "published";
  }

  const { error, count } = await supabase
    .from("products")
    .update({ ...productColumns(input, taxProfileId), ...extra }, { count: "exact" })
    .eq("id", productId)
    .is("deleted_at", null);
  if (error) return catalogFailure(error, "Editar products");
  if (count === 0) return { ok: false, code: "notFound" };
  return storeChanged(undefined);
}

export async function setProductAvailabilityRemote(productId: string, availability: ProductAvailability): Promise<ServiceResult> {
  const context = await remoteContext("catalog.write");
  if (!context.ok) return context.failure;

  const { error, count } = await context.supabase
    .from("products")
    .update({ availability }, { count: "exact" })
    .eq("id", productId)
    .is("deleted_at", null);
  if (error) return dbFailure(error, "Actualizar products");
  if (count === 0) return { ok: false, code: "notFound" };
  return storeChanged(undefined);
}

/** Activar o desactivar un producto publicado. Desactivar no toca pedidos ni historial. */
export async function setProductActiveRemote(productId: string, isActive: boolean): Promise<ServiceResult> {
  const context = await remoteContext("catalog.write");
  if (!context.ok) return context.failure;

  const current = await context.supabase
    .from("products")
    .select("publication_status")
    .eq("id", productId)
    .is("deleted_at", null)
    .maybeSingle<{ publication_status: ProductPublication }>();
  if (current.error) return dbFailure(current.error, "Leer products");
  if (!current.data) return { ok: false, code: "notFound" };
  const rule = checkActivation({ publicationStatus: current.data.publication_status }, isActive);
  if (!rule.ok) return rule;

  const { error, count } = await context.supabase
    .from("products")
    .update({ is_active: isActive }, { count: "exact" })
    .eq("id", productId)
    .is("deleted_at", null);
  if (error) return dbFailure(error, "Actualizar products");
  if (count === 0) return { ok: false, code: "notFound" };
  return storeChanged(undefined);
}

/** Borrador → pendiente de aprobación (lo hace quien edita el catálogo). */
export async function submitProductForReviewRemote(productId: string): Promise<ServiceResult> {
  const context = await remoteContext("catalog.write");
  if (!context.ok) return context.failure;
  const { error, count } = await context.supabase
    .from("products")
    .update({ publication_status: "pending_review" }, { count: "exact" })
    .eq("id", productId)
    .eq("publication_status", "draft")
    .is("deleted_at", null);
  if (error) return rpcFailure(error, "Enviar a aprobación");
  if (count === 0) return { ok: false, code: "notFound" };
  return ok(undefined);
}

/** Aprobar y publicar: exige catalog.publish y precio; el producto queda activo en la tienda. */
export async function publishProductRemote(productId: string): Promise<ServiceResult> {
  const context = await remoteContext("catalog.publish");
  if (!context.ok) return context.failure;
  const current = await context.supabase
    .from("products")
    .select("publication_status, price_cents")
    .eq("id", productId)
    .is("deleted_at", null)
    .maybeSingle<{ publication_status: ProductPublication; price_cents: number | string | null }>();
  if (current.error) return dbFailure(current.error, "Leer products");
  if (!current.data) return { ok: false, code: "notFound" };
  const rule = checkPublish({ publicationStatus: current.data.publication_status, priceCents: centsOrNull(current.data.price_cents) }, true);
  if (!rule.ok) return rule;

  const { error, count } = await context.supabase
    .from("products")
    .update({ publication_status: "published", is_active: true }, { count: "exact" })
    .eq("id", productId)
    .neq("publication_status", "published")
    .is("deleted_at", null);
  if (error) return rpcFailure(error, "Publicar producto");
  if (count === 0) return { ok: false, code: "notFound" };
  return storeChanged(undefined);
}

export async function updateProductPriceRemote(productId: string, priceCents: number): Promise<ServiceResult> {
  const context = await remoteContext("prices.write");
  if (!context.ok) return context.failure;
  const { supabase } = context;

  if (!Number.isInteger(priceCents) || priceCents <= 0) return { ok: false, code: "invalidPrice" };
  const current = await supabase
    .from("products")
    .select("compare_at_price_cents")
    .eq("id", productId)
    .is("deleted_at", null)
    .maybeSingle<{ compare_at_price_cents: number | string | null }>();
  if (current.error) return dbFailure(current.error, "Leer products");
  if (!current.data) return { ok: false, code: "notFound" };
  const compareAt = current.data.compare_at_price_cents;
  if (compareAt !== null && Number(compareAt) <= priceCents) return { ok: false, code: "compareAtPrice" };

  const { error } = await supabase.from("products").update({ price_cents: priceCents }).eq("id", productId);
  if (error) return dbFailure(error, "Actualizar products");
  return storeChanged(undefined);
}

// ---------------------------------------------------------------------------
// Fotografías de producto
// ---------------------------------------------------------------------------

export async function addProductImageRemote(productId: string, upload: ImageUpload): Promise<ServiceResult> {
  const context = await remoteContext("catalog.write");
  if (!context.ok) return context.failure;
  const { supabase } = context;

  if (!isCatalogImagePath(upload.storagePath, "products", productId)) return { ok: false, code: "imageInvalid" };
  const rule = checkImageAlt(upload.alt);
  if (!rule.ok) return rule;

  const existing = await supabase
    .from("product_images")
    .select("id", { count: "exact", head: true })
    .eq("product_id", productId);
  if (existing.error) return dbFailure(existing.error, "Leer product_images");
  const count = existing.count ?? 0;

  const alt = trimLocalized(upload.alt);
  const { error } = await supabase.from("product_images").insert({
    product_id: productId,
    storage_path: upload.storagePath,
    alt_es: alt.es,
    alt_en: alt.en,
    width: upload.width,
    height: upload.height,
    is_primary: count === 0,
    sort_order: count,
  });
  if (error) return dbFailure(error, "Crear product_images");
  return storeChanged(undefined);
}

export async function updateProductImageAltRemote(imageId: string, raw: Localized): Promise<ServiceResult> {
  const context = await remoteContext("catalog.write");
  if (!context.ok) return context.failure;

  const rule = checkImageAlt(raw);
  if (!rule.ok) return rule;
  const alt = trimLocalized(raw);
  const { error, count } = await context.supabase
    .from("product_images")
    .update({ alt_es: alt.es, alt_en: alt.en }, { count: "exact" })
    .eq("id", imageId);
  if (error) return dbFailure(error, "Editar product_images");
  if (count === 0) return { ok: false, code: "notFound" };
  return storeChanged(undefined);
}

export async function setPrimaryProductImageRemote(imageId: string): Promise<ServiceResult> {
  const context = await remoteContext("catalog.write");
  if (!context.ok) return context.failure;
  const { supabase } = context;

  const image = await supabase.from("product_images").select("product_id").eq("id", imageId).maybeSingle<{ product_id: string }>();
  if (image.error) return dbFailure(image.error, "Leer product_images");
  if (!image.data) return { ok: false, code: "notFound" };

  // Primero se quita la principal actual: el índice único parcial admite
  // una sola principal por producto.
  const unset = await supabase
    .from("product_images")
    .update({ is_primary: false })
    .eq("product_id", image.data.product_id)
    .eq("is_primary", true);
  if (unset.error) return dbFailure(unset.error, "Actualizar product_images");

  const { error } = await supabase.from("product_images").update({ is_primary: true }).eq("id", imageId);
  if (error) return dbFailure(error, "Actualizar product_images");
  return storeChanged(undefined);
}

export async function removeProductImageRemote(imageId: string): Promise<ServiceResult> {
  const context = await remoteContext("catalog.write");
  if (!context.ok) return context.failure;
  const { supabase } = context;

  const image = await supabase
    .from("product_images")
    .select("product_id, storage_path, is_primary")
    .eq("id", imageId)
    .maybeSingle<{ product_id: string; storage_path: string; is_primary: boolean }>();
  if (image.error) return dbFailure(image.error, "Leer product_images");
  if (!image.data) return { ok: false, code: "notFound" };

  const { error, count } = await supabase.from("product_images").delete({ count: "exact" }).eq("id", imageId);
  if (error) return dbFailure(error, "Borrar product_images");
  if (count === 0) return { ok: false, code: "notFound" };
  await removeObjects(supabase, [image.data.storage_path]);

  if (image.data.is_primary) {
    const next = await supabase
      .from("product_images")
      .select("id")
      .eq("product_id", image.data.product_id)
      .order("sort_order")
      .limit(1)
      .maybeSingle<{ id: string }>();
    if (next.data) await supabase.from("product_images").update({ is_primary: true }).eq("id", next.data.id);
  }
  return storeChanged(undefined);
}

// ---------------------------------------------------------------------------
// Secciones comerciales y costo estimado
// ---------------------------------------------------------------------------

export async function setProductHighlightsRemote(productId: string, wanted: ProductHighlight[]): Promise<ServiceResult> {
  const context = await remoteContext("catalog.write");
  if (!context.ok) return context.failure;
  const { supabase } = context;
  const clean = PRODUCT_HIGHLIGHTS.filter((highlight) => wanted.includes(highlight));

  const current = await supabase.from("product_highlights").select("highlight").eq("product_id", productId).returns<Array<{ highlight: ProductHighlight }>>();
  if (current.error) return dbFailure(current.error, "Leer product_highlights");
  const existing = current.data.map((row) => row.highlight);

  const toRemove = existing.filter((highlight) => !clean.includes(highlight));
  if (toRemove.length > 0) {
    const removed = await supabase.from("product_highlights").delete().eq("product_id", productId).in("highlight", toRemove);
    if (removed.error) return dbFailure(removed.error, "Borrar product_highlights");
  }
  const toAdd = clean.filter((highlight) => !existing.includes(highlight));
  if (toAdd.length > 0) {
    const added = await supabase.from("product_highlights").insert(toAdd.map((highlight) => ({ product_id: productId, highlight, sort_order: 0 })));
    if (added.error) return dbFailure(added.error, "Insertar product_highlights");
  }
  return storeChanged(undefined);
}

type CostDbRow = { product_id: string; estimated_cost_cents: number; preferred_supplier: string | null; updated_at: string };

export async function getProductCostRemote(productId: string): Promise<ServiceResult<ProductCostEstimate | null>> {
  const context = await remoteContext("costs.read");
  if (!context.ok) return context.failure;
  const { data, error } = await context.supabase
    .from("product_cost_estimates")
    .select("product_id, estimated_cost_cents, preferred_supplier, updated_at")
    .eq("product_id", productId)
    .maybeSingle<CostDbRow>();
  if (error) return dbFailure(error, "Leer product_cost_estimates");
  return ok(
    data
      ? { productId: data.product_id, estimatedCostCents: Number(data.estimated_cost_cents), preferredSupplier: data.preferred_supplier, updatedAt: data.updated_at }
      : null,
  );
}

/** Precio de compra de todos los productos (product_id → centavos) para el listado. Solo costs.read; RLS filtra igual. */
export async function listProductCostsRemote(): Promise<ServiceResult<Record<string, number>>> {
  const context = await remoteContext("costs.read");
  if (!context.ok) return context.failure;
  const { data, error } = await context.supabase.from("product_cost_estimates").select("product_id, estimated_cost_cents");
  if (error) return dbFailure(error, "Leer product_cost_estimates");
  return ok(Object.fromEntries((data ?? []).map((row) => [row.product_id as string, Number(row.estimated_cost_cents)])));
}

/** Alta o cambio del costo estimado (upsert por product_id). Solo costs.write. */
export async function setProductCostRemote(productId: string, input: ProductCostInput): Promise<ServiceResult> {
  const context = await remoteContext("costs.write");
  if (!context.ok) return context.failure;
  if (!Number.isInteger(input.estimatedCostCents) || input.estimatedCostCents < 0) return { ok: false, code: "invalidValue" };
  const { error } = await context.supabase.from("product_cost_estimates").upsert(
    {
      product_id: productId,
      estimated_cost_cents: input.estimatedCostCents,
      preferred_supplier: cleanText(input.preferredSupplier),
      updated_by: context.account.id,
    },
    { onConflict: "product_id" },
  );
  if (error) return dbFailure(error, "Guardar product_cost_estimates");
  return ok(undefined);
}
