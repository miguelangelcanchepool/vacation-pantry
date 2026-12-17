import type { IconName } from "@/components/admin/ui/icon";
import type { Permission } from "@/lib/admin/permissions";

/**
 * Navegación del portal. Cada sección indica el permiso que necesita para
 * mostrarse (mismos códigos que la arquitectura V2). Con los permisos
 * definidos, el Admin ve todo excepto "Usuarios" (users.manage, solo Owner).
 */
export type NavKey =
  | "dashboard"
  | "reports"
  | "orders"
  | "deliveries"
  | "substitutions"
  | "payments"
  | "products"
  | "categories"
  | "coupons"
  | "customers"
  | "directory"
  | "villas"
  | "store"
  | "taxProfiles"
  | "exchangeRates"
  | "users"
  | "audit";

export type NavItem = { key: NavKey; href: string; icon: IconName; permission: Permission };
export type NavGroup = { key: "general" | "operations" | "catalog" | "people" | "settings" | "system"; items: NavItem[] };

export const ADMIN_HOME = "/admin";

export const navGroups: NavGroup[] = [
  {
    key: "general",
    items: [
      { key: "dashboard", href: ADMIN_HOME, icon: "dashboard", permission: "reports.read" },
      { key: "reports", href: "/admin/reports", icon: "reports", permission: "reports.read" },
    ],
  },
  {
    key: "operations",
    items: [
      { key: "orders", href: "/admin/orders", icon: "orders", permission: "orders.read" },
      { key: "deliveries", href: "/admin/deliveries", icon: "deliveries", permission: "orders.read" },
      { key: "substitutions", href: "/admin/substitutions", icon: "substitutions", permission: "orders.read" },
      { key: "payments", href: "/admin/payments", icon: "payments", permission: "payments.read" },
    ],
  },
  {
    key: "catalog",
    items: [
      { key: "products", href: "/admin/catalog/products", icon: "products", permission: "catalog.read" },
      { key: "categories", href: "/admin/catalog/categories", icon: "categories", permission: "catalog.read" },
      { key: "coupons", href: "/admin/coupons", icon: "coupons", permission: "coupons.write" },
    ],
  },
  {
    key: "people",
    items: [
      { key: "customers", href: "/admin/customers", icon: "customers", permission: "orders.read" },
      // Directorio operativo: necesidad nueva, aún sin permiso propio en la
      // arquitectura. Provisionalmente usa orders.read (pendiente de definir).
      { key: "directory", href: "/admin/directory", icon: "directory", permission: "orders.read" },
      { key: "villas", href: "/admin/villas", icon: "villas", permission: "villas.write" },
    ],
  },
  {
    key: "settings",
    items: [
      { key: "store", href: "/admin/settings/store", icon: "store", permission: "settings.write" },
      { key: "taxProfiles", href: "/admin/settings/tax-profiles", icon: "tax", permission: "tax.write" },
      { key: "exchangeRates", href: "/admin/settings/exchange-rates", icon: "exchange", permission: "settings.write" },
    ],
  },
  {
    key: "system",
    items: [
      { key: "users", href: "/admin/users", icon: "users", permission: "users.manage" },
      { key: "audit", href: "/admin/audit", icon: "audit", permission: "audit.read" },
    ],
  },
];

export const navItemsByKey = Object.fromEntries(
  navGroups.flatMap((group) => group.items).map((item) => [item.key, item]),
) as Record<NavKey, NavItem>;
