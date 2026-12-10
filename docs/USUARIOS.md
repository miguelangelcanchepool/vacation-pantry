# Módulo Usuarios

Empleados del portal administrativo. Los clientes no tienen cuentas.

## Roles

| Rol | Código | Permisos |
|---|---|---|
| Owner | `owner` | Todos. Único con `users.manage`. |
| Administrador | `admin` | Los que el Owner active (nunca `users.manage`; siempre `catalog.read`). `prices.write` y `catalog.publish` empiezan apagados: solo por concesión expresa del Owner. |
| Encargado | `manager` | `catalog.read`, `catalog.write`, `orders.read`, `orders.create`, `orders.operate`, `orders.deliver`, `payments.read` |
| Operador | `operator` | `catalog.read`, `orders.read`, `orders.operate`, `orders.deliver`, `payments.read` |

`catalog.read` es la base de toda cuenta: varias políticas lo usan para reconocer una cuenta activa.

## Catálogo: borradores y aprobación

Migración `20261210002200_catalog_review.sql` (requiere la de Usuarios).

| Acción | Encargado | Administrador | Owner |
|---|---|---|---|
| Crear productos (nacen como **Borrador**, inactivos y sin precio) | Sí | Sí | Sí |
| Editar nombre, descripción, marca, categoría, fotos, secciones, disponibilidad («No disponible» = agotado), máximo por pedido | Sí | Sí | Sí |
| Enviar a aprobación (Borrador → **Pendiente de aprobación**) | Sí | Sí | Sí |
| Asignar o cambiar precio, precio anterior o perfil fiscal (`prices.write`) | No | Solo si el Owner lo concede | Sí |
| Aprobar y publicar (`catalog.publish`; exige precio) | No | Solo si el Owner lo concede | Sí |
| Activar o desactivar un producto **publicado** | Sí | Sí | Sí |
| Archivar (`deleted_at`) | No | Solo con `catalog.publish` | Sí |
| Datos fiscales del producto (`tax.write`) | No | Si lo tiene | Sí |

Dónde se aplica:

- **Base de datos** (también con llamadas directas a la API): disparador `products_guard_review` (precio y perfil fiscal al crear, publicar, volver a borrador, archivar), el disparador existente `products_guard_prices` (cambiar precios al editar) y las restricciones `products_unpublished_inactive_ck` (solo un producto publicado puede estar activo) y `products_published_price_ck` (publicado = con precio).
- **Tienda y checkout**: sin cambios. Ya exigen `is_active`; como un borrador nunca puede estar activo, no aparece ni se puede comprar.
- **Servidor**: `createProductRemote`, `updateProductRemote`, `setProductActiveRemote`, `submitProductForReviewRemote`, `publishProductRemote` y la importación CSV.
- **Pedidos**: desactivar no borra nada y no toca pedidos (las líneas guardan copia de nombre y precio). Un producto publicado no vuelve a borrador: se desactiva.

Los productos existentes quedan como **Publicados**. Un producto nuevo nace inactivo (`is_active` por defecto `false`).

## Reglas y dónde se aplican

| Regla | Servidor | Base de datos |
|---|---|---|
| Solo el Owner (con MFA) invita, asigna roles, activa/desactiva, restablece y configura permisos | `remoteContext("users.manage")` | `private.assert_users_manager()` en cada `admin_*` |
| Nadie crea, asigna ni se convierte en Owner | `checkUserAction` | `owner_role_locked` (trigger en `user_roles`, también con la llave secreta) |
| Nadie cambia su propio rol, estado o permisos | `checkUserAction` | `self_action_forbidden` (triggers) |
| `users.manage` solo para `owner` | — | `permission_reserved` (trigger en `role_permissions`, también en el editor SQL) |
| Enlaces de un solo uso, vencen a las 48 h, solo se guarda el hash | — | `access_links` + `store_access_link_*` (solo `service_role`) |
| Desactivar corta el acceso de inmediato | — | `has_permission()` exige `is_active`; se borran sus sesiones y se revocan sus enlaces |
| Una invitación abierta por correo y un restablecimiento por usuario; máximo 20 enlaces por hora por Owner | — | Índices únicos parciales + `rate_limited` |
| El correo solo lo envían las acciones del Owner, después de emitir el enlace | `inviteUserRemote` / `resetUserAccessRemote` | `admin_record_link_email` (solo Owner, guarda hora o código de error, nunca el contenido) |
| Nada se borra | — | No hay `delete` de usuarios; `access_links` es solo de inserción |
| Auditoría | — | `private.audit_log` (actor = Owner); los enlaces se auditan sin `token_hash` |

## Flujo

1. El Owner abre **Usuarios → Nuevo empleado**, escribe nombre, correo y rol.
2. Si el correo está configurado, el enlace `…/admin/acceso#<token>` se envía a ese correo desde la cuenta de Gmail. El portal además lo muestra **una sola vez** para copiarlo (alternativa si el correo falla o no está configurado).
3. El empleado abre el enlace, define su contraseña (mínimo 12 caracteres), inicia sesión y registra su MFA.
   Al enviar el formulario: (1) el enlace se marca como usado, (2) se crea la cuenta en Auth, (3) se asocia su perfil y rol. Si el paso 3 falla, la cuenta recién creada se borra y el Owner emite otra invitación.
