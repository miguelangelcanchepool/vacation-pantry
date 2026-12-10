import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { PRODUCTION_APP_URL, resolvePublicAppUrl } from "../src/lib/public-app-url";

/**
 * Dominio de los enlaces de invitación y restablecimiento del personal.
 * Solo calcula URLs: no crea, consume ni revoca invitaciones.
 */
const read = (path: string) => readFileSync(path, "utf8");
const TOKEN = "AbCdEf0123456789_-AbCdEf0123456789_-AbCdEf0";
const link = (env: Record<string, string | undefined>, locale = "es") =>
  `${resolvePublicAppUrl(env)}/${locale}/admin/acceso#${TOKEN}`;

describe("Enlaces de acceso: dominio público", () => {
  it("Production usa el dominio público aunque no haya variables", () => {
    assert.equal(PRODUCTION_APP_URL, "https://vacation-pantry.vercel.app");
    assert.equal(link({ VERCEL_ENV: "production" }), `https://vacation-pantry.vercel.app/es/admin/acceso#${TOKEN}`);
  });

  it("Production ignora NEXT_PUBLIC_SITE_URL y cualquier dirección local o insegura", () => {
    for (const bad of ["http://localhost:3000", "https://localhost:3000", "http://127.0.0.1:3005", "http://vacation-pantry.vercel.app", "https://app.localhost", "no es url", "https://x.com/ruta", "https://x.com/?a=1", "https://u:p@x.com", "javascript:alert(1)"]) {
      assert.equal(resolvePublicAppUrl({ VERCEL_ENV: "production", PUBLIC_APP_URL: bad }), PRODUCTION_APP_URL, bad);
    }
    assert.equal(resolvePublicAppUrl({ VERCEL_ENV: "production", NEXT_PUBLIC_SITE_URL: "http://localhost:3000" }), PRODUCTION_APP_URL);
  });

  it("Production acepta un dominio https explícito (dominio propio futuro)", () => {
    assert.equal(resolvePublicAppUrl({ VERCEL_ENV: "production", PUBLIC_APP_URL: "https://tienda.example.com/" }), "https://tienda.example.com");
  });

  it("Preview y APP_ENV=production también generan enlaces públicos (comparten la base real)", () => {
    assert.equal(resolvePublicAppUrl({ VERCEL_ENV: "preview" }), PRODUCTION_APP_URL);
    assert.equal(resolvePublicAppUrl({ APP_ENV: "production", NEXT_PUBLIC_SITE_URL: "http://localhost:3000" }), PRODUCTION_APP_URL);
  });

  it("En desarrollo local sigue usando localhost", () => {
    assert.equal(link({}), `http://localhost:3000/es/admin/acceso#${TOKEN}`);
    assert.equal(link({ VERCEL_ENV: "development", NEXT_PUBLIC_SITE_URL: "http://localhost:3005/" }, "en"), `http://localhost:3005/en/admin/acceso#${TOKEN}`);
    assert.equal(resolvePublicAppUrl({ PUBLIC_APP_URL: "https://vacation-pantry.vercel.app", NEXT_PUBLIC_SITE_URL: "http://localhost:3000" }), PRODUCTION_APP_URL);
    assert.equal(resolvePublicAppUrl({ NEXT_PUBLIC_SITE_URL: "ftp://x" }), "http://localhost:3000");
  });

  it("el token queda en el fragmento: fuera de la ruta y de la consulta", () => {
    const url = new URL(link({ VERCEL_ENV: "production" }));
    assert.equal(url.pathname, "/es/admin/acceso");
    assert.equal(url.search, "");
    assert.equal(url.hash, `#${TOKEN}`);
  });

  it("no depende del host de la solicitud", () => {
    const source = read("src/lib/public-app-url.ts") + read("src/services/admin/remote/users.ts");
    assert.doesNotMatch(source, /headers\(\)|x-forwarded-host|request\.(url|nextUrl)|\.get\(["']host["']\)/i);
    assert.match(read("src/services/admin/remote/users.ts"), /import \{ resolvePublicAppUrl \} from "@\/lib\/public-app-url";/);
  });

  it("la caducidad de 48 horas y el uso único siguen en la base, sin cambios", () => {
    const sql = read("supabase/migrations/20261210002100_users_module.sql");
    assert.equal(sql.match(/v_expires timestamptz := now\(\) \+ interval '48 hours';/g)?.length, 2);
    assert.match(sql, /and used_at is null and revoked_at is null;/);
  });
});
