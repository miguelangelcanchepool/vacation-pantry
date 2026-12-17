import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildCatalogCsv,
  catalogExportFileName,
  decodeCsvBytes,
  parseCsv,
  parsePriceToCents,
  readCatalogRows,
  type CatalogExportProduct,
  type CatalogImportRow,
} from "../src/lib/catalog/csv";
import { planCatalogRow, type CurrentProduct } from "../src/lib/catalog/import-plan";

const CAT = "11111111-1111-4111-8111-111111111111";
const TAX = "22222222-2222-4222-8222-222222222222";
const ID_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ID_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ID_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ID_D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

/** Productos como están en la base (con el error: precio de venta < compra en A). */
const DB: CurrentProduct[] = [
  {
    id: ID_A, category_id: CAT, tax_profile_id: TAX, slug: "cafe-de-olla-500-g", sku: "CAF-OLLA-500",
    name_es: "Café de olla «Señorío»", name_en: "Spiced coffee, \"house\" blend", description_es: "Tostado medio,\ncon canela y piloncillo; ñ á é í ó ú",
    description_en: null, brand: "Señorío", unit_label_es: "500 g", unit_label_en: "500 g", price_cents: 8_550, compare_at_price_cents: null,
    availability: "available", max_per_order: 6, is_active: true, sort_order: 3, publication_status: "published",
  },
  {
    id: ID_B, category_id: CAT, tax_profile_id: TAX, slug: "agua-1-l", sku: "AGU-1L",
    name_es: "Agua", name_en: "Water", description_es: null, description_en: null, brand: null, unit_label_es: "1 l", unit_label_en: "1 l",
    price_cents: 123_450, compare_at_price_cents: 150_000, availability: "unavailable", max_per_order: null, is_active: false, sort_order: 0,
    publication_status: "published",
  },
  {
    // Producto capturado a mano sin SKU: se reconoce por id.
    id: ID_C, category_id: CAT, tax_profile_id: TAX, slug: "hielo-5-kg", sku: null,
    name_es: "Hielo", name_en: "Ice", description_es: null, description_en: null, brand: null, unit_label_es: "5 kg", unit_label_en: "5 kg",
    price_cents: 4_000, compare_at_price_cents: null, availability: "available", max_per_order: null, is_active: true, sort_order: 1,
    publication_status: "published",
  },
  {
    // Borrador del Encargado sin precio (migración catalog_review).
    id: ID_D, category_id: CAT, tax_profile_id: TAX, slug: "pan-dulce", sku: "PAN-1",
    name_es: "Pan dulce", name_en: "Sweet bread", description_es: null, description_en: null, brand: null, unit_label_es: "1 pza", unit_label_en: "1 pc",
    price_cents: null, compare_at_price_cents: null, availability: "available", max_per_order: null, is_active: false, sort_order: 0,
    publication_status: "draft",
  },
];
const PURCHASES = new Map([
  [ID_A, 12_000],
  [ID_B, 9_000],
]);

const toExport = (product: CurrentProduct): CatalogExportProduct => ({
  id: product.id, sku: product.sku, slug: product.slug, categorySlug: "cafe-y-te", taxProfileCode: "IVA16",
  name: { es: product.name_es, en: product.name_en }, unitLabel: { es: product.unit_label_es, en: product.unit_label_en },
  priceCents: product.price_cents, compareAtPriceCents: product.compare_at_price_cents, brand: product.brand,
  description: { es: product.description_es, en: product.description_en }, maxPerOrder: product.max_per_order,
  availability: product.availability, isActive: product.is_active, sortOrder: product.sort_order,
  purchasePriceCents: PURCHASES.get(product.id) ?? null,
});

const plan = (row: CatalogImportRow, canPublish = true) => {
  const current = DB.find((product) => product.id === row.id) ?? null;
  return planCatalogRow(row, current, { categoryId: CAT, taxProfileId: TAX, currentPurchaseCents: current ? (PURCHASES.get(current.id) ?? null) : null, canPublish });
};

const csv = buildCatalogCsv(DB.map(toExport), { includeCosts: true });