4. **Restablecer acceso**: nuevo enlace; al usarlo se cambia la contraseña, se borran sus factores MFA y se cierran sus sesiones.

El token va en el fragmento (`#`), así no aparece en registros del servidor ni en el encabezado Referer.

## Aplicar y probar

- Migraciones, en este orden: `20261210002100_users_module.sql` y `20261210002200_catalog_review.sql` (en Production solo con autorización).
- Pruebas SQL (solo base local, terminan en `ROLLBACK`):

  ```
  docker exec -i supabase_db_vp-local psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -t < supabase/tests/users_module.sql
  docker exec -i supabase_db_vp-local psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -t < supabase/tests/catalog_review.sql
  ```

- Pruebas de la app: `npm test` (`tests/users.test.mts`, `tests/email.test.mts`, `tests/catalog-review.test.mts`).

## Correo de invitaciones (Gmail SMTP)

Remitente previsto: la cuenta de Gmail del equipo (`pantryvacation@gmail.com`). Gmail solo permite SMTP con una **contraseña de aplicación**, nunca con la contraseña normal de la cuenta.

### 1. Crear la contraseña de aplicación (lo hace la persona dueña de la cuenta)

1. Inicia sesión en la cuenta de Gmail del equipo y abre **myaccount.google.com → Seguridad**.
2. Activa la **Verificación en dos pasos** (con app de autenticación o teléfono; si solo usa llaves de seguridad, Google no ofrece contraseñas de aplicación).
3. Abre **myaccount.google.com/apppasswords**, escribe un nombre (p. ej. «Vacation Pantry portal») y pulsa **Crear**.
4. Google muestra 16 caracteres una sola vez. Cópialos directamente en Vercel (paso 2). No los pegues en chats, correos, código ni GitHub.

Notas de Google: si cambias la contraseña de la cuenta, **todas** sus contraseñas de aplicación se revocan (hay que crear otra y actualizar Vercel). Puedes revocarla en cualquier momento en la misma página. Límite de Gmail: unos 500 correos al día.

### 2. Variables de entorno

En **Vercel → Project → Settings → Environment Variables** (entorno Production; Preview solo si se quiere probar ahí, y recuerda que Preview usa la misma base). Marca `GMAIL_SMTP_APP_PASSWORD` como **Sensitive**. En local, en `.env.local` (ignorado por Git).

| Variable | Valor | Secreta |
|---|---|---|
| `INVITE_EMAIL_ENABLED` | `true` para enviar; cualquier otro valor lo apaga | No |
| `GMAIL_SMTP_USER` | `pantryvacation@gmail.com` | No |
| `GMAIL_SMTP_APP_PASSWORD` | Los 16 caracteres (con o sin espacios) | **Sí** |
| `INVITE_EMAIL_FROM` | `Vacation Pantry <pantryvacation@gmail.com>` (misma cuenta) | No |
| `INVITE_SMTP_HOST`, `INVITE_SMTP_PORT` | Opcionales: `smtp.gmail.com` y `465` por defecto (`587` = STARTTLS) | No |

Tras cambiar variables en Vercel hay que volver a desplegar para que se lean.

### 3. Comportamiento y seguridad

- Sin configuración completa, el envío está apagado y el portal dice «copia el enlace».
- Si Gmail rechaza el envío, el enlace sigue valiendo: el portal avisa y el Owner lo copia. La tabla de enlaces muestra **Enviado / Falló / Manual**.
- No se registra destinatario, cuerpo ni enlace: solo un código (`auth_failed`, `timeout`, `connection_failed`, `rejected`, `send_failed`). El registro interno de nodemailer está apagado.
- La carpeta **Enviados** de Gmail guarda copias de enlaces vigentes por 48 h: protege esa cuenta con verificación en dos pasos y no la compartas.
- Los filtros de correo que abren enlaces no los gastan: el token va tras `#`, abrir la página solo consulta, y usarlo exige enviar la contraseña.
- Para dejar de enviar de inmediato: `INVITE_EMAIL_ENABLED` distinto de `true` (y redesplegar) o revocar la contraseña de aplicación en Google.

### Probar en local sin enviar correos reales

Con un servidor SMTP de prueba en `127.0.0.1` (sin TLS solo para localhost):
`INVITE_EMAIL_ENABLED=true`, `INVITE_SMTP_HOST=127.0.0.1`, `INVITE_SMTP_PORT=2525`, usuario y contraseña cualesquiera de prueba.

## Notas

- Crear la cuenta y cambiar la contraseña requieren la API de administración de Supabase Auth: solo `src/lib/admin/access-link-actions.ts` usa la llave secreta, y solo después de validar el token en la base.
- Si al aceptar una invitación falla la creación de la cuenta, el enlace ya quedó usado (para que nadie lo reutilice): el Owner emite otra invitación.
- Dar de alta o recuperar un Owner sigue siendo un procedimiento del editor SQL (sin JWT). Por la API, incluida la llave secreta, no es posible.
