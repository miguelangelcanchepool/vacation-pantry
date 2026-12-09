/**
 * Servicio de administradores. Solo el Owner (`users.manage`) invita,
 * activa o desactiva; nadie toca a un Owner desde el panel.
 *
 * DEMO: invitar solo agrega un registro en memoria. No se envía ningún correo
 * ni se crea una cuenta en Supabase Auth.
 */
import { checkUserAction } from "@/lib/business-rules";
import { commitDemoChange, demoActor, newDemoId } from "./_demo/db";
import { db, failure, notFound, snapshot, success } from "./core";
import type { AdminUser, ServiceResult } from "./types";
import { afterWrite, isSupabaseMode, unwrap } from "./mode";
import { listUsersRemote, setUserActiveRemote } from "./remote/people";

export async function listUsers(): Promise<AdminUser[]> {
  if (isSupabaseMode()) return unwrap(await listUsersRemote());
  return snapshot([...db().users].sort((a, b) => (a.role === b.role ? a.fullName.localeCompare(b.fullName) : a.role === "owner" ? -1 : 1)));
}

export async function setUserActive(userId: string, isActive: boolean): Promise<ServiceResult> {
  if (isSupabaseMode()) return afterWrite(await setUserActiveRemote(userId, isActive));
  const actor = demoActor();
  const user = db().users.find((item) => item.id === userId);
  if (!user) return notFound();
  const rule = checkUserAction({ actorRole: actor.role, actorId: actor.userId, action: isActive ? "activate" : "deactivate", target: user });
  if (!rule.ok) return failure(rule);
  commitDemoChange(`Usuario ${user.fullName}: ${isActive ? "activado" : "desactivado"}`, () => {
    user.isActive = isActive;
    return [{ action: "update", tableName: "admin_users", recordId: user.id, recordLabel: user.fullName, oldData: { is_active: !isActive }, newData: { is_active: isActive } }];
  });
  return success(undefined);
}

export async function inviteAdmin(fullName: string, email: string): Promise<ServiceResult> {
  // Invitar requiere la API de Auth con la llave secreta (pendiente).
  if (isSupabaseMode()) return { ok: false, code: "unavailable" };
  const actor = demoActor();
  const rule = checkUserAction({ actorRole: actor.role, actorId: actor.userId, action: "invite", newRole: "admin" });
  if (!rule.ok) return failure(rule);
  const cleanEmail = email.trim().toLowerCase();
  if (!fullName.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || db().users.some((user) => user.email === cleanEmail))
    return { ok: false, code: "invalidValue" };
  commitDemoChange(`Usuario ${fullName.trim()}: invitado`, (database, now) => {
    const user: AdminUser = { id: newDemoId("usr"), fullName: fullName.trim(), email: cleanEmail, role: "admin", isActive: true, lastSeenAt: null, createdAt: now };
    database.users.push(user);
    return [{ action: "insert", tableName: "admin_users", recordId: user.id, recordLabel: user.fullName, oldData: null, newData: { email: cleanEmail, role: "admin" } }];
  });
  return success(undefined);
}
