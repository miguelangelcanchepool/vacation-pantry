/**
 * Fuente de datos de la capa de servicios en el navegador.
 *
 * - `demo` (predeterminado): base en memoria de la demostración (`_demo/`).
 * - `supabase`: cada servicio conectado llama a una Server Action
 *   (`remote/`), que verifica la sesión en el servidor (cuenta activa, rol,
 *   permisos y MFA) y consulta la base con la sesión del usuario (RLS).
 *
 * El modo lo fija `AdminRuntimeProvider`, que el servidor solo monta en modo
 * Supabase después de verificar la sesión. Esta marca solo elige el camino en
 * la interfaz: la autorización real ocurre siempre en el servidor y en RLS.
 */
import type { RuleCode } from "@/lib/business-rules";
import type { ServiceResult } from "./types";

export type ServiceMode = "demo" | "supabase";

let mode: ServiceMode = "demo";

export function configureServiceMode(next: ServiceMode): void {
  mode = next;
}

export function isSupabaseMode(): boolean {
  return mode === "supabase";
}

// Versión de los datos remotos: aumenta tras cada escritura correcta para que
// las consultas abiertas (`useServiceQuery`) vuelvan a pedir los datos.
let remoteVersion = 0;
const listeners = new Set<() => void>();

export function notifyRemoteChange(): void {
  remoteVersion += 1;
  for (const listener of listeners) listener();
}

export function subscribeRemote(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getRemoteVersion(): number {
  return remoteVersion;
}

/** Error de una consulta remota, con el mismo código que una escritura fallida. */
export class ServiceQueryError extends Error {
  constructor(readonly code: RuleCode) {
    super(code);
    this.name = "ServiceQueryError";
  }
}

/** Devuelve los datos de una consulta remota o lanza su código de error. */
export function unwrap<T>(result: ServiceResult<T>): T {
  if (!result.ok) throw new ServiceQueryError(result.code);
  return result.data;
}

/** Tras una escritura remota correcta, avisa a las consultas abiertas. */
export function afterWrite<T>(result: ServiceResult<T>): ServiceResult<T> {
  if (result.ok) notifyRemoteChange();
  return result;
}
