import { getAdminDataSource } from "./data-source";

/**
 * Disponibilidad del portal administrativo.
 *
 * - Modo DEMOSTRACIÓN: solo en desarrollo local (`npm run dev`).
 * - Modo SUPABASE: requiere ADMIN_DATA_SOURCE=supabase; el acceso exige
 *   sesión de Supabase Auth, cuenta administrativa activa y MFA (aal2).
 * - Sin fuente válida (producción sin ADMIN_DATA_SOURCE=supabase): todas las
 *   rutas /admin responden 404.
 */
export function isAdminPortalEnabled(): boolean {
  return getAdminDataSource() !== null;
}

export function isAdminDemoEnabled(): boolean {
  return getAdminDataSource() === "demo";
}
