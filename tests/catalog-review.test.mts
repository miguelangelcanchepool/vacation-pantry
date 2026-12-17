import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { CONFIGURABLE_ADMIN_PERMISSIONS, OWNER_GRANTED_ADMIN_PERMISSIONS, can } from "../src/lib/admin/permissions";
import { checkActivation, checkProduct, checkPublish } from "../src/lib/business-rules/catalog";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const MIGRATION = read("supabase/migrations/20261210002200_catalog_review.sql");

const base = {
  slug: "agua-1-l",
  sku: null,
  name: { es: "Agua", en: "Water" },
  unitLabel: { es: "1 L", en: "1 L" },
  compareAtPriceCents: null,
  maxPerOrder: null,
  sortOrder: 0,
};

describe("permisos del catálogo por rol", () => {
  it("Encargado: crea y edita catálogo, sin precios ni publicación", () => {
    assert.ok(can("manager", "catalog.write"));
    assert.equal(can("manager", "prices.write"), false);
    assert.equal(can("manager", "catalog.publish"), false);
    assert.equal(can("manager", "tax.write"), false);
  });
  it("Operador: solo consulta el catálogo", () => {
    assert.ok(can("operator", "catalog.read"));
    for (const permission of ["catalog.write", "catalog.publish", "prices.write"] as const) assert.equal(can("operator", permission), false);
  });
  it("Administrador: precios y publicación solo por concesión del Owner", () => {
    assert.deepEqual([...OWNER_GRANTED_ADMIN_PERMISSIONS].sort(), ["catalog.publish", "prices.write"]);
    assert.equal(can("admin", "prices.write"), false);
    assert.equal(can("admin", "catalog.publish"), false);
    for (const permission of OWNER_GRANTED_ADMIN_PERMISSIONS) assert.ok(CONFIGURABLE_ADMIN_PERMISSIONS.includes(permission), permission);
  });
  it("Owner: todo", () => {
    for (const permission of ["catalog.write", "catalog.publish", "prices.write", "users.manage"] as const) assert.ok(can("owner", permission));
  });
});

describe("reglas de borrador y publicación", () => {
  it("un borrador puede no tener precio", () => {
    assert.ok(checkProduct({ ...base, priceCents: null }).ok);
  });
  it("precio de comparación sin precio: no", () => {
    assert.deepEqual(checkProduct({ ...base, priceCents: null, compareAtPriceCents: 5000 }), { ok: false, code: "priceRequired" });
  });
  it("precio inválido: no", () => {
    assert.equal(checkProduct({ ...base, priceCents: 0 }).ok, false);
    assert.equal(checkProduct({ ...base, priceCents: Number.NaN }).ok, false);
  });
  it("publicar exige permiso, precio y que no esté publicado", () => {
    assert.deepEqual(checkPublish({ publicationStatus: "pending_review", priceCents: 4500 }, false), { ok: false, code: "publishForbidden" });
    assert.deepEqual(checkPublish({ publicationStatus: "pending_review", priceCents: null }, true), { ok: false, code: "priceRequired" });
    assert.deepEqual(checkPublish({ publicationStatus: "published", priceCents: 4500 }, true), { ok: false, code: "alreadyPublished" });
    assert.ok(checkPublish({ publicationStatus: "draft", priceCents: 4500 }, true).ok);
  });
  it("solo un producto publicado se activa; desactivar siempre se puede", () => {
    assert.deepEqual(checkActivation({ publicationStatus: "draft" }, true), { ok: false, code: "productNotPublished" });
    assert.deepEqual(checkActivation({ publicationStatus: "pending_review" }, true), { ok: false, code: "productNotPublished" });
    assert.ok(checkActivation({ publicationStatus: "published" }, true).ok);
    assert.ok(checkActivation({ publicationStatus: "pending_review" }, false).ok);
  });
});

