import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import { CATALOG_CSV_COLUMNS, catalogCsvTemplate, parseCsv, readCatalogRows } from "../src/lib/catalog/csv";

/**
 * Precio de compra (privado), plantilla CSV, costo histórico por línea y aviso
 * de tarjetas. Funciones puras y revisiones estáticas: sin base de datos.
 * Las pruebas de permisos con roles reales se hicieron en la base local.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const BASE = "sku,category_slug,tax_profile_code,name_es,name_en,unit_label_es,unit_label_en";
const row = (sku: string, rest: string) => `${sku},aguas,IVA16,Agua ${sku},Water ${sku},1 l,1 l,${rest}`;

describe("CSV: precio de compra y de venta", () => {
  it("la plantilla trae precio de venta y de compra y es válida", () => {
    assert.ok(CATALOG_CSV_COLUMNS.includes("price_mxn"));
    assert.ok(CATALOG_CSV_COLUMNS.includes("purchase_price_mxn"));
    const { rows, errors } = readCatalogRows(parseCsv(catalogCsvTemplate()));
    assert.deepEqual(errors, []);
    assert.equal(rows[0].priceCents, 1450);
    assert.equal(rows[0].purchasePriceCents, 980);
  });

  it("lee ambos precios en centavos; compra vacía = no se modifica", () => {
    const csv = [`${BASE},price_mxn,purchase_price_mxn`, row("A-1", "25.50,18.25"), row("A-2", "30,"), row("A-3", "12,0")].join("\n");
    const { rows, errors } = readCatalogRows(parseCsv(csv));
    assert.deepEqual(errors, []);
    assert.deepEqual(rows.map((r) => [r.sku, r.priceCents, r.purchasePriceCents]), [["A-1", 2550, 1825], ["A-2", 3000, null], ["A-3", 1200, 0]]);
  });

  it("acepta los nombres sale_price y purchase_price", () => {
    const csv = [`${BASE},sale_price,purchase_price`, row("B-1", "40.00,31.10")].join("\n");
    const { rows, errors } = readCatalogRows(parseCsv(csv));
    assert.deepEqual(errors, []);
    assert.equal(rows[0].priceCents, 4000);
    assert.equal(rows[0].purchasePriceCents, 3110);
  });

  it("archivos anteriores sin columna de compra siguen funcionando", () => {
    const { rows, errors } = readCatalogRows(parseCsv([`${BASE},price_mxn`, row("C-1", "10")].join("\n")));
    assert.deepEqual(errors, []);
    assert.equal(rows[0].purchasePriceCents, null);
  });

  it("errores claros: compra negativa o con formato incorrecto, venta faltante y columnas repetidas", () => {
    const csv = [
      `${BASE},price_mxn,purchase_price_mxn`,
      row("D-1", "10,-1"),
      row("D-2", "10,abc"),
      row("D-3", "10,1.234"),
      row("D-4", ",5"),
      row("D-5", "10,5"),
    ].join("\n");
    const { rows, errors } = readCatalogRows(parseCsv(csv));
    assert.deepEqual(rows.map((r) => r.sku), ["D-5"]);
    assert.deepEqual(errors.map((e) => [e.line, e.code, e.column]), [
      [2, "invalidValue", "purchase_price_mxn"],
      [3, "invalidValue", "purchase_price_mxn"],
      [4, "invalidValue", "purchase_price_mxn"],
      [5, "required", "price_mxn"],
    ]);
    const dup = readCatalogRows(parseCsv(`${BASE},price_mxn,sale_price\n${row("E-1", "1,1")}`));
    assert.deepEqual(dup.errors.map((e) => [e.code, e.column]), [["duplicateColumn", "price_mxn"]]);
  });

  it("SKU repetido en el archivo se rechaza (no duplica productos)", () => {
    const { errors } = readCatalogRows(parseCsv([`${BASE},price_mxn`, row("F-1", "10"), row("f-1", "11")].join("\n")));
    assert.deepEqual(errors.map((e) => [e.line, e.code]), [[3, "duplicateInFile"]]);
  });
});

describe("Importación: el precio de compra va al costo privado", () => {
  const importer = read("src/services/admin/remote/catalog-import.ts");
  it("exige costs.write y lo guarda en product_cost_estimates, nunca en products", () => {
    assert.match(importer, /const canCost = account\.permissions\.includes\("costs\.write"\);/);
    assert.match(importer, /fail\(canCost \? "invalidValue" : "costsForbidden"\)/);
    assert.match(importer, /\.from\("product_cost_estimates"\)\s*\.upsert\(\{ product_id: id, estimated_cost_cents: row\.purchasePriceCents, updated_by: account\.id \}, \{ onConflict: "product_id" \}\)/);
    const productColumns = importer.slice(importer.indexOf("const columns = {"), importer.indexOf("if (!apply)"));
    assert.doesNotMatch(productColumns, /purchase|cost/i);
  });
  it("la vista previa revisa el permiso antes de guardar nada", () => {
    assert.ok(importer.indexOf('"costsForbidden"') < importer.indexOf("if (!apply)"));
  });
});

describe("Formulario de producto", () => {
  const ui = read("src/components/admin/modules/catalog.tsx");
  it("precio de compra visible con costs.read y editable solo con costs.write", () => {
    assert.match(ui, /const costVisible = can\("costs\.read"\);/);
    assert.match(ui, /const costEditable = editable && can\("costs\.write"\);/);
    assert.match(ui, /catalogService\.setProductCost\(productId,/);
  });
  it("el precio de venta mantiene sus reglas (prices.write)", () => {
    assert.match(ui, /const pricesEditable = editable && can\("prices\.write"\);/);
  });
  it("si falla el precio de compra tras crear, el siguiente guardado actualiza y no duplica", () => {
    assert.match(ui, /const existingId = product\?\.id \?\? savedId;/);
    assert.match(ui, /setSavedId\(productId\);/);
  });
});

describe("Base de datos: costo histórico por línea", () => {
  const up = read("supabase/migrations/20261211002400_order_item_cost_estimates.sql");
  const down = read("supabase/rollbacks/20261211002400_order_item_cost_estimates.down.sql");
  it("es la última migración y es atómica", () => {
    const files = readdirSync(new URL("../supabase/migrations", import.meta.url)).sort();
    assert.equal(files.at(-1), "20261211002400_order_item_cost_estimates.sql");
    assert.match(up, /\nbegin;\n[\s\S]*\ncommit;\n$/);
  });
  it("no modifica tablas, funciones, importes ni líneas existentes", () => {
    assert.doesNotMatch(up, /alter table public\.(orders|order_items|products)|update public\.|delete from|drop /i);
    const replaced = [...up.matchAll(/create or replace function ([\w.]+)/g)].map((m) => m[1]);
    assert.deepEqual(replaced, ["private.record_order_item_cost_estimate"]);
  });
  it("solo líneas nuevas (AFTER INSERT) con el costo vigente; privado con costs.read", () => {
    assert.match(up, /after insert on public\.order_items/);
    assert.match(up, /select c\.estimated_cost_cents from public\.product_cost_estimates c where c\.product_id = new\.product_id/);
    assert.match(up, /revoke all on public\.order_item_cost_estimates from public, anon, authenticated;/);
    assert.match(up, /grant select on public\.order_item_cost_estimates to authenticated;/);
    assert.match(up, /using \(\(select private\.has_permission\('costs\.read'\)\)\)/);
    assert.doesNotMatch(up, /grant (insert|update|delete)|to anon/);
  });
  it("la reversa es transaccional y limpia su versión", () => {
    assert.match(down, /\nbegin;\n[\s\S]*drop table if exists public\.order_item_cost_estimates;[\s\S]*delete from supabase_migrations\.schema_migrations where version = '20261211002400';\n\ncommit;\n$/);
  });
  it("el catálogo público no lee costos", () => {
    const repo = read("src/lib/catalog/repository.ts");
    const reads = [...repo.matchAll(/\.from\("([a-z_]+)"\)\s*\.select\(\s*"([^"]*)"/g)].map((m) => `${m[1]}: ${m[2]}`);
    assert.ok(reads.some((r) => r.startsWith("public_catalog_products:")));
    for (const r of reads) assert.doesNotMatch(r, /cost|purchase/i);
  });
});

describe("Checkout: tarjeta próximamente (solo informativo)", () => {
  const flow = read("src/components/checkout/checkout-flow.tsx");
  const notice = flow.slice(flow.indexOf("Solo informativo"), flow.indexOf("</div>\n              )}", flow.indexOf("Solo informativo")));
  it("deshabilitada, sin name ni value: nunca se envía ni se selecciona", () => {
    assert.match(notice, /<input type="radio" disabled tabIndex=\{-1\} aria-hidden="true"/);
    assert.doesNotMatch(notice, /name=|value=|onChange|setPaymentMethod/);
  });
  it("la transferencia sigue siendo el único método: no se agrega ningún método de pago", () => {
    assert.doesNotMatch(flow, /"card"|stripe/i);
  });
  it("textos en español e inglés", () => {
    const es = JSON.parse(read("src/i18n/messages/es.json"));
    const en = JSON.parse(read("src/i18n/messages/en.json"));
    const find = (messages: Record<string, Record<string, unknown>>) => Object.values(messages).find((ns) => ns && typeof ns === "object" && "cardSoon" in ns)?.cardSoon;
    assert.deepEqual(find(es), { title: "Tarjeta de crédito o débito", badge: "Próximamente", text: "Muy pronto podrás pagar tus compras con tarjeta de crédito o débito." });
    assert.deepEqual(find(en), { title: "Credit or debit card", badge: "Coming soon", text: "Very soon you will be able to pay securely with your credit or debit card." });
  });
});

describe("Listado de productos: columna Precio de compra", () => {
  const view = read("src/components/admin/modules/catalog.tsx");
  const remote = read("src/services/admin/remote/catalog.ts");
  const service = read("src/services/admin/catalog.ts");
  it("solo con costs.read se consulta y se muestra la columna", () => {
    assert.match(view, /const costVisible = can\("costs\.read"\);/);
    assert.match(view, /costVisible \? catalogService\.listProductCosts\(\) : Promise\.resolve\(null\)/);
    assert.match(view, /\.\.\.\(costVisible\s*\? \[\{\s*key: "purchase"/);
    assert.match(remote, /listProductCostsRemote[\s\S]*?remoteContext\("costs\.read"\)[\s\S]*?\.from\("product_cost_estimates"\)\.select\("product_id, estimated_cost_cents"\)/);
    assert.match(service, /listProductCosts\(\)[\s\S]*?if \(!allowed\("costs\.read"\)\) return \{\};/);
  });
  it("es solo lectura: el listado no escribe precios", () => {
    const fn = remote.slice(remote.indexOf("export async function listProductCostsRemote"), remote.indexOf("/** Alta o cambio del costo estimado"));
    assert.doesNotMatch(fn, /upsert|insert|update|delete/);
  });
  it("venta y compra se distinguen, en MXN, y «Sin costo» cuando falta", () => {
    assert.match(view, /t\(costVisible \? "catalog\.colSalePrice" : "catalog\.colPrice"\)/);
    assert.match(view, /<Badge tone="neutral">\{t\("catalog\.noCost"\)\}<\/Badge> : <span className="text-ocean-900\/70">\{money\(cents\)\}<\/span>/);
    const es = JSON.parse(read("src/i18n/messages/admin/es.json")).catalog;
    const en = JSON.parse(read("src/i18n/messages/admin/en.json")).catalog;
    assert.deepEqual([es.colSalePrice, es.colPurchasePrice, es.noCost], ["Precio de venta", "Precio de compra", "Sin costo"]);
    assert.deepEqual([en.colSalePrice, en.colPurchasePrice, en.noCost], ["Sale price", "Purchase price", "No cost"]);
  });
  it("la tienda y las páginas del cliente no leen costos", () => {
    const hits = (dir: string): string[] => readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? hits(`${dir}/${entry.name}`) : /\.(ts|tsx)$/.test(entry.name) && /product_cost_estimates|order_item_cost_estimates|listProductCosts/.test(read(`${dir}/${entry.name}`).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")) ? [`${dir}/${entry.name}`] : []);
    const found = [...hits("src/app"), ...hits("src/components"), ...hits("src/services"), ...hits("src/lib")]
      .filter((file) => !/^src\/(components\/admin|services\/admin)\//.test(file));
    assert.deepEqual(found, []);
  });
});
