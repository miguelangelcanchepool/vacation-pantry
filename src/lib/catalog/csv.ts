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
 *
 * Exportación → edición en Excel → importación: el archivo exportado lleva el
 * `id` de cada producto, así que al volver a importarlo se actualiza el mismo
 * producto (nunca se duplica). Las columnas opcionales que no vengan en el
 * archivo no se tocan.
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

/**
 * Columnas que la importación solo aplica si vienen en el encabezado: si
 * faltan, el producto existente conserva su valor.
 */
export const OPTIONAL_COLUMNS = [
  "slug",
  "compare_at_price_mxn",
  "brand",
  "description_es",
  "description_en",
  "max_per_order",
  "availability",
  "is_active",
  "sort_order",
] as const;
export type OptionalColumn = (typeof OPTIONAL_COLUMNS)[number];

/**
 * Columnas del archivo exportado. `id` identifica el producto al reimportar;
 * el precio de compra va junto al de venta para revisarlos lado a lado y solo
 * se exporta con costs.read. El proveedor preferido no se exporta: la
 * importación lo conserva.
 */
export const CATALOG_EXPORT_COLUMNS = [
  "id",
  "sku",
  "slug",
  "category_slug",
  "tax_profile_code",
  "name_es",
  "name_en",
  "unit_label_es",
  "unit_label_en",
  "purchase_price_mxn",
  "price_mxn",
  "compare_at_price_mxn",
  "brand",
  "description_es",
  "description_en",
  "max_per_order",
  "availability",
  "is_active",
  "sort_order",
] as const;
export type CatalogExportColumn = (typeof CATALOG_EXPORT_COLUMNS)[number];

/** Columnas privadas del costo (product_cost_estimates). */
export const COST_COLUMNS: readonly CatalogExportColumn[] = ["purchase_price_mxn"];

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
  // Nombre usado por la primera versión de la exportación.
  estimated_cost_mxn: "purchase_price_mxn",
};

export type CatalogImportRow = {
  line: number;
  /** Identificador del producto (archivo exportado); `null` en altas o archivos sin columna id. */
  id: string | null;
  /** Vacío solo si la fila trae `id` (producto existente sin SKU). */
  sku: string;
  slug: string;
  /** `false`: el slug se generó del nombre; un producto existente conserva el suyo. */
  slugGiven: boolean;
  categorySlug: string;
  taxProfileCode: string;
  name: { es: string; en: string };
  unitLabel: { es: string; en: string };
  /** `null` solo en filas con id: borrador sin precio (se conserva sin precio). */
  priceCents: number | null;
  compareAtPriceCents: number | null;
  /** Precio de compra al proveedor; null = la fila no lo trae (no se modifica). */
  purchasePriceCents: number | null;
  brand: string | null;
  description: { es: string; en: string };
  maxPerOrder: number | null;
  /** `null`: celda vacía (se conserva el valor actual; en altas, "available"). */
  availability: "available" | "unavailable" | "discontinued" | null;
  /** `null`: celda vacía (se conserva el valor actual; en altas, activo). */
  isActive: boolean | null;
  /** `null`: celda vacía (se conserva el orden actual; en altas, 0). */
  sortOrder: number | null;
  /** Columnas opcionales presentes en el archivo: las demás no se tocan. */
  provided: OptionalColumn[];
};

export type CatalogRowError = { line: number; sku: string | null; code: string; column?: string };

/** CSV (RFC 4180): comillas dobles, comas o punto y coma, saltos CRLF/LF. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "");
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

/**
 * Texto de un archivo subido: UTF-8 (con o sin BOM); si no lo es, Windows-1252,
 * que es como Excel guarda «CSV (delimitado por comas)» en Windows. Así los
 * acentos no se pierden aunque no se elija «CSV UTF-8».
 */
