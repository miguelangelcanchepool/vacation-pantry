# Plan: Usuarios, invitaciones por correo y catálogo con aprobación en Production

Estado: **propuesta para revisión**. No se ha ejecutado nada en Production.
Avance: **A2 hecho** (solo local, ver 0.5) · **Fase B hecha** (respaldo verificado y ensayo sobre copia, ver 0.6) · **Fase C hecha: `2100` y `2200` aplicadas en Production** (ver 0.7). **Pendiente: fase D.** Hasta promover el código, no crear productos desde el portal.
Diagnóstico tomado el 2026-12-09 con consultas de solo lectura.

---

## 0. Diagnóstico

### 0.1 Git

Historia lineal (cada commit contiene a los anteriores):

```
eab300b  Pedidos: vencimiento sin pago (Vercel Hobby)          ← fase-final-fiscal (en GitHub)
ad71560  Tienda: quitar leyenda NomiTech                       ← quitar-leyenda-nomitech (en GitHub)
7d3aa50  Checkout: quitar llegada/salida/hora/huéspedes        ← checkout-sin-estancia (en GitHub; promoción pendiente)
71c1950  Usuarios: módulo con roles, invitaciones y permisos   ┐
69d91f9  Usuarios: correo Gmail SMTP + ajustes de migración    ├ modulo-usuarios (solo local, sin subir)
4940b0b  Catálogo: borradores, aprobación y publicación        ┘
```

- `modulo-usuarios` **ya contiene** `7d3aa50` y `ad71560`: no hay nada que fusionar. Promover un despliegue de `4940b0b` publica también el checkout sin estancia.
- `main` local y `origin/main` están desfasados y no se usan para Production (se promueven despliegues de rama). No se toca `main`.

### 0.2 Vercel (pendiente de confirmar con tu sesión)

- No hay sesión de Vercel en el navegador integrado ni CLI instalado: no pude ver el panel.
- Evidencia pública: `https://vacation-pantry.vercel.app/es` **ya no muestra** la leyenda NomiTech, así que hoy está publicado `ad71560` o algo posterior.
- Si `7d3aa50` se promovió no se puede saber desde fuera (el formulario de checkout se carga en el navegador). **Hay que confirmarlo en Vercel → Deployments** (fase A).
- Sea cual sea el caso, `4940b0b` lo incluye. Lo único que importa es anotar qué despliegue está hoy en Production para poder volver a él.

### 0.3 Supabase Production (`mxszfrqowcvfjxiqrrrv`, solo lectura)

| Revisión | Resultado |
|---|---|
| Migraciones aplicadas | 0100 … `20261209002000`, igual que en local. Pendientes solo `20261210002100` y `20261210002200` |
| PostgreSQL / tamaño | 17.12 / 15 MB |
| Choques de nombres (tablas, tipos, funciones, triggers, índices, restricciones, columnas) | Ninguno |
| Dependencias (`citext`, `digest`, `gen_random_bytes`, `has_permission`, `is_active_owner`, `set_actor_source`, `audit_actor_source`, `audit_log`) | Todas existen |
| Privilegios de `postgres` sobre `auth.users`/`auth.sessions`/`auth.mfa_factors` | Correctos; `refresh_tokens` se borra en cascada con la sesión |
| `roles_code_check` | `code IN ('owner','admin')`: el nombre coincide con el que la migración reemplaza |
| Cuentas | 1 (Owner, activa, con MFA TOTP verificado). Ninguna cuenta de Auth sin perfil |
| Rol Administrador | 22 permisos, **ninguna cuenta lo usa**: quitarle `prices.write` no afecta a nadie |
| Productos | 4 (3 activos), todos con precio, ninguno archivado; existe perfil fiscal predeterminado activo |
| Pedidos / pagos | 5 pedidos (1 `pending_payment`, 1 `preparing`, 1 `delivered`, 2 `cancelled`), 5 pagos |

**Conclusión: ambas migraciones son compatibles con la base real.**

### 0.4 Hallazgos que el plan corrige o vigila

