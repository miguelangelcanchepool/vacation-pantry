/**
 * Historial de cambios (solo lectura). V2: `private.audit_log`, solo inserción.
 */
import { db, snapshot, userName } from "./core";
import type { AuditEntry } from "./types";
import { isSupabaseMode, unwrap } from "./mode";
import { listAuditRemote } from "./remote/people";

export type AuditRow = AuditEntry & { actorName: string | null };

export async function listAudit(): Promise<AuditRow[]> {
  if (isSupabaseMode()) return unwrap(await listAuditRemote());
  const database = db();
  return snapshot(database.audit.map((entry) => ({ ...entry, actorName: userName(database, entry.actorUserId) })));
}