describe("Catálogo: exportación CSV", () => {
  it("UTF-8 con BOM, CRLF y una fila por producto (activos, inactivos y borradores)", () => {
    assert.ok(csv.startsWith("﻿id,sku,slug,"));
    assert.ok(csv.includes("\r\n"));
    const table = parseCsv(csv);
    assert.equal(table.length, 1 + DB.length);
    assert.deepEqual(table.slice(1).map((row) => row[0]), [ID_A, ID_B, ID_C, ID_D]);
  });

  it("precio de compra y de venta en su columna, con punto decimal", () => {
    const [header, a, b, , d] = parseCsv(csv);
    const col = (name: string) => header.indexOf(name);
    assert.equal(a[col("purchase_price_mxn")], "120.00");
    assert.equal(a[col("price_mxn")], "85.50");
    assert.equal(b[col("price_mxn")], "1234.50");
    assert.equal(b[col("compare_at_price_mxn")], "1500.00");
    assert.equal(b[col("is_active")], "0");
    assert.equal(b[col("availability")], "unavailable");
    assert.equal(d[col("price_mxn")], "");
    assert.equal(col("purchase_price_mxn") + 1, col("price_mxn"));
    assert.ok(!header.includes("preferred_supplier"));
  });

  it("acentos, comillas, comas y saltos de línea sobreviven a la ida y vuelta", () => {
    const { rows, errors } = readCatalogRows(parseCsv(csv));
    assert.deepEqual(errors, []);
    assert.equal(rows[0].name.es, "Café de olla «Señorío»");
    assert.equal(rows[0].name.en, 'Spiced coffee, "house" blend');
    assert.equal(rows[0].description.es, "Tostado medio,\ncon canela y piloncillo; ñ á é í ó ú");
    assert.equal(rows[0].purchasePriceCents, 12_000);
    assert.equal(rows[0].id, ID_A);
  });

  it("sin costs.read no exporta el precio de compra", () => {
    const header = parseCsv(buildCatalogCsv(DB.map(toExport), { includeCosts: false }))[0];
    assert.ok(!header.includes("purchase_price_mxn"));
    assert.ok(header.includes("price_mxn"));
  });

  it("nombre del archivo con la fecha local", () => {
    assert.equal(catalogExportFileName(new Date(2026, 11, 16, 23, 30)), "vacation-pantry-productos-2026-12-16.csv");
  });
});

