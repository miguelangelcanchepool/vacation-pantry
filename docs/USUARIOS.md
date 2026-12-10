# Módulo Usuarios

Empleados del portal administrativo. Los clientes no tienen cuentas.

## Roles

| Rol | Código | Permisos |
|---|---|---|
| Owner | `owner` | Todos. Único con `users.manage`. |
| Administrador | `admin` | Los que el Owner active (nunca `users.manage`; siempre `catalog.read`). |
| Encargado | `manager` | `catalog.read`, `catalog.write`, `orders.read`, `orders.create`, `orders.operate`, `orders.deliver`, `payments.read` |
| Operador | `operator` | `catalog.read`, `orders.read`, `orders.operate`, `orders.deliver`, `payments.read` |

`catalog.read` es la base de toda cuenta: varias políticas lo usan para reconocer una cuenta activa.

## Reglas y dónde se aplican

| Regla | Servidor | Base de datos |
|---|---|---|
| Solo el Owner (con MFA) invita, asigna roles, activa/desactiva, restablece y configura permisos | `remoteContext("users.manage")` | `private.assert_users_manager()` en cada `admin_*` |
| Nadie crea, asigna ni se convierte en Owner | `checkUserAction` | `owner_role_locked` (trigger en `user_roles`, también con la llave secreta) |
| Nadie cambia su propio rol, estado o permisos | `checkUserAction` | `self_action_forbidden` (triggers) |
| `users.manage` solo para `owner` | — | `permission_reserved` (trigger en `role_permissions`, también en el editor SQL) |
| Enlaces de un solo uso, vencen a las 48 h, solo se guarda el hash | — | `access_links` + `store_access_link_*` (solo `service_role`) |
| Desactivar corta el acceso de inmediato | — | `has_permission()` exige `is_active`; se borran sus sesiones y se revocan sus enlaces |
| Nada se borra | — | No hay `delete` de usuarios; `access_links` es solo de inserción |
| Auditoría | — | `private.audit_log` (actor = Owner); los enlaces se auditan sin `token_hash` |

## Flujo

1. El Owner abre **Usuarios → Nuevo empleado**, escribe nombre, correo y rol.
2. El portal muestra **una sola vez** el enlace `…/admin/acceso#<token>`. El Owner lo envía por WhatsApp o correo.
3. El empleado abre el enlace, define su contraseña (mínimo 12 caracteres), inicia sesión y registra su MFA.
4. **Restablecer acceso**: nuevo enlace; al usarlo se cambia la contraseña, se borran sus factores MFA y se cierran sus sesiones.

El token va en el fragmento (`#`), así no aparece en registros del servidor ni en el encabezado Referer.

## Aplicar y probar

- Migración: `supabase/migrations/20261210002100_users_module.sql` (en Production solo con autorización).
- Pruebas SQL (solo base local, terminan en `ROLLBACK`):

  ```
  docker exec -i supabase_db_vp-local psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -t < supabase/tests/users_module.sql
  ```

- Pruebas de la app: `npm test` (`tests/users.test.mts`).

## Notas

- Crear la cuenta y cambiar la contraseña requieren la API de administración de Supabase Auth: solo `src/lib/admin/access-link-actions.ts` usa la llave secreta, y solo después de validar el token en la base.
- Si al aceptar una invitación la cuenta de Auth se crea pero el consumo del enlace falla, esa cuenta queda sin perfil del portal (no puede entrar). No se borra automáticamente.
- Dar de alta o recuperar un Owner sigue siendo un procedimiento del editor SQL (sin JWT). Por la API, incluida la llave secreta, no es posible.
