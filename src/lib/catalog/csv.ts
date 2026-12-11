/**
 * Carga del catálogo comercial desde CSV (V2 4.1 y 6.1). Cada fila es un
 * producto independiente: cada tamaño o presentación va en su propia fila,
 * con su SKU, precio y unidad (no hay variantes).
 *
 * Precios (en pesos, con hasta 2 decimales; se guardan en centavos):
 * - price_mxn: precio de venta al público (el que ya usa la tienda).
 * - purchase_price_mxn: precio de compra al proveedor (opcional, nunca
 *   negativo). Se guarda en el costo privado del producto
 *   (product_cost_estimates): nunca llega a la tienda. Vacío = no se toca.
 *
 * Código puro (sin base de datos) para poder probarlo; la importación la hace
 * el servidor con la sesión del administrador.
 */
import { slugify } from "@/lib/business-rules/catalog";

export const CATALOG_CSV_COLUMNS = [
  "sku",
  "slug",
  "category_slug",
  "tax_profile_code",
  "name_es",
  "name_en",
  "unit_label_es",
  "unit_label_en",
  "price_mxn",
  "compare_at_price_mxn",
  "purchase_price_mxn",
  "brand",
  "description_es",
  "description_en",
  "max_per_order",
  "availability",
  "is_active",
] as const;

export const REQUIRED_COLUMNS = [
  "sku",
  "category_slug",
  "tax_profile_code",
  "name_es",
  "name_en",
  "unit_label_es",
  "unit_label_en",
  "price_mxn",
] as const;

export const MAX_IMPORT_ROWS = 1000;

/** Nombres alternativos aceptados en el encabezado (sale_price = price_mxn). */
const COLUMN_ALIASES: Record<string, string> = {
  sale_price: "price_mxn",
  sale_price_mxn: "price_mxn",
  purchase_price: "purchase_price_mxn",
};

export type CatalogImportRow = {
  line: number;
  sku: string;
  slug: string;
  categorySlug: string;
  taxProfileCode: string;
  name: { es: string; en: string };
  unitLabel: { es: string; en: string };
  priceCents: number;
  compareAtPriceCents: number | null;
  /** Precio de compra al proveedor; null = la fila no lo trae (no se modifica). */
  purchasePriceCents: number | null;
  brand: string | null;
  description: { es: string; en: string };
  maxPerOrder: number | null;
  availability: "available" | "unavailable" | "discontinued";
  isActive: boolean;
};

export type CatalogRowError = { line: number; sku: string | null; code: string; column?: string };