describe("Catálogo: reimportación del archivo exportado", () => {
  it("el archivo sin editar no cambia nada (ni duplica), con o sin catalog.publish", () => {
    const { rows } = readCatalogRows(parseCsv(csv));
    for (const canPublish of [true, false]) {
      for (const row of rows) {
        const result = plan(row, canPublish);
        assert.ok(result.ok);
        assert.equal(result.action, "unchanged", `línea ${row.line}`);
        assert.deepEqual(result.changes, {});
        assert.equal(result.purchasePriceCents, null);
      }
    }
  });

  it("intercambiar precio de compra y venta solo cambia esos dos valores", () => {
    const table = parseCsv(csv);
    const [header] = table;
    const purchase = header.indexOf("purchase_price_mxn");
    const price = header.indexOf("price_mxn");
    const fixed = table.map((row, index) => (index === 1 ? row.map((cell, c) => (c === purchase ? row[price] : c === price ? row[purchase] : cell)) : row));
    const { rows, errors } = readCatalogRows(fixed);
    assert.deepEqual(errors, []);
    const result = plan(rows[0]);
    assert.ok(result.ok);
    assert.equal(result.action, "update");
    assert.deepEqual(result.changes, { price_cents: 12_000 });
    assert.equal(result.pricesChanged, true);
    assert.equal(result.purchasePriceCents, 8_550);
    const other = plan(rows[1]);
    assert.ok(other.ok);
    assert.equal(other.action, "unchanged");
  });

  it("archivos de la primera exportación (estimated_cost_mxn) siguen funcionando", () => {
    const old = csv.replace("purchase_price_mxn", "estimated_cost_mxn");
    const { rows, errors } = readCatalogRows(parseCsv(old));
    assert.deepEqual(errors, []);
    assert.equal(rows[0].purchasePriceCents, 12_000);
  });

  it("el mismo archivo guardado por Excel (punto y coma, coma decimal, Windows-1252) se lee igual", () => {
    const original = readCatalogRows(parseCsv(csv)).rows;
    const excel = parseCsv(csv)
      .map((row) => row.map((cell) => (/^\d+\.\d{2}$/.test(cell) ? cell.replace(".", ",") : cell)))
      .map((row) => row.map((cell) => (/[;"\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(";"))
      .join("\r\n");
    const bytes = Uint8Array.from([...excel].map((char) => { const code = char.charCodeAt(0); return code <= 0xff ? code : 0x3f; }));
    const reread = readCatalogRows(parseCsv(decodeCsvBytes(bytes))).rows;
    assert.equal(reread[0].name.es, original[0].name.es);
    assert.equal(reread[0].description.es, original[0].description.es);
    assert.equal(reread[1].priceCents, 123_450);
    assert.equal(reread[0].purchasePriceCents, 12_000);
  });

  it("columnas ausentes o celdas vacías conservan el valor actual", () => {
    // Archivo mínimo: sin slug, is_active, availability, brand ni descripciones.
    const minimal = [
      "id,sku,category_slug,tax_profile_code,name_es,name_en,unit_label_es,unit_label_en,price_mxn",
      `${ID_B},AGU-1L,cafe-y-te,IVA16,Agua,Water,1 l,1 l,1234.50`,
    ].join("\n");
    const { rows, errors } = readCatalogRows(parseCsv(minimal));
    assert.deepEqual(errors, []);
    const result = plan(rows[0]);
    assert.ok(result.ok);
    assert.equal(result.action, "unchanged");
    assert.equal(result.values.is_active, false);
    assert.equal(result.values.slug, "agua-1-l");
    assert.equal(result.values.compare_at_price_cents, 150_000);
    assert.equal(result.values.availability, "unavailable");
  });

  it("producto sin SKU: se reconoce por id y conserva el SKU vacío", () => {
    const { rows } = readCatalogRows(parseCsv(csv));
    assert.equal(rows[2].sku, "");
    const result = plan(rows[2]);
    assert.ok(result.ok);
    assert.equal(result.values.sku, null);
    assert.equal(result.action, "unchanged");
  });

  it("borrador sin precio: se conserva sin precio; activarlo exige catalog.publish y precio", () => {
    const table = parseCsv(csv);
    const [header] = table;
    const draft = 4;
    assert.equal(readCatalogRows(table).rows[3].priceCents, null);

    table[draft][header.indexOf("is_active")] = "1";
    const noPrice = plan(readCatalogRows(table).rows[3]);
    assert.ok(noPrice.ok);
    assert.equal(noPrice.values.is_active, false);
    assert.equal(noPrice.action, "unchanged");

    table[draft][header.indexOf("price_mxn")] = "25";
    const publisher = plan(readCatalogRows(table).rows[3], true);
    assert.ok(publisher.ok);
    assert.deepEqual(publisher.changes, { price_cents: 2_500, is_active: true, publication_status: "published" });

    const editor = plan(readCatalogRows(table).rows[3], false);
    assert.ok(editor.ok);
    assert.deepEqual(editor.changes, { price_cents: 2_500 });
  });

  it("sin id, el SKU y el precio siguen siendo obligatorios; id inválido o repetido se rechaza", () => {
    const head = "id,sku,category_slug,tax_profile_code,name_es,name_en,unit_label_es,unit_label_en,price_mxn";
    const { errors } = readCatalogRows(parseCsv([head, ",,c,IVA16,A,A,1,1,10", "x,S1,c,IVA16,A,A,1,1,10", `${ID_A},S2,c,IVA16,A,A,2,2,10`, `${ID_A},S3,c,IVA16,A,A,3,3,10`, ",S4,c,IVA16,A,A,4,4,"].join("\n")));
    assert.deepEqual(errors.map((error) => [error.line, error.code, error.column]), [
      [2, "invalidValue", "sku"],
      [3, "invalidValue", "id"],
      [5, "duplicateInFile", "id"],
      [6, "required", "price_mxn"],
    ]);
  });

  it("solo cambiar el precio de compra no requiere prices.write", () => {
    const table = parseCsv(csv);
    table[1][table[0].indexOf("purchase_price_mxn")] = "70.00";
    const result = plan(readCatalogRows(table).rows[0]);
    assert.ok(result.ok);
    assert.equal(result.pricesChanged, false);
    assert.deepEqual(result.changes, {});
    assert.equal(result.purchasePriceCents, 7_000);
  });

  it("precio de compra vacío no borra el costo existente", () => {
    const table = parseCsv(csv);
    table[1][table[0].indexOf("purchase_price_mxn")] = "";
    const result = plan(readCatalogRows(table).rows[0]);
    assert.ok(result.ok);
    assert.equal(result.purchasePriceCents, null);
  });

  it("importes con coma decimal o separador de miles", () => {
    assert.equal(parsePriceToCents("14,50"), 1450);
    assert.equal(parsePriceToCents("14,5"), 1450);
    assert.equal(parsePriceToCents("1,234"), 123400);
    assert.equal(parsePriceToCents("1.234,50"), null);
  });
});
