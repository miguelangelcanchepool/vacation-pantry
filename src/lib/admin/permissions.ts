/**
 * Roles y permisos del portal administrativo.
 *
 * Reflejan los códigos de la base (`admin_access` y `users_module`): Owner,
 * Administrador, Encargado y Operador, con permisos granulares. El mapa de
 * abajo solo se usa en modo demostración; en modo Supabase los permisos se
 * leen de la base y la autorización real la aplican el servidor y RLS
 * (`private.has_permission`).
 */
export const ADMIN_ROLES = ["owner", "admin", "manager", "operator"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const PERMISSIONS = [
  "catalog.read",
  "catalog.write",
  "catalog.publish",
  "prices.write",
  "costs.read",
  "costs.write",
  "orders.read",
  "orders.create",
  "orders.operate",
  "orders.deliver",
  "orders.cancel",
  "orders.override_lead_time",
  "payments.read",
  "payments.verify",
  "refunds.create",
  "coupons.write",
  "villas.write",
  "settings.write",
  "tax.write",
  "reports.read",
  "reports.profitability",
  "reports.export",
  "users.manage",
  "audit.read",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Roles del modo demostración (selector de rol simulado). */
export const DEMO_ROLES = ["owner", "admin"] as const satisfies readonly AdminRole[];
export type DemoRole = (typeof DEMO_ROLES)[number];

export function isDemoRole(value: unknown): value is DemoRole {
  return typeof value === "string" && (DEMO_ROLES as readonly string[]).includes(value);
}

/** Roles que el Owner puede asignar desde el portal (nunca `owner`). */
export const ASSIGNABLE_ROLES = ["admin", "manager", "operator"] as const satisfies readonly AdminRole[];
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export function isAssignableRole(value: unknown): value is AssignableRole {
  return typeof value === "string" && (ASSIGNABLE_ROLES as readonly string[]).includes(value);
}

/** Permisos del Administrador que el Owner puede quitar o conceder. */
export const LOCKED_ADMIN_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>(["users.manage", "catalog.read"]);
export const CONFIGURABLE_ADMIN_PERMISSIONS = PERMISSIONS.filter((permission) => !LOCKED_ADMIN_PERMISSIONS.has(permission));

/** Mismo reparto que la migración `users_module` (Encargado y Operador). */
export const MANAGER_PERMISSIONS: readonly Permission[] = [
  "catalog.read", "catalog.write", "orders.read", "orders.create", "orders.operate", "orders.deliver", "payments.read",
];
export const OPERATOR_PERMISSIONS: readonly Permission[] = ["catalog.read", "orders.read", "orders.operate", "orders.deliver", "payments.read"];

/**
 * Permisos del Administrador que solo tiene si el Owner se los concede
 * expresamente (migración catalog_review): poner precios y publicar.
 */
export const OWNER_GRANTED_ADMIN_PERMISSIONS: readonly Permission[] = ["prices.write", "catalog.publish"];

/** Permisos por rol en modo demostración (mismo reparto inicial que la base). */
const ROLE_PERMISSIONS: Record<AdminRole, ReadonlySet<Permission>> = {
  owner: new Set(PERMISSIONS),
  admin: new Set(PERMISSIONS.filter((permission) => permission !== "users.manage" && !OWNER_GRANTED_ADMIN_PERMISSIONS.includes(permission))),
  manager: new Set(MANAGER_PERMISSIONS),
  operator: new Set(OPERATOR_PERMISSIONS),
};

export function can(role: AdminRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

/** Quién decide un permiso: un rol (demo) o la lista real de la sesión. */
export type PermissionCheck = AdminRole | ((permission: Permission) => boolean);

export function allows(check: PermissionCheck, permission: Permission): boolean {
  return typeof check === "function" ? check(permission) : can(check, permission);
}

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === "string" && (ADMIN_ROLES as readonly string[]).includes(value);
}
