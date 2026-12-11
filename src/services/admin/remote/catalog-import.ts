"use server";

/**
 * Importación del catálogo comercial (CSV) con la sesión del administrador:
 * RLS, MFA, triggers de precios y auditoría aplican igual que en la edición
 * manual. Crea productos nuevos y actualiza los existentes por SKU.
 *
 * - `apply = false`: solo revisa y devuelve lo que haría (vista previa).
 * - Perfiles fiscales DEMO o inactivos: la fila se rechaza (V2 16: las tasas
 *   las define el contador; los perfiles de demostración no se usan en
 *   operación real).
 * - Las fotos se suben después desde la ficha del producto.
 * - Precio de compra (purchase_price_mxn): va al costo privado del producto
 *   (product_cost_estimates, RLS costs.write). Sin ese permiso la fila que lo
 *   traiga se rechaza; vacío no modifica el costo guardado.
 */
import { updateTag } from "next/cache";
import { checkProduct } from "@/lib/business-rules";
import { isDemoTaxProfileCode, MAX_IMPORT_ROWS, type CatalogImportRow } from "@/lib/catalog/csv";
import type { ServiceResult } from "../types";
import { dbFailure, ok, remoteContext } from "./guard";
import { readTaxProfiles } from "./tax-read";

export type ImportRowResult = {
  line: number;
  sku: string;
  action: "create" | "update" | "unchanged" | "error";
  code?: string;
};

export type ImportSummary = { applied: boolean; results: ImportRowResult[] };

type ExistingProduct = {
  id: string;
  sku: string;
  slug: string;
  price_cents: number | string | null;
  compare_at_price_cents: number | string | null;
  publication_status?: string;
  tax_profile_id: string;
};

export async function importCatalogRemote(rows: CatalogImportRow[], apply: boolean): Promise<ServiceResult<ImportSummary>> {
  const context = await remoteContext("catalog.write");
  if (!context.ok) return context.failure;
  const { supabase, account } = context;
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_IMPORT_ROWS) return { ok: false, code: "invalidValue" };

  const [categories, profiles, products] = await Promise.all([
    supabase.from("categories").select("id, slug").is("deleted_at", null),
    readTaxProfiles(supabase),
    supabase.from("products").select("id, sku, slug, price_cents, compare_at_price_cents, tax_profile_id, publication_status").is("deleted_at", null),
  ]);
  for (const result of [categories, profiles, products]) if (result.error) return dbFailure(result.error, "importCatalog/read");
  if (!profiles.data) return dbFailure(null, "importCatalog/read");

  const categoryBySlug = new Map((categories.data ?? []).map((row) => [String(row.slug).toLowerCase(), String(row.id)]));
  const profileByCode = new Map(profiles.data.map((row) => [row.code.toUpperCase(), row]));
  const existing = (products.data ?? []) as ExistingProduct[];
  const bySku = new Map(existing.filter((row) => row.sku).map((row) => [row.sku.toUpperCase(), row]));
  const slugOwner = new Map(existing.map((row) => [row.slug, row.id]));
  const canPrice = account.permissions.includes("prices.write");
  // Importar crea productos con precio: publicados solo con catalog.publish
  // (si no, quedan en borrador e inactivos para que el Owner los apruebe).
  const canPublish = account.permissions.includes("catalog.publish");
  const canCost = account.permissions.includes("costs.write");

  const results: ImportRowResult[] = [];
  let changed = false;
  for (const row of rows) {
    const fail = (code: string) => results.push({ line: row.line, sku: row.sku, action: "error", code });
    const categoryId = categoryBySlug.get(row.categorySlug);
    if (!categoryId) {
      fail("categoryNotFound");
      continue;
    }
    const profile = profileByCode.get(row.taxProfileCode.toUpperCase());
    if (!profile || !profile.isActive) {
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

    const current = bySku.get(row.sku.toUpperCase());
    const owner = slugOwner.get(row.slug);
    if (owner && owner !== current?.id) {
      fail("duplicateSlug");
      continue;
    }
    const input = {
      categoryId,
      taxProfileId: String(profile.id),
      slug: row.slug,
      sku: row.sku,
      name: row.name,
      description: row.description,
      brand: row.brand,
      unitLabel: row.unitLabel,
      priceCents: row.priceCents,
      compareAtPriceCents: row.compareAtPriceCents,
      availability: row.availability,
      maxPerOrder: row.maxPerOrder,
      sortOrder: 0,
      isActive: row.isActive,
    };
    const rule = checkProduct(input);
    if (!rule.ok) {
      fail(rule.code);
      continue;
    }

    const pricesChanged =
      !current ||
      (current.price_cents === null ? null : Number(current.price_cents)) !== row.priceCents ||
      (current.compare_at_price_cents === null ? null : Number(current.compare_at_price_cents)) !== row.compareAtPriceCents ||
      current.tax_profile_id !== input.taxProfileId;
    if (pricesChanged && !canPrice) {
      fail("pricesForbidden");
      continue;
    }
    if (row.purchasePriceCents !== null && (!canCost || !Number.isInteger(row.purchasePriceCents) || row.purchasePriceCents < 0)) {
      fail(canCost ? "invalidValue" : "costsForbidden");
      continue;
    }

    const columns = {
      category_id: input.categoryId,
      tax_profile_id: input.taxProfileId,
      slug: input.slug,
      sku: input.sku,
      name_es: input.name.es,
      name_en: input.name.en,
      description_es: input.description.es || null,
      description_en: input.description.en || null,
      brand: input.brand,
      unit_label_es: input.unitLabel.es,
      unit_label_en: input.unitLabel.en,
      price_cents: input.priceCents,
      compare_at_price_cents: input.compareAtPriceCents,
      availability: input.availability,
      max_per_order: input.maxPerOrder,
      is_active: input.isActive && (current ? current.publication_status === "published" || canPublish : canPublish),
      ...(current
        ? current.publication_status !== "published" && input.isActive && canPublish ? { publication_status: "published" } : {}
        : { publication_status: canPublish && input.isActive ? "published" : "draft" }),
    };

    if (!apply) {
      results.push({ line: row.line, sku: row.sku, action: current ? "update" : "create" });
      slugOwner.set(row.slug, current?.id ?? `new:${row.sku}`);
      continue;
    }
    const write = current
      ? await supabase.from("products").update(columns).eq("id", current.id).select("id")
      : await supabase.from("products").insert(columns).select("id");
    if (write.error) {
      fail(write.error.code === "23505" ? "duplicateSlug" : write.error.code === "42501" ? "forbidden" : "saveFailed");
      continue;
    }
    changed = true;
    const id = String(write.data?.[0]?.id ?? "");
    slugOwner.set(row.slug, id);
    if (!current) bySku.set(row.sku.toUpperCase(), { id, sku: row.sku, slug: row.slug, price_cents: row.priceCents, compare_at_price_cents: row.compareAtPriceCents, tax_profile_id: input.taxProfileId, publication_status: String(columns.publication_status ?? "draft") });
    if (row.purchasePriceCents !== null) {
      // Solo las columnas enviadas: el proveedor preferido guardado se conserva.
      const cost = await supabase
        .from("product_cost_estimates")
        .upsert({ product_id: id, estimated_cost_cents: row.purchasePriceCents, updated_by: account.id }, { onConflict: "product_id" });
      if (cost.error) {
        fail("costSaveFailed");
        continue;
      }
    }
    results.push({ line: row.line, sku: row.sku, action: current ? "update" : "create" });
  }

  // Vence el catálogo público: la siguiente visita a la tienda lee lo importado.
  if (changed) updateTag("catalog");
  return ok({ applied: apply, results });
}
