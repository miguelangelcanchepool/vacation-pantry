import "server-only";
import type { ReactElement } from "react";
import { NotConnectedView } from "@/components/admin/modules/not-connected";
import type { NavKey } from "@/components/admin/shell/nav-config";
import { getAdminDataSource } from "./data-source";

/**
 * Módulos que todavía NO tienen tabla en V2 (directorio operativo). En modo
 * Supabase muestran un aviso en lugar de las pantallas de demostración. Los
 * demás módulos ya leen y escriben en Supabase (si su migración no se ha
 * aplicado, la capa de servicios responde `schemaPending`).
 */
export function pendingInSupabase(module: NavKey): ReactElement | null {
  return getAdminDataSource() === "supabase" ? <NotConnectedView module={module} /> : null;
}