1. ~~`20261210002200` no tenía `begin; … commit;`~~ **Resuelto en A2**: ambas migraciones son ahora una sola transacción cada una.
2. **Ventana de incompatibilidad.** Entre aplicar la `2200` y promover el código nuevo, el código actual **no puede crear productos nuevos** desde el portal: no envía `publication_status` y la base rechaza un producto activo en borrador. Editar, activar y desactivar productos existentes, la tienda y el checkout siguen funcionando. Por eso la promoción va inmediatamente después de las migraciones, y durante esa ventana no se crean productos.
3. **Al revés es peor.** El código nuevo sin las migraciones rompe Usuarios, Catálogo y Sustituciones del portal. **Orden obligatorio: migraciones primero, código después.**
4. **Preview usa la base de Production.** El Preview de `modulo-usuarios` funcionará bien en cuanto existan las migraciones. Es útil para probar el portal antes de promover, pero sus escrituras son reales.
5. **La lista de Usuarios del portal en Production ya falla hoy** (error PGRST201 del código anterior). Este despliegue la corrige.

### 0.5 Resultado de A2 (local, 2026-12-09)

- `20261210002200_catalog_review.sql` envuelta en `begin;` … `commit;`.
- Nuevos scripts de reversa en `supabase/rollbacks/` (no son migraciones; `db push` no los ejecuta):
  - `20261210002200_catalog_review.down.sql`: se niega si hay productos sin precio. Suspende el trigger `guard_owner_role_permissions` solo dentro de su transacción, porque si no impide retirar `catalog.publish` al Owner.
  - `20261210002100_users_module.down.sql`: se niega si la `2200` sigue aplicada o si hay cuentas Encargado u Operador.
  - Ninguno usa `CASCADE` ni borra productos, pedidos, pagos o configuración fiscal.
- Ensayo en la base local:
  1. Reversa `2200` → reversa `2100`: la base queda igual que Production (última migración `20261209002000`).
  2. `supabase db push --local --dry-run` lista solo las dos migraciones.
  3. Cada migración con una falla forzada justo antes de `commit;`: no deja **ningún** cambio.
  4. `supabase db push --local` aplica ambas.
  5. Reversa `2200`, falla forzada otra vez y nuevo `db push`: todo correcto.
- Huellas de productos (4, con sus precios), pedidos, líneas, pagos y perfiles fiscales: **idénticas** antes y después. Solo crece la auditoría, que registra cada cambio.
- Pruebas: SQL «OK: módulo Usuarios» y «OK: catálogo con aprobación»; `npm test` 96/96, con 2 pruebas nuevas que exigen transacción en las migraciones y reglas de seguridad en las reversas; `tsc` limpio.


### 0.6 Resultado de la fase B (2026-12-09)