export function decodeCsvBytes(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/**
 * "1,234.50", "1234.5", "1234" → centavos; null si no es un importe válido.
 * "14,5" o "14,50" (coma seguida de 1 o 2 dígitos) se lee como coma decimal,
 * como lo guarda Excel en configuraciones regionales con punto y coma.
 */
export function parsePriceToCents(value: string): number | null {
  const trimmed = value.trim().replace(/^\$/, "").trim();
  const clean = /^\d{1,7},\d{1,2}$/.test(trimmed) ? trimmed.replace(",", ".") : trimmed.replace(/,/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

/** Centavos → "1234.50" (punto decimal, sin separador de miles). */
export function centsToPrice(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKU = /^[A-Za-z0-9._-]{1,60}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BOOL_TRUE = new Set(["1", "true", "si", "sí", "yes", "activo", "verdadero"]);
const BOOL_FALSE = new Set(["0", "false", "no", "inactivo", "falso"]);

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

  const provided = OPTIONAL_COLUMNS.filter((column) => header.includes(column));
  const seenId = new Set<string>();
  const seenSku = new Set<string>();
  const seenSlug = new Set<string>();
  table.slice(1).forEach((cells, offset) => {
    const line = offset + 2;
    const get = (column: string) => (header.includes(column) ? (cells[header.indexOf(column)] ?? "").trim() : "");
    const sku = get("sku");
    const fail = (code: string, column?: string) => errors.push({ line, sku: sku || null, code, column });

    const idRaw = get("id");
    if (idRaw && !UUID.test(idRaw)) return fail("invalidValue", "id");
    const id = idRaw ? idRaw.toLowerCase() : null;
    if (id && seenId.has(id)) return fail("duplicateInFile", "id");
    if (id) seenId.add(id);

    // Un producto existente sin SKU se reconoce por su id y se queda sin SKU.
    if (sku || !id) {
      if (!SKU.test(sku)) return fail("invalidValue", "sku");
      if (seenSku.has(sku.toUpperCase())) return fail("duplicateInFile", "sku");
      seenSku.add(sku.toUpperCase());
    }

    // Con id, el precio de venta puede venir vacío: borrador sin precio (migración catalog_review).
    for (const column of REQUIRED_COLUMNS) {
      if (column === "sku" || (column === "price_mxn" && id)) continue;
      if (!get(column)) return fail("required", column);
    }

    const slugGiven = get("slug") !== "";
    const slug = get("slug") || slugify(`${get("name_es")} ${get("unit_label_es")}`).slice(0, 80);
    if (!SLUG.test(slug)) return fail("invalidValue", "slug");
    if (seenSlug.has(slug)) return fail("duplicateInFile", "slug");
    seenSlug.add(slug);

    const priceRaw = get("price_mxn");
    const priceCents = priceRaw ? parsePriceToCents(priceRaw) : null;
    if (priceRaw && (priceCents === null || priceCents <= 0)) return fail("invalidValue", "price_mxn");
    const compareRaw = get("compare_at_price_mxn");
    const compareAtPriceCents = compareRaw ? parsePriceToCents(compareRaw) : null;
    if (compareRaw && (compareAtPriceCents === null || priceCents === null || compareAtPriceCents <= priceCents)) return fail("invalidValue", "compare_at_price_mxn");
    const purchaseRaw = get("purchase_price_mxn");
    const purchasePriceCents = purchaseRaw ? parsePriceToCents(purchaseRaw) : null;
    if (purchaseRaw && purchasePriceCents === null) return fail("invalidValue", "purchase_price_mxn");

    const maxRaw = get("max_per_order");
    const maxPerOrder = maxRaw ? Number(maxRaw) : null;
    if (maxPerOrder !== null && (!Number.isInteger(maxPerOrder) || maxPerOrder < 1 || maxPerOrder > 99)) return fail("invalidValue", "max_per_order");

    const availabilityRaw = get("availability").toLowerCase();
    if (availabilityRaw !== "" && availabilityRaw !== "available" && availabilityRaw !== "unavailable" && availabilityRaw !== "discontinued") {
      return fail("invalidValue", "availability");
    }
    const activeRaw = get("is_active").toLowerCase();
    if (activeRaw !== "" && !BOOL_TRUE.has(activeRaw) && !BOOL_FALSE.has(activeRaw)) return fail("invalidValue", "is_active");

    const sortRaw = get("sort_order");
    const sortOrder = sortRaw ? Number(sortRaw) : null;
    if (sortOrder !== null && (!Number.isInteger(sortOrder) || Math.abs(sortOrder) > 1_000_000)) return fail("invalidValue", "sort_order");

    rows.push({
      line,
      id,
      sku,
      slug,
      slugGiven,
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
      availability: availabilityRaw === "" ? null : (availabilityRaw as CatalogImportRow["availability"]),
      isActive: activeRaw === "" ? null : BOOL_TRUE.has(activeRaw),
      sortOrder,
      provided,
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

// ---------------------------------------------------------------------------
// Exportación
// ---------------------------------------------------------------------------

/** Producto tal como se exporta (valores de la base, sin transformar). */
export type CatalogExportProduct = {
  id: string;
  sku: string | null;
  slug: string;
  categorySlug: string;
  taxProfileCode: string;
  name: { es: string; en: string };
  unitLabel: { es: string; en: string };
  /** `null`: borrador sin precio. */
  priceCents: number | null;
  compareAtPriceCents: number | null;
  brand: string | null;
  description: { es: string | null; en: string | null };
  maxPerOrder: number | null;
  availability: string;
  isActive: boolean;
  sortOrder: number;
  /** Precio de compra; `undefined`: la cuenta no puede leer costos (no se exporta la columna). */
  purchasePriceCents?: number | null;
};

/** Escapa una celda: comillas si trae separador, comillas, saltos o espacios en los extremos. */
export function csvCell(value: string): string {
  return /[",;\r\n]|^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * CSV del catálogo listo para Excel: BOM UTF-8 (acentos correctos al abrirlo
 * con doble clic), saltos CRLF, punto decimal y valores que la importación
 * vuelve a leer sin cambios.
 */
export function buildCatalogCsv(products: CatalogExportProduct[], options: { includeCosts: boolean }): string {
  const columns = CATALOG_EXPORT_COLUMNS.filter((column) => options.includeCosts || !COST_COLUMNS.includes(column));
  const value = (product: CatalogExportProduct, column: CatalogExportColumn): string => {
    switch (column) {
      case "id": return product.id;
      case "sku": return product.sku ?? "";
      case "slug": return product.slug;
      case "category_slug": return product.categorySlug;
      case "tax_profile_code": return product.taxProfileCode;
      case "name_es": return product.name.es;
      case "name_en": return product.name.en;
      case "unit_label_es": return product.unitLabel.es;
      case "unit_label_en": return product.unitLabel.en;
      case "purchase_price_mxn": return product.purchasePriceCents == null ? "" : centsToPrice(product.purchasePriceCents);
      case "price_mxn": return product.priceCents === null ? "" : centsToPrice(product.priceCents);
      case "compare_at_price_mxn": return product.compareAtPriceCents === null ? "" : centsToPrice(product.compareAtPriceCents);
      case "brand": return product.brand ?? "";
      case "description_es": return product.description.es ?? "";
      case "description_en": return product.description.en ?? "";
      case "max_per_order": return product.maxPerOrder === null ? "" : String(product.maxPerOrder);
      case "availability": return product.availability;
      case "is_active": return product.isActive ? "1" : "0";
      case "sort_order": return String(product.sortOrder);
    }
  };
  const lines = [columns.join(","), ...products.map((product) => columns.map((column) => csvCell(value(product, column))).join(","))];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** Nombre del archivo: vacation-pantry-productos-AAAA-MM-DD.csv (fecha local). */
export function catalogExportFileName(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `vacation-pantry-productos-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.csv`;
}