/** CSV (RFC 4180): comillas dobles, comas o punto y coma, saltos CRLF/LF. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^﻿/, "");
  const firstLine = source.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"' && field === "") {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
}

/** "1,234.50", "1234.5", "1234" → centavos; null si no es un importe válido. */
export function parsePriceToCents(value: string): number | null {
  const clean = value.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKU = /^[A-Za-z0-9._-]{1,60}$/;
const BOOL_TRUE = new Set(["", "1", "true", "si", "sí", "yes", "activo"]);
const BOOL_FALSE = new Set(["0", "false", "no", "inactivo"]);

/**
 * Convierte las filas del CSV en productos validados. Las reglas de la base
 * (categoría existente, perfil fiscal, SKU repetido) las revisa el servidor.
 */
export function readCatalogRows(table: string[][]): { rows: CatalogImportRow[]; errors: CatalogRowError[] } {
  const errors: CatalogRowError[] = [];
  const rows: CatalogImportRow[] = [];
  if (table.length === 0) return { rows, errors: [{ line: 1, sku: null, code: "emptyFile" }] };

  const header = table[0].map((cell) => {
    const name = cell.trim().toLowerCase();
    return COLUMN_ALIASES[name] ?? name;
  });
  const repeated = header.find((name, index) => name !== "" && header.indexOf(name) !== index);
  if (repeated) return { rows, errors: [{ line: 1, sku: null, code: "duplicateColumn", column: repeated }] };
  for (const column of REQUIRED_COLUMNS) {
    if (!header.includes(column)) errors.push({ line: 1, sku: null, code: "missingColumn", column });
  }
  if (errors.length) return { rows, errors };
  if (table.length - 1 > MAX_IMPORT_ROWS) return { rows, errors: [{ line: 1, sku: null, code: "tooManyRows" }] };

  const seenSku = new Set<string>();
  const seenSlug = new Set<string>();
  table.slice(1).forEach((cells, offset) => {
    const line = offset + 2;
    const get = (column: string) => (cells[header.indexOf(column)] ?? "").trim();
    const sku = get("sku");
    const fail = (code: string, column?: string) => errors.push({ line, sku: sku || null, code, column });

    if (!SKU.test(sku)) return fail("invalidValue", "sku");
    if (seenSku.has(sku.toUpperCase())) return fail("duplicateInFile", "sku");
    seenSku.add(sku.toUpperCase());

    for (const column of REQUIRED_COLUMNS) if (!get(column)) return fail("required", column);

    const slug = get("slug") || slugify(`${get("name_es")} ${get("unit_label_es")}`).slice(0, 80);
    if (!SLUG.test(slug)) return fail("invalidValue", "slug");
    if (seenSlug.has(slug)) return fail("duplicateInFile", "slug");
    seenSlug.add(slug);

    const priceCents = parsePriceToCents(get("price_mxn"));
    if (priceCents === null || priceCents <= 0) return fail("invalidValue", "price_mxn");
    const compareRaw = get("compare_at_price_mxn");
    const compareAtPriceCents = compareRaw ? parsePriceToCents(compareRaw) : null;
    if (compareRaw && (compareAtPriceCents === null || compareAtPriceCents <= priceCents)) return fail("invalidValue", "compare_at_price_mxn");
    const purchaseRaw = get("purchase_price_mxn");
    const purchasePriceCents = purchaseRaw ? parsePriceToCents(purchaseRaw) : null;
    if (purchaseRaw && purchasePriceCents === null) return fail("invalidValue", "purchase_price_mxn");

    const maxRaw = get("max_per_order");
    const maxPerOrder = maxRaw ? Number(maxRaw) : null;
    if (maxPerOrder !== null && (!Number.isInteger(maxPerOrder) || maxPerOrder < 1 || maxPerOrder > 99)) return fail("invalidValue", "max_per_order");

    const availability = (get("availability") || "available").toLowerCase();
    if (availability !== "available" && availability !== "unavailable" && availability !== "discontinued") {
      return fail("invalidValue", "availability");
    }
    const activeRaw = get("is_active").toLowerCase();
    if (!BOOL_TRUE.has(activeRaw) && !BOOL_FALSE.has(activeRaw)) return fail("invalidValue", "is_active");

    rows.push({
      line,
      sku,
      slug,
      categorySlug: get("category_slug").toLowerCase(),
      taxProfileCode: get("tax_profile_code"),
      name: { es: get("name_es"), en: get("name_en") },
      unitLabel: { es: get("unit_label_es"), en: get("unit_label_en") },
      priceCents,
      compareAtPriceCents,
      purchasePriceCents,
      brand: get("brand") || null,
      description: { es: get("description_es"), en: get("description_en") },
      maxPerOrder,
      availability,
      isActive: BOOL_TRUE.has(activeRaw),
    });
  });
  return { rows, errors };
}

/** Perfiles de demostración: nunca para operaciones reales. */
export { isDemoTaxProfileCode } from "@/lib/business-rules/taxes";

/** Plantilla con el encabezado y una fila de ejemplo. */
export function catalogCsvTemplate(): string {
  const example = [
    "AGU-CIEL-600",
    "",
    "aguas",
    "IVA16",
    "Agua natural",
    "Still water",
    "600 ml",
    "600 ml",
    "14.50",
    "",
    "9.80",
    "Ciel",
    "",
    "",
    "",
    "available",
    "1",
  ];
  return `${CATALOG_CSV_COLUMNS.join(",")}\n${example.join(",")}\n`;
}