- **B1, línea base** (solo lectura): huellas idénticas a las de la mañana. Guardados también los conteos de 41 tablas y los privilegios de `anon`/`authenticated` sobre 33 tablas y 71 funciones.
- **B2, respaldo** en `C:\Users\Nomi\vp-backups\2026-12-09_2309\` (675 KB, fuera del repositorio):
  - `roles.sql`, `schema.sql`, `data.sql` (70 tablas: `auth`, `private`, `public` y metadatos de `storage`), `auth-data.sql` y `migrations-history.sql`.
  - Con `SHA256SUMS.txt` y `RESTAURAR.txt`, que da el procedimiento de restauración.
- **B3, verificación**: restaurado en una pila Supabase local desechable (puertos 553xx), con **0 diferencias** frente a Production en las 12 huellas, los conteos de las 41 tablas, los privilegios de las 33 tablas y el `EXECUTE` de las 71 funciones.
- **Hallazgo de B3**: restaurar `schema.sql` en un proyecto nuevo **otorga de más**: `ALL` sobre tablas y `EXECUTE` sobre funciones a `anon`/`authenticated`, por los privilegios predeterminados del proyecto nuevo, que pg_dump no revoca. Se corrige cargando `pre-restore.sql` (guardado junto al respaldo) antes de `schema.sql`. **Production no tiene este problema**: sus privilegios coinciden con la base local.
- **B4, ensayo sobre la copia fiel**:
  - `db push` aplicó solo `2100` y `2200`, en unos 3,5 s en total.
  - Verificación posterior exactamente como se esperaba (sección 3).
  - Huellas de negocio idénticas; suites SQL «OK».
  - Privilegios tras migrar iguales a los de la base local migrada (34 tablas, 94 funciones).
  - Después, las dos reversas devolvieron la copia a un estado **idéntico a Production**: huellas, conteos (salvo la auditoría, que crece) y privilegios.
  - La pila desechable se eliminó.
- **Correcciones al plan que salieron del ensayo**:
  - En el CLI 3.5, `db push` apunta a la base **local** si no se indica `--remote`. La fase C usa ahora `--remote=mxszfrqowcvfjxiqrrrv` (ya no hace falta enlazar el worktree).
  - Contra una base remota, el CLI exige confirmación explícita (`--yes`), que se usará solo con tu autorización de C3.
- **Observación ajena a estas migraciones**: en Production, `agua-natural-1-5-litros` está activo pero **no aparece en la tienda**, porque su configuración fiscal no está completa (`product_tax_ready = false`). Lo mismo antes y después de migrar.

### 0.7 Resultado de la fase C (Production, 2026-12-09)

- **Antes**: los 13 archivos del respaldo pasaron la verificación SHA-256, y la línea base de Production seguía idéntica a la de B1, sin cambios desde el respaldo.
- **Una migración por paso**: `db push` aplica todas las pendientes juntas. Para separarlas se usaron dos carpetas temporales con copias idénticas (SHA-256) de las migraciones del commit `66dfdb6`: `push-2100` (hasta 2100) y `push-2200` (hasta 2200). Con cada una: `npx supabase db push --workdir <carpeta> --remote=mxszfrqowcvfjxiqrrrv --dry-run`, que listó solo la migración del paso, y después lo mismo con `--yes`.
- **Tras `2100`**:
  - Última migración `20261210002100`; 4 roles (Encargado con 7 permisos, Operador con 5).
  - 10 funciones nuevas, que `anon` no puede ejecutar; `store_access_link_claim` está vedada a `authenticated` y `access_links` está vacía.
  - El Owner sigue activo y con MFA; 1 cuenta.
  - Huellas de negocio idénticas a B1.
- **Tras `2200`**:
  - Verificación posterior exactamente como se esperaba: Administrador sin `prices.write`, Owner con `catalog.publish`, 4 productos `published` (3 activos), `access_links` = 0, Owner activo.
  - Los 4 productos, uno por uno contra el respaldo: mismos precio, precio de comparación, activo, disponibilidad y perfil fiscal. `published_at` queda vacío en los existentes, que se publicaron antes del flujo nuevo.
  - Huellas de negocio idénticas a B1.
  - Conteos: solo cambiaron `roles` (2→4), `permissions` (23→24), `role_permissions` (45→57), `access_links` (nueva, 0), `schema_migrations` (20→22) y `audit_log` (+17, el registro de esos cambios). **Sin cambios** en cuentas, pedidos, historial, pagos, clientes ni configuración fiscal.
---

## 1. Fases y orden exacto

Leyenda: 🧑 = lo haces tú · 🤖 = lo hago yo con tu autorización · 🔒 = punto de no retorno parcial.

### Fase A: preparación (sin tocar Production)

| # | Quién | Acción |
|---|---|---|
| A1 | 🧑 | Inicia sesión en Vercel. En **Deployments**, anota el despliegue que dice **Production** (URL `vacation-pantry-xxxx.vercel.app`, commit y fecha). Es el **punto de regreso**. Indica si es `7d3aa50` o anterior. |
| A2 | ✅ | **Hecho.** Transacción en la `2200`, scripts de reversa y ensayo local (ver 0.5). Commit en `modulo-usuarios`. |
| A3 | 🧑 | En `pantryvacation@gmail.com`: activa la verificación en dos pasos y crea la **contraseña de aplicación** (`docs/USUARIOS.md` → «Correo de invitaciones»). No la compartas en el chat. |
| A4 | 🧑 | En Vercel → Project → Settings → Environment Variables (entornos **Production** y **Preview**): `INVITE_EMAIL_ENABLED=true`, `GMAIL_SMTP_USER=pantryvacation@gmail.com`, `GMAIL_SMTP_APP_PASSWORD` (**Sensitive**), `INVITE_EMAIL_FROM=Vacation Pantry <pantryvacation@gmail.com>`. Confirma también que existe `NEXT_PUBLIC_SITE_URL=https://vacation-pantry.vercel.app` en Production: los enlaces de invitación se arman con ella. |

