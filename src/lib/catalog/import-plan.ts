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
 * - Celdas vacías en is_active, availability, sort_order, precio de compra y
 *   (en filas con id) precio de venta conservan el valor actual; un SKU vacío
 *   (fila con id) también.
 * - Publicación (migración catalog_review): activar un producto que no está
 *   publicado equivale a publicarlo; exige catalog.publish y precio. Sin eso
 *   queda inactivo, como en la importación anterior.
 * - El precio de compra vive en product_cost_estimates y nunca se borra
 *   desde la importación.
 */
import { checkProduct } from "@/lib/business-rules";
import type { CatalogImportRow } from "./csv";

export type PublicationStatus = "draft" | "pending_review" | "published";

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
  price_cents: number | null;
  compare_at_price_cents: number | null;
  availability: "available" | "unavailable" | "discontinued";
  max_per_order: number | null;
  is_active: boolean;
  sort_order: number;
  publication_status: PublicationStatus;
};

export type CurrentProduct = ProductColumns & { id: string };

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
      /** Nuevo precio de compra en centavos (requiere costs.write); `null` si no cambia. */
      purchasePriceCents: number | null;
    }
  | { ok: false; code: string };

const PRICE_FIELDS: Array<keyof ProductColumns> = ["price_cents", "compare_at_price_cents", "tax_profile_id"];

export function planCatalogRow(
  row: CatalogImportRow,
  current: CurrentProduct | null,
  refs: { categoryId: string; taxProfileId: string; currentPurchaseCents: number | null; canPublish: boolean },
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
        price_cents: null,
        compare_at_price_cents: null,
        availability: "available",
        max_per_order: null,
        is_active: true,
        sort_order: 0,
        publication_status: "draft",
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
    price_cents: row.priceCents ?? base.price_cents,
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

  // Activo = publicado. Sin catalog.publish o sin precio, el producto queda inactivo.
  if (values.is_active && values.publication_status !== "published") {
    if (refs.canPublish && values.price_cents !== null) values.publication_status = "published";
    else values.is_active = false;
  }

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

  // Precio de compra: solo si la fila trae un valor distinto del guardado.
  const purchasePriceCents =
    row.purchasePriceCents !== null && row.purchasePriceCents !== refs.currentPurchaseCents ? row.purchasePriceCents : null;

  const action = !current ? "create" : Object.keys(changes).length > 0 || purchasePriceCents !== null ? "update" : "unchanged";
  return { ok: true, action, values, changes, pricesChanged, purchasePriceCents };
}

function stripId(product: CurrentProduct): ProductColumns {
  const { id: _id, ...rest } = product;
  void _id;
  return rest;
}
