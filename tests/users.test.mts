import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  ASSIGNABLE_ROLES,
  CONFIGURABLE_ADMIN_PERMISSIONS,
  MANAGER_PERMISSIONS,
  OPERATOR_PERMISSIONS,
  allows,
  can,
  isAdminRole,
  isAssignableRole,
} from "../src/lib/admin/permissions";
import { checkUserAction } from "../src/lib/business-rules/users";
import { manualTransitions } from "../src/lib/business-rules/orders";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const MIGRATION = read("supabase/migrations/20261210002100_users_module.sql");

describe("Usuarios: roles y permisos", () => {
  it("existen Owner, Administrador, Encargado y Operador; el Owner no es asignable", () => {
    for (const role of ["owner", "admin", "manager", "operator"]) assert.ok(isAdminRole(role));
    assert.deepEqual([...ASSIGNABLE_ROLES], ["admin", "manager", "operator"]);
    assert.equal(isAssignableRole("owner"), false);
  });

  it("users.manage es solo del Owner y catalog.read no se puede quitar al Administrador", () => {
    for (const role of ["admin", "manager", "operator"] as const) assert.equal(can(role, "users.manage"), false);
    assert.ok(can("owner", "users.manage"));
    assert.ok(!CONFIGURABLE_ADMIN_PERMISSIONS.includes("users.manage"));
    assert.ok(!CONFIGURABLE_ADMIN_PERMISSIONS.includes("catalog.read"));
  });

  it("Encargado: pedidos, catálogo e inventario; sin precios, cancelaciones ni pagos", () => {
    for (const permission of ["catalog.write", "orders.operate", "orders.deliver"] as const) assert.ok(can("manager", permission));
    for (const permission of ["prices.write", "orders.cancel", "payments.verify", "refunds.create", "settings.write"] as const) {
      assert.equal(can("manager", permission), false, permission);
    }
  });

  it("Operador: solo gestión de pedidos", () => {
    assert.ok(can("operator", "orders.operate"));
    for (const permission of ["catalog.write", "orders.cancel", "payments.verify", "coupons.write"] as const) {
      assert.equal(can("operator", permission), false, permission);
    }
  });

  it("los permisos fijos coinciden con la migración", () => {
    const list = (role: string) => {
      const block = new RegExp(`select '${role}', p\\.code[\\s\\S]*?on conflict do nothing`).exec(MIGRATION)?.[0] ?? "";
      return [...block.matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map((match) => match[1]).sort();
    };
    assert.deepEqual(list("manager"), [...MANAGER_PERMISSIONS].sort());
    assert.deepEqual(list("operator"), [...OPERATOR_PERMISSIONS].sort());
  });

  it("las transiciones de pedido usan los permisos reales de la sesión", () => {
    const onlyOperate = (permission: string) => permission === "orders.operate";
    const withCancel = (permission: string) => permission === "orders.operate" || permission === "orders.cancel";
    const cancels = (list: ReturnType<typeof manualTransitions>) => list.some((rule) => rule.to === "cancelled");
    assert.equal(cancels(manualTransitions("payment_confirmed", onlyOperate)), false);
    assert.equal(cancels(manualTransitions("payment_confirmed", withCancel)), true);
    assert.equal(allows("admin", "orders.cancel"), true);
  });
});

describe("Usuarios: reglas del panel", () => {
  const owner = { actorRole: "owner" as const, actorId: "owner-1" };

  it("solo el Owner administra usuarios", () => {
    for (const actorRole of ["admin", "manager", "operator"] as const) {
      const result = checkUserAction({ actorRole, actorId: "x", action: "invite", newRole: "operator" });
      assert.deepEqual(result, { ok: false, code: "forbidden" });
    }
    assert.deepEqual(checkUserAction({ ...owner, action: "invite", newRole: "manager" }), { ok: true });
  });

  it("nadie asigna el rol Owner ni actúa sobre un Owner o sobre sí mismo", () => {
    assert.deepEqual(checkUserAction({ ...owner, action: "invite", newRole: "owner" }), { ok: false, code: "ownerRoleLocked" });
    assert.deepEqual(
      checkUserAction({ ...owner, action: "deactivate", target: { id: "owner-2", role: "owner" } }),
      { ok: false, code: "ownerProtected" },
    );
    assert.deepEqual(
      checkUserAction({ ...owner, action: "reset_access", target: { id: "owner-1", role: "admin" } }),
      { ok: false, code: "selfAction" },
    );
  });
});

describe("Usuarios: controles en la base y el servidor", () => {
  it("la migración protege el rol Owner, la propia cuenta y users.manage", () => {
    for (const marker of ["owner_role_locked", "self_action_forbidden", "permission_reserved", "owner_protected", "access_links_append_only"]) {
      assert.ok(MIGRATION.includes(marker), marker);
    }
    // Las funciones del Owner exigen users.manage (incluye MFA y cuenta activa).
    assert.match(MIGRATION, /private\.has_permission\('users\.manage'\)/);
    // Los enlaces vencen, son de un solo uso y solo se guarda su hash.
    assert.match(MIGRATION, /interval '48 hours'/);
    assert.match(MIGRATION, /set used_at = now\(\)/);
    assert.match(MIGRATION, /extensions\.digest\(/);
    assert.ok(!/grant select \([^)]*token_hash/.test(MIGRATION), "token_hash no se expone");
    // Aceptar un enlace solo con la llave secreta.
    assert.match(MIGRATION, /grant execute on function public\.store_access_link_claim\(text\) to service_role;/);
    assert.match(MIGRATION, /grant execute on function public\.store_access_link_attach\(uuid, uuid\) to service_role;/);
    assert.ok(!/store_access_link_(claim|attach)[^;]*to authenticated/.test(MIGRATION));
    // Un enlace abierto por correo/usuario y límite por hora.
    assert.match(MIGRATION, /access_links_one_open_invitation/);
    assert.match(MIGRATION, /'rate_limited'/);
  });

  it("el correo sale solo de las acciones del Owner y sin registrar el enlace", () => {
    const callers = ["src/services/admin/remote/users.ts", "src/lib/admin/access-link-actions.ts", "src/services/admin/users.ts"]
      .filter((file) => read(file).includes("sendAccessLinkEmail"));
    assert.deepEqual(callers, ["src/services/admin/remote/users.ts"]);
    const sender = read("src/lib/email/access-link-email.ts");
    assert.match(sender, /^import "server-only";/);
    assert.match(sender, /logger: false/);
    assert.ok(!/console\.\w+\([^)]*(input|message|url|to\b)/.test(sender), "no se registra el contenido");
    assert.ok(!/^GMAIL_SMTP_APP_PASSWORD=[ \t]*\S/m.test(read(".env.example")), ".env.example sin valores");
  });

  it("no borra usuarios ni historial", () => {
    assert.ok(!/delete from public\.(admin_users|user_roles|access_links)/i.test(MIGRATION));
    assert.ok(!/drop table/i.test(MIGRATION));
  });

  it("cada acción del servidor exige users.manage antes de llamar a la base", () => {
    const source = read("src/services/admin/remote/users.ts");
    const actions = [...source.matchAll(/export async function (\w+)/g)].map((match) => match[1]);
    assert.ok(actions.length >= 9);
    const bodies = source.split("export async function ").slice(1);
    for (const body of bodies) assert.match(body, /remoteContext\("users\.manage"\)/, body.slice(0, 40));
    assert.ok(!source.includes("createSupabaseSecretClient"), "el módulo del Owner no usa la llave secreta");
  });

  it("el enlace viaja en el fragmento (#) y la página de acceso es pública", () => {
    assert.match(read("src/services/admin/remote/users.ts"), /\$\{resolvePublicAppUrl\(\)\}\/\$\{safeLocale\}\/admin\/acceso#\$\{token\}/);
    assert.match(read("src/proxy.ts"), /PUBLIC_ADMIN_PATHS = new Set\(\["login", "acceso"\]\)/);
  });
});
