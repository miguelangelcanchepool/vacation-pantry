/**
 * Base de datos EN MEMORIA de la demostración.
 *
 * - Se crea desde los datos de ejemplo (`seed.ts`) y vive solo en esta pestaña.
 * - Cada escritura queda registrada como cambio temporal (aviso visible) y
 *   genera una entrada de auditoría marcada como temporal.
 * - "Descartar cambios" (resetVersion) o recargar la página la devuelven a su
 *   estado original. Nada se guarda en Supabase ni en ningún otro lugar.
 *
 * Este archivo desaparece al conectar Supabase: los servicios consultarán el
 * servidor en lugar de esta memoria.
 */
import { getDemoSessionSnapshot, recordDemoChange } from "@/components/admin/demo/demo-session";
import type { AdminRole } from "@/lib/admin/permissions";
import type { AuditEntry, DemoDatabase } from "../types";
import { createDemoDatabase, DEMO_ACTOR_BY_ROLE, DEMO_NOW } from "./seed";

let db: DemoDatabase | null = null;
let dbResetVersion = -1;
let version = 0;
let ticks = 0;
let sequence = 1;
const listeners = new Set<() => void>();

function current(): DemoDatabase {
  const { resetVersion } = getDemoSessionSnapshot();
  if (db === null || dbResetVersion !== resetVersion) {
    db = createDemoDatabase();
    dbResetVersion = resetVersion;
    ticks = 0;
  }
  return db;
}

export function readDemoDb(): DemoDatabase {
  return current();
}

/**
 * Reloj de la demostración: parte de un instante fijo (DEMO_NOW) y avanza un
 * minuto con cada cambio temporal, para que los plazos sean reproducibles y
 * los registros nuevos queden en orden.
 */
export function demoNow(): string {
  current();
  return new Date(new Date(DEMO_NOW).getTime() + ticks * 60_000).toISOString();
}

export type DemoActor = { userId: string; role: AdminRole };

/** Usuario simulado según el rol elegido en la barra superior. */
export function demoActor(): DemoActor {
  const { role } = getDemoSessionSnapshot();
  return { userId: DEMO_ACTOR_BY_ROLE[role], role };
}

export function newDemoId(prefix: string): string {
  return `${prefix}-tmp-${sequence++}`;
}

export type AuditDraft = Omit<AuditEntry, "id" | "occurredAt" | "temporary" | "actorUserId" | "actorSource"> &
  Partial<Pick<AuditEntry, "actorUserId" | "actorSource">>;

/**
 * Aplica una escritura temporal: ejecuta `change`, agrega la auditoría,
 * muestra el aviso de cambios sin guardar y avisa a las pantallas.
 */
export function commitDemoChange(label: string, change: (db: DemoDatabase, now: string) => AuditDraft[]) {
  const database = current();
  const actor = demoActor();
  version += 1;
  ticks += 1;
  const stamp = demoNow();
  const entries = change(database, stamp);
  for (const entry of entries) {
    database.audit.unshift({
      actorUserId: actor.userId,
      actorSource: "admin",
      ...entry,
      id: newDemoId("aud"),
      occurredAt: stamp,
      temporary: true,
    });
  }
  recordDemoChange(label);
  for (const listener of listeners) listener();
}

export function subscribeDemoDb(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDemoDbVersion() {
  return version;
}