describe("migración catalog_review", () => {
  it("las reglas viven en la base (no solo en la interfaz)", () => {
    assert.match(MIGRATION, /create trigger products_guard_review\s+before insert or update on public\.products/);
    assert.match(MIGRATION, /check \(publication_status = 'published' or not is_active\)/);
    assert.match(MIGRATION, /check \(publication_status <> 'published' or price_cents is not null\)/);
    assert.match(MIGRATION, /alter column is_active set default false/);
    assert.match(MIGRATION, /'prices_forbidden'/);
    assert.match(MIGRATION, /'publish_forbidden'/);
  });
  it("los productos existentes quedan publicados y el Administrador pierde prices.write por defecto", () => {
    assert.match(MIGRATION, /add column publication_status text not null default 'published'/);
    assert.match(MIGRATION, /delete from public\.role_permissions where role_code = 'admin' and permission_code = 'prices\.write'/);
  });
  it("no borra productos ni toca pedidos, pagos, checkout ni configuración fiscal", () => {
    assert.ok(!/delete from public\.products|drop table|truncate/i.test(MIGRATION));
    assert.ok(!/public\.(orders|order_items|payments|tax_profiles|tax_profile_rates|store_settings)\b/i.test(MIGRATION));
    assert.ok(!/create or replace function public\.store_/i.test(MIGRATION));
  });
});

describe("migraciones pendientes de Production y su reversa", () => {
  const files = ["20261210002100_users_module", "20261210002200_catalog_review"];
  it("cada migración es una sola transacción (begin … commit)", () => {
    for (const f of files) {
      const sql = read(`supabase/migrations/${f}.sql`);
      assert.equal(sql.match(/^begin;/gm)?.length, 1, f);
      assert.equal(sql.match(/^commit;/gm)?.length, 1, f);
      assert.ok(sql.indexOf("begin;") < sql.search(/^(alter|insert|create|update|delete|drop) /m), `${f}: begin antes del primer cambio`);
      assert.match(sql.trimEnd(), /commit;$/, f);
    }
  });
  it("cada reversa es transaccional, se niega si perdería datos y limpia su versión", () => {
    for (const f of files) {
      const sql = read(`supabase/rollbacks/${f}.down.sql`);
      assert.match(sql, /^begin;/m, f);
      assert.match(sql.trimEnd(), /commit;$/, f);
      assert.match(sql, /reversa_bloqueada/, f);
      assert.ok(sql.includes(`version = '${f.slice(0, 14)}'`), f);
      assert.doesNotMatch(sql, /\bcascade\b/i, `${f}: sin CASCADE`);
      assert.doesNotMatch(sql, /(delete from|truncate)\s+public\.(products|orders|order_items|payments|tax_profiles)\b/i, f);
    }
  });
});

describe("servidor del catálogo", () => {
  const remote = read("src/services/admin/remote/catalog.ts");
  it("publicar exige catalog.publish en el servidor", () => {
    assert.match(remote, /export async function publishProductRemote[\s\S]{0,200}remoteContext\("catalog\.publish"\)/);
  });
  it("crear sin prices.write rechaza precio y perfil fiscal antes de escribir", () => {
    const create = remote.slice(remote.indexOf("export async function createProductRemote"), remote.indexOf("export async function updateProductRemote"));
    assert.ok(create.indexOf('code: "pricesForbidden"') < create.indexOf(".insert("));
    assert.match(create, /checkPublish/);
  });
  it("activar revisa la publicación", () => {
    const setActive = remote.slice(remote.indexOf("export async function setProductActiveRemote"));
    assert.match(setActive.slice(0, 900), /checkActivation/);
  });
  it("los candidatos de sustitución son solo productos publicados con precio", () => {
    const operations = read("src/services/admin/remote/operations.ts");
    assert.match(operations, /\.eq\("publication_status", "published"\)/);
    assert.match(operations, /\.not\("price_cents", "is", null\)/);
  });
});
