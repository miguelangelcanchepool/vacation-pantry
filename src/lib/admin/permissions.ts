/**
 * Roles y permisos del portal administrativo.
 *
 * Reflejan EXACTAMENTE los códigos de la arquitectura V2 y del borrador SQL de
 * la Etapa A (`admin_access`): dos roles asignables (`owner`, `admin`) y
 * permisos granulares. Hoy solo sirven para la interfaz en modo demostración;
 * la autorización real la aplicarán el servidor y RLS (`private.has_permission`).
 */
export const ADMIN_ROLES = ["owner", "admin"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const PERMISSIONS = [
  "catalog.read",
  "catalog.write",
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

/** Owner: todos los permisos. Admin: todos los operativos excepto `users.manage`. */
const ROLE_PERMISSIONS: Record<AdminRole, ReadonlySet<Permission>> = {
  owner: new Set(PERMISSIONS),
  admin: new Set(PERMISSIONS.filter((permission) => permission !== "users.manage")),
};

export function can(role: AdminRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === "string" && (ADMIN_ROLES as readonly string[]).includes(value);
}
