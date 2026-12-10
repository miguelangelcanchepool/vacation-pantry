/**
 * Usuarios del portal (V2 4.8 y 10.2; migración users_module).
 *
 * - Solo `users.manage` (Owner) invita, asigna roles, activa, desactiva y
 *   restablece accesos.
 * - Nadie crea, asigna ni se convierte en Owner desde el panel, ni modifica,
 *   desactiva o restablece a un Owner. Así siempre queda un Owner activo.
 * - Nadie actúa sobre su propia cuenta (rol, estado ni acceso).
 *
 * La base repite estas reglas (funciones admin_* y triggers).
 */
import { can, type AdminRole } from "@/lib/admin/permissions";
import { fail, ok, type RuleResult } from "./result";

export type UserAction = "invite" | "activate" | "deactivate" | "change_role" | "reset_access";

export function checkUserAction(input: {
  actorRole: AdminRole;
  actorId: string;
  action: UserAction;
  target?: { id: string; role: AdminRole };
  newRole?: AdminRole;
}): RuleResult {
  if (!can(input.actorRole, "users.manage")) return fail("forbidden");
  if (input.newRole === "owner") return fail("ownerRoleLocked");
  if (input.target) {
    if (input.target.role === "owner") return fail("ownerProtected");
    if (input.target.id === input.actorId) return fail("selfAction");
  }
  return ok;
}
