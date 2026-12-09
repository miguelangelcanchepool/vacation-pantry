# Procedimiento de publicación · Vacation Pantry

Procedimiento ejecutable paso por paso. Cada paso dice **quién** lo hace, **qué comando** usar y
**cómo saber que salió bien**. Si un criterio de éxito no se cumple: detenerse, no improvisar, y
seguir la sección [Recuperación](#recuperación).

- Código a publicar: rama `fase-final-fiscal`, commit `ebc56db` (o posterior solo con documentación).
- Supabase: proyecto `mxszfrqowcvfjxiqrrrv` (único proyecto: producción). Migraciones 0100–1900 aplicadas.
- Vercel: proyecto actual, dominio `https://vacation-pantry.vercel.app` (sin cambios).
- Sitio publicado hoy: `origin/main` = `1abd9f9` (catálogo estático de demostración; no usa la base).

Leyenda: 🟢 se puede hacer ya, sin riesgo · 🟠 requiere autorización del propietario · 🔵 espera a terceros
(contador, titular de Mercado Pago).

---

## 0. Qué se comprobó antes de escribir este procedimiento (9 dic 2026)

| Comprobación | Resultado |
|---|---|
| Rama y commit | `fase-final-fiscal` en `ebc56db`; árbol limpio (solo archivos excluidos a propósito). `origin/main` es ancestro: la publicación es *fast-forward*. |
| Esquema de producción vs. 0100–1900 (lectura, OpenAPI de PostgREST) | **Sin deriva**: 35 tablas/vistas idénticas; las únicas diferencias son las 3 vistas/tablas y 32 columnas que crea la migración 2000. Ningún objeto de 2000 existe ya. |
| Datos de producción que toca 2000 (lectura) | 5 perfiles `DEMO_*` coherentes (todos reciben su versión de tasa); no existen `IVA16`, `IVA0`, `IVA_EXENTO`, `ENTREGA_IVA16`; 1 producto; 2 categorías; 0 cupones; 4 pedidos de prueba. |
| Objetos que 2000 reemplaza | Cada uno reemplaza su **última** versión (create_order de 1500; sustituciones y pedido del cliente de 1600; vista del catálogo de 0700). 1700–1900 no los modifican: no se pierde ningún arreglo anterior. |
| Ensayo completo en local | Base 0100–1900 con datos de la misma forma que producción y 2 pedidos creados antes de 2000 → `migration list` (solo 2000 pendiente) → `db push --dry-run` → `db push` (3 s) → verificación SQL (15/15) → pedido anterior legible y vence normalmente → venta con DEMO rechazada → asignación fiscal (idempotente) → pedido nuevo con IVA de productos y de entrega correcto. |
| Reversión funcional | `docs/sql/reversion-20261209002000.sql` probada en el mismo ensayo: sin pérdida de datos (pedidos y tasas intactos, pedido creado con 2000 sigue legible). |
| Respaldo lógico | `supabase db dump` (roles, esquema, datos) probado en local: incluye `public`, `private` y `auth`. **No se ensayó** una restauración completa desde el volcado. |
| CLI de Supabase 3.5 | El destino **predeterminado es la base local**. `--linked` está obsoleto: usar `--remote` y comprobar siempre la línea `Target:` de la salida. |
| Vercel Hobby | Documentación oficial: tareas como máximo **una vez al día**; si `vercel.json` pide más, **el despliegue falla** ("Hobby accounts are limited to daily cron jobs"). Hoy `vercel.json` pide cada 15 min y cada hora → ver [paso 7](#7-plan-de-vercel-y-tareas-programadas-). |

### Riesgos y pérdida de datos

| Riesgo | Valoración | Mitigación |
|---|---|---|
| Pérdida de datos al migrar | **Ninguna**: 2000 solo agrega columnas anulables o con valor constante, tablas, vistas, disparadores y funciones; no borra ni reescribe filas (solo inserta perfiles base y versiones de tasa). | Respaldo previo (paso 2). |
| Falla a mitad de la migración | Una sola transacción (`begin … commit`): si falla, no queda nada aplicado. | Repetir tras corregir; nunca aplicar bloques sueltos. |
| Bloqueos de tablas | `ALTER TABLE` en `orders`, `order_items`, `products`, `store_settings`, `tax_profiles`: bloqueo exclusivo de milisegundos (tablas pequeñas, columnas sin reescritura). El sitio publicado no usa la base. | Ejecutar fuera de horario de pedidos. |
| La tienda queda vacía | Con el código nuevo, la vista pública solo muestra productos con perfil fiscal listo. Sin clasificar → 0 productos. | El catálogo se configura **antes** de desplegar (paso 6). |
| Vercel Hobby rechaza el despliegue | Seguro si no se decide el plan. | Paso 7 (decisión del propietario). |
| Vistas previas de Vercel usan la base de producción | Solo hay un proyecto de Supabase. | En la vista previa solo se navega y se inicia sesión; los pedidos de prueba se hacen en producción con `@example.com` (paso 10). |
| `NEXT_PUBLIC_*` se fijan al compilar | Cambiarlas exige volver a desplegar. | Configurarlas antes del primer despliegue (paso 8). |
| Pedidos de prueba `VP-000001`–`VP-000004` | `VP-000004` sigue "en preparación" con reembolso parcial. | Decisión del propietario: cerrarlo desde el portal antes de abrir ventas. |

---

## Requisitos previos

| # | Requisito | Quién | Cómo se comprueba |
|---|---|---|---|
| R1 | Docker Desktop en marcha (lo usa `supabase db dump`) | Operador | `docker info` responde sin error |
| R2 | Node y dependencias instaladas en el proyecto | Operador | `npm ci` termina sin error |
| R3 | Sesión de la CLI de Supabase con una cuenta con acceso al proyecto | Propietario | `npx supabase projects list` muestra `mxszfrqowcvfjxiqrrrv` |
| R4 | Acceso al panel de Vercel del proyecto (Settings) y a GitHub con permiso de push | Propietario | — |
| R5 | Decisión del plan de Vercel (paso 7) | Propietario 🟠 | — |
| R6 | Perfiles fiscales validados por el contador: `IVA16`, `IVA0`, `IVA_EXENTO`, `ENTREGA_IVA16`, y la clasificación de cada producto con claves SAT | Contador 🔵 | Documento o correo del contador |
| R7 | Catálogo real: categorías, CSV de productos (plantilla del portal), fotos, precios reales | Dueña 🔵 | Archivo CSV listo |
| R8 | Tarifa de entrega real (importe) | Dueña 🔵 | — |
| R9 | Datos bancarios y número de WhatsApp para transferencias (ya configurados; confirmar que son los reales) | Dueña 🔵 | Portal → Configuración de la tienda |
| R10 | Carpeta de respaldos **fuera del repositorio** y con acceso restringido (los volcados contienen datos de clientes y cuentas) | Propietario | — |

Nunca se escriben secretos en el chat, en archivos del repositorio ni en el historial de la terminal.

---

## Orden de ejecución

| Paso | Qué | Tipo | Depende de |
|---|---|---|---|
| 1 | Comprobación local del código | 🟢 | — |
| 2 | Respaldo | 🟠 | R1, R3, R10 |
| 3 | Comprobación previa de la base (solo lectura) | 🟢 | R3 |
| 4 | Aplicar la migración 2000 | 🟠 | 2, 3 |
| 5 | Verificación posterior (solo lectura) | 🟢 | 4 |
| 6 | Configuración fiscal, tarifa y catálogo real | 🟠🔵 | 5, R6–R9 |
| 7 | Plan de Vercel y tareas programadas | 🟠 | R5 |
| 8 | Variables de entorno en Vercel y ajustes de Supabase Auth | 🟠 | 7 |
| 9 | Push y vista previa | 🟠 | 6, 8 |
| 10 | Despliegue a producción | 🟠 | 9 |
| 11 | Pruebas de aceptación | 🟢 | 10 |
| 12 | Apertura de ventas | 🟠 | 11 |
| 13 | Mercado Pago (después, sin bloquear la apertura) | 🔵 | Credenciales |

Todos los comandos se ejecutan en PowerShell desde la carpeta del proyecto:

```powershell
Set-Location C:\Users\Nomi\vacation-pantry
```

---

## 1. Comprobación local del código 🟢

```powershell
git fetch origin
```
```powershell
git status -sb
```
```powershell
git log --oneline -1
```
```powershell
npm ci
```
```powershell
npm test
```
```powershell
npm run typecheck
```
```powershell
npm run lint
```
```powershell
npm run build
```

**Éxito:**
- La rama es `fase-final-fiscal` y el último commit es `ebc56db`, o uno posterior que solo cambie documentación.
- `git status` no muestra archivos modificados, solo los no versionados excluidos a propósito.
- Las pruebas terminan con `fail 0`.
- `typecheck`, `lint` y `build` terminan sin errores.

---

## 2. Respaldo 🟠

### 2.1 Respaldo del plan de Supabase (panel)
Supabase → Project → **Database → Backups**.
- Si hay respaldos diarios (plan de pago): anotar la fecha y hora del más reciente; debe ser de las
  últimas 24 h.
- Si el plan no ofrece respaldos (Free), el respaldo lógico 2.2 es el **único** respaldo: es obligatorio.

### 2.2 Respaldo lógico con la CLI (obligatorio)
Inicia sesión una vez. La sesión se abre en el navegador, así que no hace falta escribir la contraseña de la base:

```powershell
npx supabase login
```
Comprobar que el proyecto está ligado al correcto. Debe mostrar `mxszfrqowcvfjxiqrrrv`:

```powershell
Get-Content supabase\.temp\project-ref
```
Si no muestra ese valor, ligarlo:

```powershell
npx supabase link --project-ref mxszfrqowcvfjxiqrrrv
```
Crear la carpeta del respaldo fuera del repositorio:

```powershell
$respaldo = Join-Path $env:USERPROFILE ("respaldos-vacation-pantry\" + (Get-Date -Format "yyyyMMdd-HHmm")); New-Item -ItemType Directory -Force $respaldo | Out-Null; $respaldo
```
```powershell
npx supabase db dump --remote --role-only -f "$respaldo\roles.sql"
```
```powershell
npx supabase db dump --remote -f "$respaldo\esquema.sql"
```
```powershell
npx supabase db dump --remote --data-only --use-copy -f "$respaldo\datos.sql"
```
Comprobación del respaldo:

```powershell
Get-ChildItem $respaldo | Select-Object Name, Length
```
```powershell
(Select-String -Path "$respaldo\esquema.sql" -Pattern 'tax_profiles' -SimpleMatch | Measure-Object).Count; (Select-String -Path "$respaldo\datos.sql" -Pattern 'AGU-CIEL-1500' -SimpleMatch | Measure-Object).Count
```

**Éxito:**
- Las tres descargas indican `Target: remote` (o el proyecto `mxszfrqowcvfjxiqrrrv`). Si dicen `local stack`, el respaldo **no sirve**: repetir.
- Los tres archivos existen y tienen más de 0 bytes.
- Los dos conteos son mayores que 0.
- Anotar la ruta del respaldo en la bitácora de publicación.

> El volcado contiene datos personales y las cuentas de `auth`. No se sube a ningún servicio, no se
> comparte por chat y no se guarda dentro del repositorio.

---

## 3. Comprobación previa de la base (solo lectura) 🟢

### 3.1 Historial de migraciones
```powershell
npx supabase migration list --remote
```
**Éxito:**
- La salida indica el destino remoto.
- Las versiones `20261208000100` a `20261208001900` tienen valor en local y remoto.
- **Solo** `20261209002000` aparece sin valor remoto.

Cualquier otra diferencia (una versión remota que no está en local, o una anterior sin aplicar) → **detenerse**.

### 3.2 Ensayo (no cambia nada)
```powershell
npx supabase db push --remote --dry-run
```
**Éxito:** `Would push these migrations:` lista **únicamente** `20261209002000_fiscal_module.sql`.

### 3.3 Conteos de referencia
Supabase → **SQL Editor**, pegar y ejecutar (solo consultas):

```sql
select (select count(*) from public.tax_profiles) as perfiles,
       (select count(*) from public.products) as productos,
       (select count(*) from public.orders) as pedidos,
       (select count(*) from public.order_items) as lineas,
       (select count(*) from public.tax_profiles where code in ('IVA16','IVA0','IVA_EXENTO','ENTREGA_IVA16')) as perfiles_base_ya_existentes,
       to_regclass('public.tax_profile_rates') is null as tabla_tasas_no_existe,
       (select count(*) from pg_type where typname = 'ieps_quota_measure') as tipo_ieps_ya_existe,
       (select count(*) from public.tax_profiles
         where not ((iva_treatment = 'taxed' and iva_rate > 0) or (iva_treatment <> 'taxed' and iva_rate = 0))) as perfiles_incoherentes;
```

**Éxito (valores al 9 dic 2026):**

| Columna | Valor esperado |
|---|---|
| `perfiles` | 5 |
| `productos` | 1 |
| `pedidos` | 4 |
| `perfiles_base_ya_existentes` | 0 |
| `tabla_tasas_no_existe` | `true` |
| `tipo_ieps_ya_existe` | 0 |
| `perfiles_incoherentes` | 0 |

Anotar los cuatro conteos. Si `perfiles_incoherentes` > 0, ese perfil quedaría sin tasa y sus productos no se podrían vender. No bloquea la migración, pero hay que corregirlo en el paso 6.

---

## 4. Aplicar la migración 2000 🟠

Solo con los pasos 2 y 3 en verde, y con autorización expresa del propietario.

```powershell
npx supabase db push --remote
```
La CLI pide confirmación; responder **y** solo si lista únicamente `20261209002000_fiscal_module.sql`.

**Éxito:**
- La salida muestra `Applying migration 20261209002000_fiscal_module.sql...` y termina en `Finished supabase db push.`, sin `ERROR`.
- El ensayo tardó unos 3 segundos.

**Si falla:**
- No se aplicó nada, porque es una sola transacción. Copiar el mensaje de error, **no reintentar** y revisarlo antes de volver a ejecutar.
- Ejecutar `npx supabase migration list --remote`: `20261209002000` debe seguir sin valor remoto.

---

## 5. Verificación posterior (solo lectura) 🟢

1. Supabase → SQL Editor → pegar **todo** `docs/sql/verificacion-20261209002000.sql` → ejecutar.
2. Para confirmar el historial, ejecutar en PowerShell:
   ```powershell
   npx supabase migration list --remote
   ```
3. Confirmar que el sitio publicado no cambió:
   ```powershell
   (Invoke-WebRequest -UseBasicParsing https://vacation-pantry.vercel.app/es).StatusCode
   ```

**Éxito:**
- Las 15 filas de la verificación muestran `ok = t`.
- Los conteos finales coinciden con el paso 3.3, salvo `perfiles` = anterior + 4 y `versiones_de_tasa` = `perfiles`.
- `productos_visibles` = 0, porque el producto sigue con un perfil DEMO.
- `20261209002000` aparece con valor remoto.
- El sitio responde `200`. Es el sitio anterior, que no usa la base.

Si alguna fila sale `false`, ir a [Recuperación](#recuperación), caso B.

---

## 6. Configuración fiscal, tarifa y catálogo real 🟠🔵

Se hace **antes** de desplegar, desde el portal ejecutado en la computadora del operador contra
la base de producción. Así cada cambio queda auditado con el usuario y con MFA. El sitio
público no cambia mientras tanto.

Iniciar el portal en local. `.env.local` ya apunta a producción y tiene `ADMIN_DATA_SOURCE=supabase`:

```powershell
npm run dev
```
Abrir `http://localhost:3000/es/admin/login`, iniciar sesión con la cuenta Owner y el código TOTP.

> Todo lo que se haga en este portal local es **real** (base de producción). No crear pedidos de prueba aquí.

Orden obligatorio, porque cada paso necesita el anterior:

| # | Acción (Portal) | Criterio de éxito |
|---|---|---|
| 6.1 | **Configuración → Perfiles fiscales**: revisar con el contador `IVA16`, `IVA0`, `IVA_EXENTO`, `ENTREGA_IVA16` (tasa vigente, fundamento). Si el contador pide otro perfil (p. ej. IEPS), crearlo aquí con su tasa. Marcar cada perfil como **validado** con la nota del contador. | Cada perfil que se usará: activo, con tasa vigente y "Validado". |
| 6.2 | **Configuración de la tienda**: tarifa de entrega real (R8), perfil `ENTREGA_IVA16`, clave SAT de producto/servicio y de unidad que indique el contador; confirmar instrucciones bancarias ES/EN y WhatsApp. | Guardado sin error; el perfil de la entrega ya no es `DEMO_ENTREGA_16`. |
| 6.3 | **Catálogo → Categorías**: crear las categorías reales (el `slug` es el que irá en la columna `category_slug` del CSV). | Todas las categorías del CSV existen y están activas. |
| 6.4 | **Catálogo → Productos → Importar CSV**: descargar la plantilla, llenarla (una fila por producto; `tax_profile_code` real por fila; precios con impuestos incluidos), cargar y pulsar **Revisar** (no aplica nada). | 0 errores en la revisión. Errores típicos: categoría inexistente, perfil DEMO o inactivo, precio inválido, SKU o slug repetido. |
| 6.5 | Pulsar **Aplicar**. | El resumen coincide con el número de filas (altas + cambios). |
| 6.6 | **Fotos**: subir la foto principal de cada producto desde su ficha. | Cada producto tiene foto principal. |
| 6.7 | **Clasificación fiscal del catálogo**: revisar cada producto (perfil, claves SAT, litros por unidad si hay IEPS por litro) y marcar **Validado** cuando el contador lo confirme. Incluye `AGU-CIEL-1500` (propuesta: `IVA16`, `docs/FISCAL.md` §4). | Filtro "No se pueden vender" vacío; "Pendientes" vacío o aceptado por el propietario. |
| 6.8 | **Perfiles fiscales**: desactivar los perfiles `DEMO_*` que ya no use ningún producto ni la entrega (no se borran; los pedidos anteriores conservan su foto). | Ningún perfil DEMO activo. |

Alternativa solo para `AGU-CIEL-1500`, la entrega y los DEMO: `docs/sql/fiscal-asignacion-propuesta.sql`
en el SQL Editor. Es idempotente y quedó probado en el ensayo, pero el portal es preferible porque deja auditoría por usuario.

Al terminar, detener el portal local (Ctrl+C) y ejecutar:

```powershell
npm run check:production
```

**Éxito del paso 6:** solo quedan como bloqueo `NEXT_PUBLIC_SITE_URL` y `CRON_SECRET`. Son variables de Vercel (paso 8) y en `.env.local` se dejan como están. Los avisos (Mercado Pago, villas) no bloquean.

**Catálogo:** los 50 productos del sitio actual son ficticios y **no** se migran. El catálogo real es
el del CSV.

---

## 7. Plan de Vercel y tareas programadas 🟠

**Situación.** `vercel.json` programa `/api/cron/expire` cada 15 min y `/api/cron/reconcile` cada hora.
En Hobby el despliegue **falla** con esa configuración. Si el plan actual es Hobby, el paso 10 no
se puede completar sin decidir esto. Vercel → Settings → Billing muestra el plan.

| Opción | Qué implica | Riesgos | Cambios |
|---|---|---|---|
| **A. Vercel Pro** (recomendada) | Tareas cada minuto como mínimo y precisión al minuto; se conserva `vercel.json` tal cual. | Costo mensual por asiento de desarrollador. | Ninguno en el código. |
| B. Hobby + tareas diarias | Cambiar ambos horarios a diario, p. ej. `0 10 * * *` (UTC, 4–5 a. m. en Cancún). | Un pedido sin pago (plazo 2 h) se cancela solo hasta ~24 h después, con precisión de ±59 min; mientras tanto ocupa cupo de horario y cupón (hoy sin cupones ni cupo máximo, impacto bajo). La conciliación de Mercado Pago sería diaria (el webhook sigue siendo inmediato). Los términos de Vercel limitan Hobby a "personal or non-commercial use": una tienda que vende parece uso comercial (confirmarlo con Vercel). | 1 línea por tarea en `vercel.json` y un commit nuevo (requiere aprobación). |
| C. Hobby + `pg_cron` en Supabase para el vencimiento | La base ejecuta `private.expire_unpaid_orders()` cada 15 min; la conciliación queda diaria en Vercel. | Migración nueva sin ensayar; dos lugares con tareas programadas. Sigue el tema de uso comercial en Hobby. | Migración nueva y cambio en `vercel.json`. |
| D. Programador externo (GitHub Actions, cron-job.org) | Llama a las rutas con `CRON_SECRET`. | El secreto vive en un tercero; GitHub no garantiza la puntualidad; otra pieza que vigilar. | `vercel.json` sin tareas o diario + configuración externa. |

**Recomendación: A (Pro).** Es la única que:
- no cambia código ya probado;
- conserva el vencimiento a los 15 min;
- evita la duda sobre el uso comercial.

Si el propietario no contrata Pro, la alternativa es **B** como solución temporal, aceptando por escrito el retraso del vencimiento. Requiere un commit de una línea por tarea, que **no** se ha hecho.

**Éxito:** el plan está decidido y, si fue B, el commit del cambio está revisado y aprobado.

---

## 8. Variables de entorno en Vercel y Supabase Auth 🟠

Vercel → Project → **Settings → Environment Variables**. Los valores secretos se copian
directamente del panel de origen al de Vercel. Para estas variables se marca **Sensitive**:
- `SUPABASE_SECRET_KEY`
- `CRON_SECRET`
- `MERCADOPAGO_ACCESS_TOKEN`
- `MERCADOPAGO_WEBHOOK_SECRET`

| Variable | Production | Preview | De dónde sale el valor |
|---|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | `https://vacation-pantry.vercel.app` (sin `/` final) | el mismo | Fijo |
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto | la misma | Supabase → Settings → API |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | llave `sb_publishable_…` | la misma | Supabase → Settings → API Keys |
| `SUPABASE_SECRET_KEY` | llave `sb_secret_…` · **Sensitive** | la misma · **Sensitive** | Supabase → Settings → API Keys |
| `ADMIN_DATA_SOURCE` | `supabase` | `supabase` | Fijo |
| `STORE_DATA_SOURCE` | `supabase` | `supabase` | Fijo (fuera de desarrollo se ignora: siempre Supabase) |
| `CRON_SECRET` | 64 caracteres hexadecimales · **Sensitive** | *no configurar* (las tareas solo corren en producción) | Generar en la terminal propia, ver abajo |
| `APP_ENV` | *no configurar* (`VERCEL_ENV=production` ya activa las reglas de producción) | *no configurar* | — |
| `MERCADOPAGO_ACCESS_TOKEN` | *no configurar hasta el paso 13* | — | Titular de Mercado Pago |
| `MERCADOPAGO_WEBHOOK_SECRET` | *no configurar hasta el paso 13* | — | Titular de Mercado Pago |
| `MERCADOPAGO_ENVIRONMENT` | *no configurar hasta el paso 13* (`sandbox` primero) | — | — |

Generar `CRON_SECRET` y copiarlo al portapapeles sin mostrarlo en pantalla:

```powershell
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" | Set-Clipboard
```
Pegarlo directamente en Vercel. Después, vaciar el portapapeles:

```powershell
Set-Clipboard -Value " "
```

**Supabase → Authentication** (comprobar, no cambiar lo que ya esté bien):
- *Sign In / Providers*: **Allow new users to sign up = desactivado**.
- *Multi-Factor*: **TOTP habilitado**.
- *URL Configuration*: *Site URL* = `https://vacation-pantry.vercel.app`.
- *Data API*: el esquema `private` **no** está entre los expuestos.

**Éxito del paso 8:**
- Las 7 variables de Production configuradas, con los secretos marcados Sensitive.
- Ninguna variable `MERCADOPAGO_*` configurada todavía.
- Los 4 ajustes de Auth comprobados.

---

## 9. Push y vista previa 🟠

```powershell
git push -u origin fase-final-fiscal
```
Vercel crea un despliegue de **vista previa** (Deployments → rama `fase-final-fiscal`).

**Qué se prueba en la vista previa:** solo navegar e iniciar sesión, porque usa la base de producción.
- La tienda muestra el catálogo real con fotos y precios, sin aviso de "Tienda de demostración".
- Fichas, búsqueda y carrito funcionan en celular y computadora.
- `/es/admin/login` permite entrar con TOTP; Dashboard, Pedidos, Catálogo y Perfiles fiscales cargan sin errores.
- **No** crear pedidos en la vista previa.

**Éxito:**
- El *build* de Vercel está en verde.
- Todo lo anterior se ve correcto.

Si el build falla por las tareas (Hobby): volver al paso 7.

---

## 10. Despliegue a producción 🟠

La rama de producción de Vercel es `main`. Comprobarlo en Settings → Git → *Production Branch*.

```powershell
git switch main
```
```powershell
git merge --ff-only fase-final-fiscal
```
```powershell
git log --oneline -1
```
```powershell
git push origin main
```
```powershell
git switch fase-final-fiscal
```

**Éxito:**
- `merge --ff-only` no crea commit de fusión y `main` queda en el mismo commit que `fase-final-fiscal`.
- Vercel → Deployments muestra el despliegue de producción en verde.
- Ejecutar estas comprobaciones:
  ```powershell
  (Invoke-WebRequest -UseBasicParsing https://vacation-pantry.vercel.app/es/tienda).StatusCode
  ```
  ```powershell
  try { Invoke-WebRequest -UseBasicParsing https://vacation-pantry.vercel.app/api/cron/expire } catch { $_.Exception.Response.StatusCode.value__ }
  ```
  ```powershell
  try { Invoke-WebRequest -UseBasicParsing https://vacation-pantry.vercel.app/api/webhooks/mercadopago } catch { $_.Exception.Response.StatusCode.value__ }
  ```
  Esperado:
  - tienda: `200`;
  - tarea sin secreto: `401`. Un `503` indicaría que falta `CRON_SECRET`;
  - webhook con GET: `405`.

---

## 11. Pruebas de aceptación (antes de abrir ventas) 🟢

Todas en **producción**, con datos de prueba (`nombre@example.com`). Al final se cancelan los pedidos de
prueba. Cada prueba se marca como superada solo si se observó el resultado esperado.

| # | Prueba | Resultado esperado |
|---|---|---|
| A1 | Tienda en computadora y celular: inicio, categorías, búsqueda, ficha, cambio MXN/USD | Solo productos reales, sin "Demo"; sin desborde horizontal en celular; precios coinciden con el CSV. |
| A2 | Seguridad de lectura anónima. En PowerShell: `Invoke-RestMethod "$env:SB_URL/rest/v1/tax_profile_rates?select=id" -Headers @{apikey=$env:SB_PUB}` (tras definir esas dos variables en la sesión con la URL y la llave **publicable**) | Respuesta vacía o error de permisos: anon no ve tasas. El catálogo (`public_catalog_products`) sí responde. |
| A3 | Pedido por transferencia: 2 productos, fecha de entrega válida, WhatsApp | Página del pedido con número `VP-…`, total = productos + tarifa real; desglose "IVA incluido". El enlace privado abre el pedido; sin el `?t=` → 404. |
| A4 | Portal → Pedidos → ese pedido | IVA, IEPS y base gravable por línea y entrega; IVA de la entrega = round(tarifa × 0.16 / 1.16). |
| A5 | Portal → Pagos → verificar la transferencia (monto exacto, referencia de prueba) | Pedido pasa a `payment_confirmed`; el cliente lo ve en su enlace. |
| A6 | Doble verificación o monto distinto | Rechazado o en revisión; no aparece pagado dos veces. |
| A7 | Avanzar a preparación → en camino → entregado | Cada transición queda en la historia del pedido y en Auditoría con el usuario. |
| A8 | Sustitución en un segundo pedido pagado: proponer, aceptar desde el enlace del cliente | Línea sustituta con importe proporcional; reembolso solicitado por la diferencia. |
| A9 | Reembolso parcial por transferencia y cierre | Reembolso `succeeded`; total reembolsado visible en el pedido y para el cliente. |
| A10 | Pedido sin pagar: esperar el plazo (2 h) + la siguiente ejecución de la tarea | Pedido `cancelled` automáticamente; Vercel → Cron Jobs muestra la ejecución con 200. |
| A11 | Portal sin MFA: iniciar sesión con contraseña y no completar TOTP | No entra al portal; la API con esa sesión no devuelve datos (AAL2). |
| A12 | Doble clic / doble envío en "Confirmar pedido" | Un solo pedido. |
| A13 | `npm run check:production` (con `.env.local` de producción) | Sin bloqueos salvo `NEXT_PUBLIC_SITE_URL`/`CRON_SECRET` locales; los de Vercel ya se comprobaron en el paso 10. |
| A14 | Auditoría | Todas las acciones anteriores aparecen con fecha y usuario. |
| A15 | Limpieza | Pedidos de prueba de A3–A12 cancelados o cerrados desde el portal; `VP-000004` cerrado según decisión del propietario. |

**Éxito:** A1–A15 superadas. Cualquier falla → no abrir ventas; registrar qué falló.

---

## 12. Apertura de ventas 🟠

Decisión del propietario, con:
- las pruebas de aceptación superadas;
- el plan de Vercel decidido;
- el catálogo y la clasificación fiscal validados.

Solo transferencia bancaria hasta completar el paso 13.

---

## 13. Mercado Pago 🔵

Procedimiento completo en `docs/MERCADO_PAGO.md`: primero sandbox, después producción. No bloquea la apertura.

---

## Recuperación

| Caso | Síntoma | Acción | Pérdida de datos |
|---|---|---|---|
| **A. El código nuevo falla** | Errores en la tienda o el portal tras el paso 10 | Vercel → Deployments → despliegue anterior → **Promote to Production** (o *Instant Rollback*). La base con 2000 es compatible con el sitio anterior (no usa la base). Después, corregir en una rama y repetir 9–10. | Ninguna |
| **B. La migración se aplicó pero la base no se comporta bien** | Verificación del paso 5 con `false`, o ventas imposibles | Con autorización: Supabase → SQL Editor → ejecutar **completo** `docs/sql/reversion-20261209002000.sql`. Restaura las funciones y la vista de 1900, quita los disparadores nuevos y **no borra** columnas, tablas, perfiles, tasas ni pedidos (probado en el ensayo). Después, el código de producción debe ser el anterior (caso A). | Ninguna |
| **C. Falla durante `db push`** | Error en el paso 4 | No queda nada aplicado (una transacción). Confirmar con `migration list --remote`. | Ninguna |
| **D. Daño de datos** (borrado accidental, datos corruptos) | Datos faltantes o incorrectos | Detener ventas (deshabilitar métodos de pago en el portal). Si el plan tiene respaldos, restaurar desde Supabase → Database → Backups. Si no, restaurar los archivos del paso 2.2 siguiendo la guía oficial de Supabase "Backup and restore using the CLI" (roles → esquema → datos), idealmente en un proyecto nuevo para comparar antes de sustituir. **Esta restauración no se ha ensayado**: requiere apoyo técnico y autorización. | La posterior al respaldo |

Después de la reversión B **no** se vuelve a ejecutar `db push` de 2000, porque fallaría: las columnas ya
existen. Reaplicarla requiere una migración nueva revisada.

---

## Decisiones que necesitan autorización del propietario

1. Ejecutar el respaldo de producción (paso 2) y guardar el volcado (contiene datos personales).
2. Aplicar la migración 2000 en producción (paso 4).
3. Plan de Vercel: **Pro** (recomendado) o Hobby con tareas diarias (requiere un commit de una línea en `vercel.json`).
4. Confirmar en Vercel si una tienda en Hobby cumple sus términos (solo si se elige Hobby).
5. Clasificación fiscal final de cada perfil y producto (con el contador) y validación en el portal.
6. Tarifa de entrega real y sus claves SAT.
7. Catálogo real (CSV y fotos) y desactivación de los perfiles DEMO.
8. Configurar las variables de producción en Vercel (incluye manejar `SUPABASE_SECRET_KEY` y `CRON_SECRET`).
9. Push de `fase-final-fiscal` y fusión a `main` (despliegue a producción).
10. Crear y cancelar pedidos de prueba en producción durante la aceptación; qué hacer con `VP-000001`–`VP-000004`.
11. Abrir ventas.
12. En su momento: credenciales de Mercado Pago, pruebas en sandbox y paso a producción.
13. En caso de incidente: ejecutar la reversión B o una restauración D.
