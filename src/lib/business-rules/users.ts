/**
 * Administradores (V2 4.8 y 10.2).
 *
 * - Solo `users.manage` (Owner) invita, activa o desactiva administradores.
 * - Desde el panel nadie crea, degrada, desactiva ni elimina a un Owner: eso
 *   requiere un procedimiento protegido. Así siempre queda un Owner activo.
 * - Nadie se desactiva a sí mismo.
 */
import { can, type AdminRole } from "@/lib/admin/permissions";
import { fail, ok, type RuleResult } from "./result";

export type UserAction = "invite" | "activate" | "deactivate" | "change_role";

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