### Fase B: respaldo verificable y ensayo general (solo lectura en Production)

| # | Quién | Acción |
|---|---|---|
| B1 | ✅ | **Hecho.** Línea base, de solo lectura: guardar el resultado de `prod-baseline.sql` (sección 3) con huellas MD5 de pedidos, líneas, pagos, productos y configuración fiscal. |
| B2 | ✅ | **Hecho.** Respaldo con el CLI de Supabase (solo lee). Los archivos se guardan **fuera del repositorio**, en `C:\Users\Nomi\vp-backups\2026-12-XX\`, porque contienen datos de clientes. |
| B3 | ✅ | **Hecho.** **Verificar el respaldo**: restaurarlo en un Postgres local desechable y comparar conteos y huellas con B1. Deben coincidir. |
| B4 | ✅ | **Hecho.** **Ensayo general** sobre esa copia restaurada: aplicar `2100` y `2200`, correr `supabase/tests/users_module.sql` y `catalog_review.sql`, y repetir la reversa de `supabase/rollbacks/`, que ya se ensayó en local, ahora con datos reales. |
| B5 | 🧑 | Opcional pero recomendado: en Supabase → Database → Backups, confirma que existe el respaldo diario automático de hoy. Según el plan puede no estar disponible para descarga; el de B2 no depende de eso. |

Comandos usados en B2, desde `C:\Users\Nomi\vacation-pantry`, que ya está enlazado al proyecto (el CLI usa un rol de acceso temporal; no pide contraseña):

```powershell
$dir = "C:\Users\Nomi\vp-backups\$(Get-Date -Format yyyy-MM-dd_HHmm)"; New-Item -ItemType Directory -Force $dir
npx supabase db dump --remote --role-only -f "$dir\roles.sql"
npx supabase db dump --remote -f "$dir\schema.sql"
npx supabase db dump --remote --data-only --use-copy -f "$dir\data.sql"
npx supabase db dump --remote --data-only --use-copy -s auth -f "$dir\auth-data.sql"
npx supabase db dump --remote --data-only --use-copy -s supabase_migrations -f "$dir\migrations-history.sql"
Get-FileHash "$dir\*.sql" -Algorithm SHA256 | Format-Table -AutoSize | Out-File "$dir\SHA256.txt"
```

Las fotografías del bucket `catalog` no se respaldan aquí: las migraciones no tocan Storage. Para restaurar, seguir `RESTAURAR.txt`: **`pre-restore.sql` siempre antes de `schema.sql`**.

### Fase C: migraciones en Production (🔒 requiere tu autorización explícita)

Ventana sugerida: hora de poca actividad, sin pedidos en proceso de pago y sin crear productos hasta terminar la fase D.

| # | Quién | Acción |
|---|---|---|
| C1 | ✅ | **Hecho.** Repetir B1 (línea base) justo antes de migrar y comparar con la del respaldo. Si cambió algo, por ejemplo un pedido nuevo, valorar un respaldo nuevo de `data.sql`. |
| C2 | ✅ | **Hecho, por migración (ver 0.7).** Simulación, desde `C:\Users\Nomi\vacation-pantry-usuarios`: `npx supabase db push --remote=mxszfrqowcvfjxiqrrrv --dry-run`. Debe listar **solo** `20261210002100` y `20261210002200`. Si lista otra cosa, se detiene todo. |
| C3 | ✅ | **Hecho, por migración.** Aplicar: `npx supabase db push --remote=mxszfrqowcvfjxiqrrrv --yes`. El CLI exige `--yes` para confirmar; se usa solo con tu autorización. Cada archivo corre en su propia transacción: si algo falla, ese archivo no deja cambios. |
| C4 | ✅ | **Hecho.** Verificar: `npx supabase migration list --remote` (ambas aplicadas) y el script de verificación posterior (sección 3). Las huellas de pedidos, pagos, precios y configuración fiscal deben ser **idénticas** a B1. |

### Fase D: código (🔒 requiere tu autorización explícita)

| # | Quién | Acción |
|---|---|---|
| D1 | 🤖 | `git push -u origin modulo-usuarios` (solo esta rama; no se fusiona a `main`). Vercel construye un Preview. |
| D2 | 🧑 🤖 | Prueba rápida en el **Preview**, ya compatible con la base migrada: entrar como Owner, abrir Usuarios y Catálogo. Las invitaciones **no** se prueban aquí, porque el enlace del correo apunta a Production. |
| D3 | 🧑 | **Promover** ese Preview a Production en Vercel (Deployments → ⋯ → Promote). El código de verificación lo escribes tú. |
| D4 | 🤖 | Verificación de humo en Production (sección 4.1). |

Entre C3 y D3 debe pasar el menor tiempo posible: es la ventana del hallazgo 2.

### Fase E: pruebas funcionales en Production (sección 4)

Requieren crear cuentas de prueba reales. Propuesta: usar **alias de la misma cuenta Gmail**, que llegan al mismo buzón: `pantryvacation+admin@gmail.com`, `pantryvacation+encargado@gmail.com` y `pantryvacation+operador@gmail.com`. Cada una necesita registrar su MFA con tu app de autenticación. Al terminar se **desactivan**; nunca se borran.

---

## 2. Riesgos

| Riesgo | Probabilidad | Impacto | Mitigación |
|---|---|---|---|
| Falla una migración a la mitad | Baja (ensayada sobre copia real) | Medio | Transacción por archivo (A2); ensayo B4; se reintenta tras corregir |
| No se pueden crear productos entre C3 y D3 | Segura, si se intenta | Bajo | No crear productos en esa ventana; promover de inmediato |
| Código nuevo publicado sin migraciones | Baja | Alto (portal) | Orden C → D obligatorio; D2 lo detecta antes de promover |
| El Preview escribe en la base real | Segura si se usa | Bajo | En D2 solo se navega, sin crear datos |
| Gmail rechaza o marca como spam | Media | Bajo | El enlace siempre se puede copiar; la tabla muestra «Falló»; revisar la carpeta Spam |
| Contraseña de aplicación revocada (cambio de contraseña de Google) | Baja | Bajo | Crear otra y actualizar Vercel; mientras tanto, copiar el enlace |
| Cuentas y productos de prueba quedan en Production | Segura | Bajo | Correos `+alias`; desactivar las cuentas y archivar los borradores de prueba; quedan en auditoría |
| El Administrador pierde `prices.write` | Segura | Nulo hoy (0 cuentas) | El Owner lo concede en Usuarios si algún día lo necesita |
| El respaldo contiene datos personales | Segura | Medio | Guardado fuera del repositorio, nunca en GitHub; borrarlo tras 30 días |
| Promover pide el código de Vercel | Segura | — | Lo escribes tú en D3 |

---

## 3. Consultas de verificación (solo lectura)

`prod-baseline.sql` se ejecuta en B1 y otra vez en C4, D4 y al final de E. Las huellas deben coincidir.

```sql
select json_build_object(
  'orders',            (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.orders t),
  'order_items',       (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.order_items t),
  'order_history',     (select count(*) from public.order_status_history),
  'payments',          (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.payments t),
  'refunds',           (select count(*) from public.refunds),
  'product_prices',    (select md5(coalesce(string_agg(id || ':' || price_cents || ':' || coalesce(compare_at_price_cents, 0) || ':' || tax_profile_id || ':' || is_active || ':' || availability, ',' order by id), '')) from public.products),
  'tax_profiles',      (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.tax_profiles t),
  'tax_profile_rates', (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.tax_profile_rates t),
  'store_settings',    (select md5(coalesce(string_agg(t::text, ','), '')) from public.store_settings t),
  'payment_providers', (select md5(coalesce(string_agg(t::text, ',' order by t.code), '')) from public.payment_providers t),
  'coupons',           (select count(*) from public.coupons),
  'delivery_slots',    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.delivery_slots t)
) as baseline;
```

Excepciones esperadas:

- `product_prices` no cambia con las migraciones. Solo cambiará si en la fase E publicas el producto de prueba.
- `orders`, `payments` y `order_history` también cambian por actividad normal, por ejemplo la tarea que vence el pedido `pending_payment` o un cliente que paga. Por eso B1 se toma **justo antes de C3**, y si alguna huella cambia se revisa qué fila cambió antes de seguir.

Validada en Production (solo lectura) el 2026-12-09: la consulta corre sin errores y ya hay huellas de referencia; B1 se volverá a tomar el día de la ejecución.

Verificación posterior a C3:

```sql
select json_build_object(
  'roles', (select json_agg(code order by code) from public.roles),
  'admin_has_prices', exists(select 1 from public.role_permissions where role_code='admin' and permission_code='prices.write'),
  'owner_has_publish', exists(select 1 from public.role_permissions where role_code='owner' and permission_code='catalog.publish'),
  'products_by_status', (select json_object_agg(publication_status, n) from (select publication_status, count(*) n from public.products group by 1) x),
  'products_active', (select count(*) from public.products where is_active),
  'access_links', (select count(*) from public.access_links),
  'owner_ok', (select bool_and(u.is_active) from public.admin_users u join public.user_roles r on r.user_id = u.id where r.role_code = 'owner')
);
-- Esperado: roles admin,manager,operator,owner · admin_has_prices=false · owner_has_publish=true
--           products_by_status {"published":4} · products_active=3 · access_links=0 · owner_ok=true
```

---

## 4. Pruebas posteriores

### 4.1 Humo, justo después de promover (D4)

- [ ] `/es` y `/en` cargan; el catálogo muestra los **mismos 3 productos activos** con los mismos precios.
- [ ] Agregar un producto al carrito y abrir `/es/checkout`. El formulario **ya no pide** llegada, salida, hora ni huéspedes (`7d3aa50`). **No se envía ningún pedido.**
- [ ] `/es/admin/login` con el Owner y MFA: entra al tablero.
- [ ] Portal → Pedidos: aparecen los 5 pedidos con sus estados. Abrir uno y ver su detalle y pagos.
- [ ] Portal → Perfiles fiscales, Configuración y Tipo de cambio: se ven igual que antes.
- [ ] Consulta de línea base: las huellas coinciden con B1.

### 4.2 Owner

- [ ] Usuarios: la lista carga y ya no aparece el error de antes.
- [ ] Permisos del Administrador: «Modificar precios» y «Aprobar, publicar y archivar» aparecen **apagados**; «Administrar usuarios» y «Consultar catálogo», bloqueados.
- [ ] Tu propia fila no permite cambiar rol, desactivar ni restablecer.

### 4.3 Invitaciones por correo

- [ ] Nuevo empleado → `pantryvacation+encargado@gmail.com`, rol Encargado, correo en español. El portal dice «Enviamos el enlace» y la tabla de enlaces muestra **Enviado**.
- [ ] El correo llega desde `pantryvacation@gmail.com`, con rol, vencimiento a 48 h y «un solo uso». Si no llega, revisa la carpeta Spam.
- [ ] Abrir el enlace, definir contraseña, iniciar sesión y registrar el MFA. La cuenta queda activa como Encargado.
- [ ] **Reutilizar el mismo enlace**: debe decir «enlace inválido».
- [ ] Invitar a `pantryvacation+admin@gmail.com` (Administrador) y a `pantryvacation+operador@gmail.com` (Operador), y completar ambos registros.
- [ ] Revocar una invitación pendiente de prueba: su enlace deja de servir.
- [ ] Restablecer el acceso del Operador: llega el correo de restablecimiento; tras usarlo, la contraseña anterior ya no sirve y vuelve a pedir el MFA.
- [ ] Con otra sesión que no sea Owner, por ejemplo el Administrador, no existe el botón «Nuevo empleado» ni la página Usuarios.

### 4.4 Encargado: permisos de catálogo

- [ ] Catálogo → Nuevo producto: no puede escribir precio ni elegir perfil fiscal, y ve el aviso «Se guarda como borrador».
- [ ] Guardar: el producto aparece como **Borrador · Sin precio** y **no** aparece en la tienda.
- [ ] Subir una foto, editar la descripción y marcarlo «No disponible»: todo funciona.
- [ ] «Enviar a aprobación»: pasa a **Pendiente de aprobación**.
- [ ] En un producto publicado: puede desactivarlo y reactivarlo, pero el campo de precio está bloqueado.
- [ ] No ve el botón «Aprobar y publicar».
- [ ] Pedidos: los ve y puede operar entregas. No puede cancelar ni verificar pagos.

### 4.5 Owner: aprobación

- [ ] Filtro «Sin publicar»: aparece el borrador del Encargado; «Aprobar y publicar» está desactivado mientras no tenga precio.
- [ ] Asignar precio → «Aprobar y publicar»: queda **Publicado** y activo, y aparece en la tienda.
- [ ] Desactivarlo y luego **archivarlo** como dato de prueba. *(Archivar todavía no tiene botón en el portal; propuesta: dejarlo desactivado, o archivarlo con una consulta que ejecutaría yo con tu autorización.)*

### 4.6 Administrador

- [ ] Sin concesión: crea borradores, pero no asigna precios ni publica.
- [ ] El Owner le concede «Modificar precios» y «Aprobar, publicar». El Administrador puede hacerlo **de inmediato** (refrescando la página).
- [ ] El Owner se los retira: deja de poder hacerlo.

### 4.7 Operador

- [ ] Entra y ve Pedidos y Entregas; Catálogo es de solo lectura (sin «Nuevo producto»).
- [ ] No ve Usuarios, Pagos (verificar), Cupones ni Configuración.

### 4.8 Desactivación

- [ ] El Owner desactiva al Operador: su sesión abierta pierde el acceso al recargar y ya no puede iniciar sesión.

### 4.9 Cierre

- [ ] Desactivar las 3 cuentas de prueba, o dejarlas activas si las vas a usar.
- [ ] Ejecutar la línea base otra vez: pedidos, pagos y configuración fiscal idénticos a B1.
- [ ] Portal → Auditoría: aparecen las invitaciones, cambios de rol, permisos y publicación, con el Owner como actor.

---

## 5. Recuperación ante fallos

| Situación | Qué hacer |
|---|---|
| **C2** lista migraciones inesperadas | Detener. No aplicar. Revisar la carpeta `supabase/migrations`. |
| **C3** falla | La transacción del archivo que falló se deshace sola. `npx supabase migration list --remote` muestra qué quedó aplicado. Si `2100` se aplicó y `2200` no, el código actual sigue funcionando normal: corregir `2200`, ensayarla sobre la copia (B3) y reintentar. |
| Problema tras C3, **antes** de promover | Opción 1, preferida: corregir con una migración nueva. Opción 2, solo con tu autorización: ejecutar en Supabase → SQL Editor primero `supabase/rollbacks/20261210002200_catalog_review.down.sql` y después `supabase/rollbacks/20261210002100_users_module.down.sql`, ensayados en local y en B4. Cada uno es una transacción, se niega si perdería datos y borra su fila de `supabase_migrations.schema_migrations`. Antes de la `2100` hay que quitar los roles Encargado u Operador a las cuentas que los tengan. |
| Problema **después** de promover (código) | Vercel → Deployments → el despliegue anotado en A1 → **Instant Rollback** o Promote. El código anterior funciona con la base nueva (salvo crear productos: hallazgo 2), así que la base **no** se revierte por esto. |
| Correo no funciona | No bloquea nada: el Owner copia el enlace. Revisar las variables de Vercel y la contraseña de aplicación. Para apagar el envío: `INVITE_EMAIL_ENABLED` distinto de `true` y volver a desplegar. |
| Se perdieron o dañaron datos (muy improbable: las migraciones no borran ni actualizan filas de negocio) | Comparar con la línea base para saber qué cambió. Restaurar **solo** las filas afectadas desde `data.sql` (B2), con tu autorización; para extraerlas, restaurar primero el respaldo en una pila local siguiendo `RESTAURAR.txt`. Restaurar el respaldo completo encima de Production sería el último recurso: pierde todo lo ocurrido después de B2. |

---

## 6. Autorizaciones necesarias, por separado

1. ~~**A2**~~: hecho.
2. ~~**B2–B4**~~: hecho.
3. ~~**C3**~~: hecho.
4. **D1**: subir `modulo-usuarios` a GitHub.
5. **D3**: promover en Vercel (tú).
6. **E**: crear cuentas de prueba con correos `+alias` y un producto de prueba en Production.
