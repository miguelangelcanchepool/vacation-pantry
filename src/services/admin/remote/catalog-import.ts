"use server";

/**
 * Importación y exportación del catálogo comercial (CSV) con la sesión del
 * administrador: RLS, MFA, triggers de precios, de publicación y auditoría
 * aplican igual que en la edición manual.
 *
 * Importación:
 * - `apply = false`: solo revisa y devuelve lo que haría (vista previa).
 * - Reconoce el producto por `id` (archivo exportado) o, sin id, por SKU:
 *   los existentes se actualizan, nunca se duplican.
 * - Solo escribe los campos que cambian; las columnas opcionales que no
 *   vienen en el archivo no se tocan. Filas sin cambios no se escriben.
 * - Perfiles fiscales DEMO, inactivos o sin tasa: se rechazan al crear un
 *   producto o al cambiarle el perfil (V2 16: las tasas las define el
 *   contador). Un producto existente que conserva su perfil puede actualizarse.
 * - Publicación (catalog_review): activar = publicar, solo con catalog.publish
 *   y precio; sin eso el producto queda en borrador e inactivo.
 * - Precio de compra (purchase_price_mxn): va al costo privado del producto
 *   (product_cost_estimates, RLS costs.write). Sin ese permiso la fila que lo
 *   cambie se rechaza; vacío no modifica el costo guardado ni el proveedor.
 * - Nunca crea categorías ni toca pedidos, pagos, costos históricos de pedidos
 *   ni perfiles fiscales. Las fotos se suben desde la ficha del producto.
 *
 * Exportación: todos los productos no eliminados (activos, inactivos y
 * borradores) con su id, listos para editarse en Excel y volver a importarse.
 */
import { updateTag } from "next/cache";
import { buildCatalogCsv, isDemoTaxProfileCode, MAX_IMPORT_ROWS, type CatalogExportProduct, type CatalogImportRow } from "@/lib/catalog/csv";
import { planCatalogRow, type CurrentProduct } from "@/lib/catalog/import-plan";
import type { ServiceResult } from "../types";
import { dbFailure, ok, remoteContext, type RemoteClient } from "./guard";
import { readTaxProfiles } from "./tax-read";

export type ImportRowResult = {
  line: number;
  sku: string;
  action: "create" | "update" | "unchanged" | "error";
  code?: string;
};

export type ImportSummary = { applied: boolean; results: ImportRowResult[] };

export type CatalogExport = { csv: string; count: number; includesCosts: boolean };

const PRODUCT_COLUMNS =
  "id, category_id, tax_profile_id, slug, sku, name_es, name_en, description_es, description_en, brand, unit_label_es, unit_label_en, price_cents, compare_at_price_cents, availability, max_per_order, is_active, sort_order, publication_status";

type ProductDbRow = Omit<CurrentProduct, "price_cents" | "compare_at_price_cents" | "max_per_order" | "sort_order"> & {
  price_cents: number | string | null;
  compare_at_price_cents: number | string | null;
  max_per_order: number | string | null;
  sort_order: number | string;
};

type PurchaseDbRow = { product_id: string; estimated_cost_cents: number | string };

const PAGE = 1000;
const numOrNull = (value: number | string | null) => (value === null ? null : Number(value));

function toCurrent(row: ProductDbRow): CurrentProduct {
  return {
    ...row,
    price_cents: numOrNull(row.price_cents),
    compare_at_price_cents: numOrNull(row.compare_at_price_cents),
    max_per_order: numOrNull(row.max_per_order),
    sort_order: Number(row.sort_order),
  };
}

/** Lee todos los productos no eliminados, por páginas (PostgREST limita cada respuesta). */
async function readProducts(supabase: RemoteClient): Promise<{ data: CurrentProduct[] } | { error: { code?: string } }> {
  const all: CurrentProduct[] = [];
  for (let from = 0; ; from += PAGE) {
    const page = await supabase
      .from("products")
      .select(PRODUCT_COLUMNS)
      .is("deleted_at", null)
      .order("id")
      .range(from, from + PAGE - 1)
      .returns<ProductDbRow[]>();
    if (page.error) return { error: page.error };
    all.push(...page.data.map(toCurrent));
    if (page.data.length < PAGE) return { data: all };
  }
}

/** Precio de compra por producto (RLS: costs.read). */
async function readPurchasePrices(supabase: RemoteClient): Promise<{ data: Map<string, number> } | { error: { code?: string } }> {
  const all = new Map<string, number>();
  for (let from = 0; ; from += PAGE) {
    const page = await supabase
      .from("product_cost_estimates")
      .select("product_id, estimated_cost_cents")
      .order("product_id")
      .range(from, from + PAGE - 1)
      .returns<PurchaseDbRow[]>();
    if (page.error) return { error: page.error };
    for (const row of page.data) all.set(row.product_id, Number(row.estimated_cost_cents));
    if (page.data.length < PAGE) return { data: all };
  }
}

