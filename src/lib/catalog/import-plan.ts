/**
 * Plan de importación de una fila del CSV contra el producto actual.
 *
 * Código puro (sin base de datos) para poder probarlo. El servidor lo usa
 * para decidir qué escribir:
 *
 * - Producto existente: parte de sus valores actuales y solo sobrescribe las
 *   columnas obligatorias y las opcionales presentes en el archivo. Se
 *   escriben únicamente los campos que cambian (`changes`); si nada cambia,
 *   no se escribe nada.
 * - Celdas vacías en is_active, availability, sort_order y precio de compra
 *   conservan el valor actual; un SKU vacío (fila con id) también.
 * - El precio de compra vive en product_cost_estimates y nunca se borra
 *   desde la importación.
 */
import { checkProduct } from "@/lib/business-rules";
import type { CatalogImportRow } from "./csv";

/** Columnas de `products` que la importación puede escribir. */
export type ProductColumns = {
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
  price_cents: number;
  compare_at_price_cents: number | null;
  availability: "available" | "unavailable" | "discontinued";
  max_per_order: number | null;
  is_active: boolean;
  sort_order: number;
};

export type CurrentProduct = ProductColumns & { id: string };

export type CurrentCost = { estimated_cost_cents: number; preferred_supplier: string | null };

export type CostColumns = { estimated_cost_cents: number; preferred_supplier: string | null };

export type RowPlan =
  | {
      ok: true;
      action: "create" | "update" | "unchanged";
      /** Fila completa deseada (en altas, todo lo que se inserta). */
      values: ProductColumns;
      /** Solo los campos que cambian (vacío si no cambia nada del producto). */
      changes: Partial<ProductColumns>;
      /** Cambia precio, precio tachado o perfil fiscal (requiere prices.write). */
      pricesChanged: boolean;
      /** Alta o cambio del precio de compra (requiere costs.write); `null` si no cambia. */
      cost: CostColumns | null;
    }
  | { ok: false; code: string };

const PRICE_FIELDS: Array<keyof ProductColumns> = ["price_cents", "compare_at_price_cents", "tax_profile_id"];

export function planCatalogRow(
  row: CatalogImportRow,
  current: CurrentProduct | null,
  refs: { categoryId: string; taxProfileId: string; currentCost: CurrentCost | null },
): RowPlan {
  const has = (column: CatalogImportRow["provided"][number]) => row.provided.includes(column);
  const base: ProductColumns = current
    ? stripId(current)
    : {
        category_id: refs.categoryId,
        tax_profile_id: refs.taxProfileId,
        slug: row.slug,
        sku: null,
        name_es: "",
        name_en: "",
        description_es: null,
        description_en: null,
        brand: null,
        unit_label_es: "",
        unit_label_en: "",
        price_cents: row.priceCents,
        compare_at_price_cents: null,
        availability: "available",
        max_per_order: null,
        is_active: true,
        sort_order: 0,
      };

  const values: ProductColumns = {
    ...base,
    category_id: refs.categoryId,
    tax_profile_id: refs.taxProfileId,
    sku: row.sku ? row.sku : base.sku,
    name_es: row.name.es,
    name_en: row.name.en,
    unit_label_es: row.unitLabel.es,
    unit_label_en: row.unitLabel.en,
    price_cents: row.priceCents,
  };
  // Un producto existente conserva su slug (su URL) salvo que el archivo traiga otro.
  if (!current || row.slugGiven) values.slug = row.slug;
  if (has("compare_at_price_mxn")) values.compare_at_price_cents = row.compareAtPriceCents;
  if (has("brand")) values.brand = row.brand;
  if (has("description_es")) values.description_es = row.description.es || null;
  if (has("description_en")) values.description_en = row.description.en || null;
  if (has("max_per_order")) values.max_per_order = row.maxPerOrder;
  if (row.availability !== null) values.availability = row.availability;
  if (row.isActive !== null) values.is_active = row.isActive;
  if (row.sortOrder !== null) values.sort_order = row.sortOrder;

  const rule = checkProduct({
    slug: values.slug,
    sku: values.sku,
    name: { es: values.name_es, en: values.name_en },
    unitLabel: { es: values.unit_label_es, en: values.unit_label_en },
    priceCents: values.price_cents,
    compareAtPriceCents: values.compare_at_price_cents,
    maxPerOrder: values.max_per_order,
    sortOrder: values.sort_order,
  });
  if (!rule.ok) return { ok: false, code: rule.code };

  const changes: Partial<ProductColumns> = {};
  for (const key of Object.keys(values) as Array<keyof ProductColumns>) {
    if (!current || values[key] !== current[key]) (changes as Record<string, unknown>)[key] = values[key];
  }
  const pricesChanged = PRICE_FIELDS.some((key) => key in changes);

  // Precio de compra: solo si la fila trae un valor; el proveedor solo si trae la columna.
  let cost: CostColumns | null = null;
  const wantedCost = row.estimatedCostCents ?? refs.currentCost?.estimated_cost_cents ?? null;
  if (wantedCost !== null) {
    const wanted: CostColumns = {
      estimated_cost_cents: wantedCost,
      preferred_supplier: has("preferred_supplier") ? row.preferredSupplier : (refs.currentCost?.preferred_supplier ?? null),
    };
    const same =
      refs.currentCost !== null &&
      refs.currentCost.estimated_cost_cents === wanted.estimated_cost_cents &&
      (refs.currentCost.preferred_supplier ?? null) === wanted.preferred_supplier;
    if (!same) cost = wanted;
  }

  const action = !current ? "create" : Object.keys(changes).length > 0 || cost ? "update" : "unchanged";
  return { ok: true, action, values, changes, pricesChanged, cost };
}

function stripId(product: CurrentProduct): ProductColumns {
  const { id: _id, ...rest } = product;
  void _id;
  return rest;
}
