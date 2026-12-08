/**
 * Utilidades comunes de la capa de servicios.
 *
 * Hoy los servicios trabajan contra la base EN MEMORIA de la demostración.
 * Al conectar Supabase, cada función conservará su firma (asíncrona, con
 * `ServiceResult` en las escrituras) y pasará a consultar el servidor, donde
 * se repetirán las mismas validaciones con las mismas reglas.
 */
import { can, type Permission } from "@/lib/admin/permissions";
import type { RuleResult } from "@/lib/business-rules";
import { demoActor, readDemoDb } from "./_demo/db";
import type { DemoDatabase, ServiceResult, Zone } from "./types";

export function success<T>(data: T): ServiceResult<T> {
  return { ok: true, data };
}

export function failure<T = void>(rule: RuleResult): ServiceResult<T> {
  if (rule.ok) throw new Error("failure() requiere una regla incumplida");
  return { ok: false, code: rule.code, params: rule.params };
}

export function denied<T = void>(): ServiceResult<T> {
  return { ok: false, code: "forbidden" };
}

export function notFound<T = void>(): ServiceResult<T> {
  return { ok: false, code: "notFound" };
}

/** Comprueba el permiso del usuario simulado (el servidor lo hará con RLS). */
export function allowed(permission: Permission): boolean {
  return can(demoActor().role, permission);
}

/** Copia profunda: la interfaz nunca recibe referencias a la base en memoria. */
export function snapshot<T>(value: T): T {
  return structuredClone(value);
}

export function db(): DemoDatabase {
  return readDemoDb();
}

export function userName(database: DemoDatabase, userId: string | null): string | null {
  if (!userId) return null;
  return database.users.find((user) => user.id === userId)?.fullName ?? null;
}

/**
 * DEMO — Zona de un pedido. V2 no tiene zonas: se consulta provisionalmente en
 * el directorio operativo por el nombre de la propiedad copiado al pedido.
 */
export function zoneForProperty(database: DemoDatabase, propertyName: string): Zone | null {
  return database.directory.find((entry) => entry.name === propertyName)?.zone ?? null;
}