const noPurchases = () => Promise.resolve({ data: new Map<string, number>() });

export async function importCatalogRemote(rows: CatalogImportRow[], apply: boolean): Promise<ServiceResult<ImportSummary>> {
  const context = await remoteContext("catalog.write");
  if (!context.ok) return context.failure;
  const { supabase, account } = context;
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_IMPORT_ROWS) return { ok: false, code: "invalidValue" };

  const canPrice = account.permissions.includes("prices.write");
  // Importar crea productos con precio: publicados solo con catalog.publish
  // (si no, quedan en borrador e inactivos para que el Owner los apruebe).
  const canPublish = account.permissions.includes("catalog.publish");
  const canCost = account.permissions.includes("costs.write");

  const [categories, profiles, products, purchases] = await Promise.all([
    supabase.from("categories").select("id, slug").is("deleted_at", null),
    readTaxProfiles(supabase),
    readProducts(supabase),
    account.permissions.includes("costs.read") ? readPurchasePrices(supabase) : noPurchases(),
  ]);
  if (categories.error) return dbFailure(categories.error, "importCatalog/categories");
  if (!profiles.data) return dbFailure(profiles.error, "importCatalog/profiles");
  if ("error" in products) return dbFailure(products.error, "importCatalog/products");
  if ("error" in purchases) return dbFailure(purchases.error, "importCatalog/purchases");

  const categoryBySlug = new Map((categories.data ?? []).map((row) => [String(row.slug).toLowerCase(), String(row.id)]));
  const profileByCode = new Map(profiles.data.map((row) => [row.code.toUpperCase(), row]));
  const byId = new Map(products.data.map((row) => [row.id, row]));
  const bySku = new Map(products.data.filter((row) => row.sku).map((row) => [String(row.sku).toUpperCase(), row.id]));
  const slugOwner = new Map(products.data.map((row) => [row.slug, row.id]));
  const purchaseById = purchases.data;

  const results: ImportRowResult[] = [];
  let changed = false;
  for (const row of rows) {
    const fail = (code: string) => results.push({ line: row.line, sku: row.sku, action: "error", code });

    // 1. ¿Qué producto es? Por id (archivo exportado) o, sin id, por SKU.
    let current: CurrentProduct | null;
    if (row.id) {
      current = byId.get(row.id) ?? null;
      if (!current) {
        fail("productNotFound");
        continue;
      }
      const skuOwner = row.sku ? bySku.get(row.sku.toUpperCase()) : undefined;
      if (skuOwner && skuOwner !== current.id) {
        fail("duplicateSku");
        continue;
      }
    } else {
      const ownerId = bySku.get(row.sku.toUpperCase());
      current = ownerId ? (byId.get(ownerId) ?? null) : null;
    }
    if (!current && row.priceCents === null) {
      fail("required");
      continue;
    }

    // 2. Referencias: categoría y perfil fiscal existentes (nunca se crean).
    const categoryId = categoryBySlug.get(row.categorySlug);
    if (!categoryId) {
      fail("categoryNotFound");
      continue;
    }
    const profile = profileByCode.get(row.taxProfileCode.toUpperCase());
    if (!profile) {
      fail("taxProfileNotFound");
      continue;
    }
    const taxProfileId = String(profile.id);
    if (!current || current.tax_profile_id !== taxProfileId) {
      if (!profile.isActive) {
        fail("taxProfileNotFound");
        continue;
      }
      if (isDemoTaxProfileCode(String(profile.code))) {
        fail("taxProfileDemo");
        continue;
      }
      // Sin tasa vigente no se puede vender; la cuota por litro exige capturar
      // el contenido del producto en el portal (Perfiles fiscales → Clasificar).
      if (!profile.validFrom || profile.iepsQuotaMeasure === "liter") {
        fail("taxProfileNotReady");
        continue;
      }
    }

    // 3. Qué cambia, con las reglas del producto sobre la fila completa.
    const plan = planCatalogRow(row, current, {
      categoryId,
      taxProfileId,
      currentPurchaseCents: current ? (purchaseById.get(current.id) ?? null) : null,
      canPublish,
    });
    if (!plan.ok) {
      fail(plan.code);
      continue;
    }
    const owner = slugOwner.get(plan.values.slug);
    if (owner && owner !== current?.id) {
      fail("duplicateSlug");
      continue;
    }
    if (plan.pricesChanged && !canPrice) {
      fail("pricesForbidden");
      continue;
    }
    if (plan.purchasePriceCents !== null && (!canCost || !Number.isInteger(row.purchasePriceCents) || plan.purchasePriceCents < 0)) {
      fail(canCost ? "invalidValue" : "costsForbidden");
      continue;
    }

    // Solo los campos de products que cambian (en altas, la fila completa).
    const columns = { ...(current ? plan.changes : plan.values) };

    if (!apply) {
      results.push({ line: row.line, sku: row.sku, action: plan.action });
      if (!current) slugOwner.set(plan.values.slug, `new:${row.line}`);
      continue;
    }
    if (plan.action === "unchanged") {
      results.push({ line: row.line, sku: row.sku, action: "unchanged" });
      continue;
    }

    // 4. Escritura.
    let id = current?.id ?? "";
    if (Object.keys(columns).length > 0) {
      const write = current
        ? await supabase.from("products").update(columns).eq("id", current.id).select("id")
        : await supabase.from("products").insert(columns).select("id");
      if (write.error || !write.data?.length) {
        fail(write.error?.code === "23505" ? "duplicateSlug" : write.error?.code === "42501" || !write.error ? "forbidden" : "saveFailed");
        continue;
      }
      changed = true;
      id = String(write.data[0].id);
      if (current && current.slug !== plan.values.slug) slugOwner.delete(current.slug);
      slugOwner.set(plan.values.slug, id);
      if (plan.values.sku) bySku.set(plan.values.sku.toUpperCase(), id);
    }

    if (plan.purchasePriceCents !== null) {
      // Solo las columnas enviadas: el proveedor preferido guardado se conserva.
      const cost = await supabase
        .from("product_cost_estimates")
        .upsert({ product_id: id, estimated_cost_cents: row.purchasePriceCents, updated_by: account.id }, { onConflict: "product_id" });
      if (cost.error) {
        fail("costSaveFailed");
        continue;
      }
      purchaseById.set(id, plan.purchasePriceCents);
    }
    results.push({ line: row.line, sku: row.sku, action: plan.action });
  }

  // Vence el catálogo público: la siguiente visita a la tienda lee lo importado.
  if (changed) updateTag("catalog");
  return ok({ applied: apply, results });
}

