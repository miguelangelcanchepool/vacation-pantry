import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

/**
 * Invariantes estáticas de seguridad y de producción (auditoría integral).
 * Leen las migraciones y el código fuente: no necesitan base de datos ni red.
 */
const ROOT = process.cwd();
const MIGRATIONS = join(ROOT, "supabase", "migrations");

function read(path: string): string {
  return readFileSync(join(ROOT, path), "utf8");
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx|mts)$/.test(entry.name)) out.push(path);
  }
  return out;
}

const migrationFiles = readdirSync(MIGRATIONS).filter((name) => name.endsWith(".sql")).sort();
const fiscal = readFileSync(join(MIGRATIONS, "20261209002000_fiscal_module.sql"), "utf8");

describe("Base de datos: funciones SECURITY DEFINER", () => {
  it("todas fijan search_path (evita secuestro por esquemas del usuario)", () => {
    const missing: string[] = [];
    for (const file of migrationFiles) {
      const sql = readFileSync(join(MIGRATIONS, file), "utf8");
      // Encabezado: desde "create function" hasta el inicio del cuerpo ($$ o $tag$).
      const headers = sql.match(/create\s+(?:or\s+replace\s+)?function[\s\S]*?\bas\s+\$[a-z_]*\$/gi) ?? [];
      for (const header of headers) {
        if (/security\s+definer/i.test(header) && !/set\s+search_path/i.test(header)) {
          missing.push(`${file}: ${header.split("(")[0].replace(/\s+/g, " ")}`);
        }
      }
    }
    assert.deepEqual(missing, []);
  });
});

describe("Migración 2000: catálogo y pedidos", () => {
  it("la vista pública solo lista productos con perfil fiscal listo para vender", () => {
    const view = fiscal.slice(fiscal.indexOf("create or replace view public.public_catalog_products"));
    assert.ok(view.length > 0, "falta la vista public_catalog_products");
    const definition = view.slice(0, view.indexOf(";"));
    assert.match(definition, /security_invoker\s*=\s*true/);
    assert.match(definition, /private\.product_tax_ready\(p\.id\)/);
    assert.match(definition, /p\.deleted_at is null\s+and p\.is_active/);
    assert.match(fiscal, /grant execute on function private\.product_tax_ready\(uuid\) to anon, authenticated;/);
  });

  it("crear pedido serializa la misma llave de idempotencia (doble envío simultáneo)", () => {
    const body = fiscal.slice(fiscal.indexOf("create or replace function private.create_order("));
    const lock = body.indexOf("pg_advisory_xact_lock");
    const lookup = body.indexOf("where idempotency_key = v_key");
    assert.ok(lock > 0 && lookup > lock, "el bloqueo debe ir antes de buscar la llave");
  });

  it("termina con commit (una sola transacción)", () => {
    assert.match(fiscal.trimEnd(), /commit;$/);
  });
});

describe("Variables de entorno", () => {
  it("solo URL, sitio y llave publicable llevan prefijo NEXT_PUBLIC_", () => {
    const allowed = new Set(["NEXT_PUBLIC_SITE_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]);
    const found = new Set<string>();
    for (const file of sourceFiles("src")) {
      for (const match of read(file).matchAll(/process\.env\.(NEXT_PUBLIC_[A-Z0-9_]+)/g)) found.add(match[1]);
    }
    assert.deepEqual([...found].filter((name) => !allowed.has(name)), []);
  });

  it("las llaves privadas no se leen desde componentes de cliente", () => {
    const offenders = sourceFiles("src").filter((file) => {
      const text = read(file);
      return /^["']use client["']/.test(text.trimStart()) && /SUPABASE_SECRET_KEY|MERCADOPAGO_ACCESS_TOKEN|MERCADOPAGO_WEBHOOK_SECRET|CRON_SECRET/.test(text);
    });
    assert.deepEqual(offenders, []);
  });
});

describe("Pagos: el regreso del navegador no confirma pagos", () => {
  it("la página del pedido no lee el estado del pago de la URL", () => {
    const page = read("src/app/[locale]/(store)/pedido/[number]/page.tsx");
    assert.doesNotMatch(page, /collection_status|payment_id|preference_id|query\.status/);
  });
});

describe("Caché de la tienda tras cambios en el portal", () => {
  it("el catálogo se vence de inmediato (updateTag), sin servir la versión anterior", () => {
    for (const file of ["catalog.ts", "catalog-import.ts", "tax.ts"]) {
      const source = read(`src/services/admin/remote/${file}`);
      assert.match(source, /^"use server";/, file);
      assert.match(source, /updateTag\("catalog"\)/, file);
      assert.doesNotMatch(source, /revalidateTag\(/, file);
    }
  });

  it("las villas se vencen de inmediato (updateTag)", () => {
    const people = read("src/services/admin/remote/people.ts");
    assert.match(people, /^"use server";/);
    assert.match(people, /updateTag\("villas"\)/);
    assert.doesNotMatch(people, /revalidateTag\(/);
  });

  it("la configuración de la tienda vence la tarifa y el tipo de cambio en caché", () => {
    const settings = read("src/services/admin/remote/settings.ts");
    assert.match(settings, /^"use server";/);
    assert.match(settings, /updateTag\("store-settings"\)/);
    assert.match(settings, /updateTag\("catalog"\)/);
    assert.doesNotMatch(settings, /revalidateTag\(/);
    for (const name of ["updateStoreSettingsRemote", "addExchangeRateRemote"]) {
      const body = settings.slice(settings.indexOf(`export async function ${name}`));
      const end = body.indexOf("\nexport async function", 10);
      assert.match(end > 0 ? body.slice(0, end) : body, /storeSettingsChanged\(\)/, name);
    }
  });

  it("los cambios fiscales vencen el catálogo público", () => {
    const tax = read("src/services/admin/remote/tax.ts");
    assert.match(tax, /updateTag\("catalog"\)/);
    for (const name of ["setTaxProfileActiveRemote", "addTaxRateRemote", "deleteTaxRateRemote", "updateProductTaxRemote"]) {
      const body = tax.slice(tax.indexOf(`export async function ${name}`));
      const end = body.indexOf("\nexport async function", 10);
      assert.match(end > 0 ? body.slice(0, end) : body, /catalogChanged\(\)/, name);
    }
  });
});

describe("Formularios del catálogo tras guardar", () => {
  it("categoría y producto se cierran, confirman y no se envían dos veces", () => {
    const catalog = read("src/components/admin/modules/catalog.tsx");
    for (const editor of ["function ProductEditor", "function CategoryEditor"]) {
      const body = catalog.slice(catalog.indexOf(editor));
      const end = body.indexOf("\n  return (");
      const head = body.slice(0, end);
      assert.match(head, /useSingleSubmit\(\)/, editor);
      // Se cierra solo tras guardar bien (el producto, además, tras guardar su precio de compra).
      assert.match(head, /if \(result\.ok\) onSaved\(\)|if \(!result\.ok\) return;[\s\S]*\r?\n    onSaved\(\);\r?\n  \}\);/, editor);
      assert.doesNotMatch(head, /onCreated/, editor);
    }
    assert.match(catalog, /t\("catalog\.savedToast"\)/);
  });
});
