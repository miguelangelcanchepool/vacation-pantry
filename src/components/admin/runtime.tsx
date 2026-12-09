"use client";

import { createContext, use, type ReactNode } from "react";
import { useDemoSession } from "@/components/admin/demo/demo-session";
import { can, type AdminRole, type Permission } from "@/lib/admin/permissions";
import { configureServiceMode } from "@/services/admin/mode";

/**
 * Modo de ejecución del portal en la interfaz.
 *
 * - `demo`: rol simulado (selector), datos ficticios y cambios temporales.
 * - `supabase`: cuenta real verificada en el servidor (identidad, cuenta
 *   activa, rol, permisos y MFA). La interfaz solo usa estos datos para
 *   mostrar u ocultar elementos; la autorización real ocurre en el servidor y
 *   en RLS.
 */
export type AdminSessionView = {
  fullName: string;
  email: string;
  role: AdminRole;
  permissions: Permission[];
};

export type AdminRuntime = { mode: "demo" } | { mode: "supabase"; account: AdminSessionView };

const AdminRuntimeContext = createContext<AdminRuntime>({ mode: "demo" });

export function AdminRuntimeProvider({ value, children }: { value: AdminRuntime; children: ReactNode }) {
  // Elige la fuente de datos de los servicios antes de que los módulos consulten.
  configureServiceMode(value.mode);
  return <AdminRuntimeContext value={value}>{children}</AdminRuntimeContext>;
}

export function useAdminRuntime(): AdminRuntime {
  return use(AdminRuntimeContext);
}

/** Comprueba un permiso para la interfaz: rol simulado en demo, permisos reales en Supabase. */
export function useAdminCan(): (permission: Permission) => boolean {
  const runtime = useAdminRuntime();
  const { role } = useDemoSession();
  if (runtime.mode === "supabase") return (permission) => runtime.account.permissions.includes(permission);
  return (permission) => can(role, permission);
}

/** Rol para la interfaz: el simulado en demo o el real en Supabase. */
export function useAdminRole(): AdminRole {
  const runtime = useAdminRuntime();
  const { role } = useDemoSession();
  return runtime.mode === "supabase" ? runtime.account.role : role;
}