/**
 * Exportación del catálogo: solo lectura (catalog.read). Incluye productos
 * activos, inactivos y borradores (no los eliminados) y, con costs.read, el
 * precio de compra. No escribe nada.
 */
export async function exportCatalogRemote(): Promise<ServiceResult<CatalogExport>> {
  const context = await remoteContext("catalog.read");
  if (!context.ok) return context.failure;
  const { supabase, account } = context;
  const includesCosts = account.permissions.includes("costs.read");

  const [categories, profiles, products, purchases] = await Promise.all([
    // Todas las categorías (también inactivas) para resolver el slug de cada producto.
    supabase.from("categories").select("id, slug"),
    readTaxProfiles(supabase),
    readProducts(supabase),
    includesCosts ? readPurchasePrices(supabase) : noPurchases(),
  ]);
  if (categories.error) return dbFailure(categories.error, "exportCatalog/categories");
  if (!profiles.data) return dbFailure(profiles.error, "exportCatalog/profiles");
  if ("error" in products) return dbFailure(products.error, "exportCatalog/products");
  if ("error" in purchases) return dbFailure(purchases.error, "exportCatalog/purchases");

  const categorySlug = new Map((categories.data ?? []).map((row) => [String(row.id), String(row.slug)]));
  const profileCode = new Map(profiles.data.map((row) => [String(row.id), row.code]));

  const rows: CatalogExportProduct[] = products.data
    .map((product) => ({
      id: product.id,
      sku: product.sku,
      slug: product.slug,
      categorySlug: categorySlug.get(product.category_id) ?? "",
      taxProfileCode: profileCode.get(product.tax_profile_id) ?? "",
      name: { es: product.name_es, en: product.name_en },
      unitLabel: { es: product.unit_label_es, en: product.unit_label_en },
      priceCents: product.price_cents,
      compareAtPriceCents: product.compare_at_price_cents,
      brand: product.brand,
      description: { es: product.description_es, en: product.description_en },
      maxPerOrder: product.max_per_order,
      availability: product.availability,
      isActive: product.is_active,
      sortOrder: product.sort_order,
      ...(includesCosts ? { purchasePriceCents: purchases.data.get(product.id) ?? null } : {}),
    }))
    .sort((a, b) => a.categorySlug.localeCompare(b.categorySlug) || a.sortOrder - b.sortOrder || a.name.es.localeCompare(b.name.es, "es"));

  return ok({ csv: buildCatalogCsv(rows, { includeCosts: includesCosts }), count: rows.length, includesCosts });
}
