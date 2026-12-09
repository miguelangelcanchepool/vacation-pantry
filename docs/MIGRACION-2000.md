# Migración fiscal 2000 en producción · procedimiento para autorizar

Migración: `supabase/migrations/20261209002000_fiscal_module.sql`.
Proyecto de Supabase: `mxszfrqowcvfjxiqrrrv`. Es el único proyecto: lo usan Production y los Preview.

Este documento actualiza `docs/PUBLICACION.md` (pasos 2 a 5 y Recuperación) al estado real
del 9 de diciembre de 2026. **Nada de esto se ha ejecutado.** Cada paso marcado 🟠 necesita
autorización expresa del propietario.

---

## 1. Estado actual comprobado (9 dic 2026, solo lectura)

| Comprobación | Resultado |
|---|---|
| Esquema de producción frente a las migraciones 0100–1900 (OpenAPI de PostgREST, comparado con una base local 0100–2000) | **Sin deriva.** Las únicas diferencias son los 3 objetos y las 32 columnas que crea 2000. Ningún objeto de 2000 existe ya (`tax_profile_rates` → 404). |
| Perfiles fiscales | 5, todos `DEMO_*`, activos y coherentes (tratamiento y tasa concuerdan) → cada uno recibe su versión de tasa. No existen `IVA16`, `IVA0`, `IVA_EXENTO` ni `ENTREGA_IVA16`. |
| Catálogo | 1 producto (`AGU-CIEL-1500`, perfil `DEMO_BEBIDAS_16`), 2 categorías, 1 foto. |
| Pedidos | 4 de prueba (`VP-000001` a `VP-000004`), 4 líneas. `VP-000004` sigue «preparing» con reembolso parcial. |
| Entrega | Tarifa 99.00 MXN con perfil `DEMO_ENTREGA_16`. |
| Sitio en Production | Despliegue del commit `c9c8c05` (promovido desde Preview; `origin/main` sigue en `1abd9f9`). **Usa la base**: la tienda lee el catálogo y el portal escribe en ella. |
| Tareas programadas | `vercel.json` no tiene tareas (`crons`): compatible con Hobby. |
| Herramientas | Supabase CLI 3.5.0, proyecto ligado a `mxszfrqowcvfjxiqrrrv`; Docker en marcha. |

**Diferencia con `PUBLICACION.md`:** ese documento suponía que el sitio publicado no usaba la base.
Hoy sí la usa, así que la migración **tiene efectos visibles inmediatos** (sección 3).

---

## 2. Qué modifica la migración

Una sola transacción (`begin … commit`): o se aplica todo, o no se aplica nada.

### Tablas nuevas
- `public.tax_profile_rates`: versiones de tasas con fecha «vigente desde».
  - Con RLS. Puede leerla quien tiene `catalog.read`; puede escribirla quien tiene `tax.write`. anon no tiene acceso.
  - Tiene disparador de auditoría y un disparador que impide cambiar versiones pasadas o vigentes.

### Tipos nuevos
- `public.ieps_quota_measure` (`unit`, `liter`).

### Columnas nuevas
Todas son anulables o tienen un valor constante. No reescriben filas existentes.

| Tabla | Columnas |
|---|---|
| `tax_profiles` | `sat_tax_object`, `is_default_for_new_products` (false), `validated_at`, `validated_by`, `validation_notes` |
| `products` | `ieps_measure_per_unit`, `sat_product_code`, `sat_unit_code`, `tax_review_status` ('pending'), `tax_review_notes`, `tax_reviewed_at`, `tax_reviewed_by` |
| `store_settings` | `delivery_sat_product_code`, `delivery_sat_unit_code` |
| `order_items` | `tax_rate_valid_from`, `ieps_quota_cents`, `ieps_quota_measure`, `ieps_measure_per_unit`, `line_tax_base_cents`, `sat_product_code`, `sat_unit_code`, `sat_tax_object` |
| `orders` | `tax_base_cents` y nueve columnas `delivery_*` de impuestos y claves SAT de la entrega |

### Índices nuevos
- `tax_profiles_single_default_uq`: un solo perfil predeterminado.
- `tax_profile_rates_lookup_idx`.

### Vistas
- **Nuevas:** `tax_profile_current_rates` (tasa vigente hoy) y `order_tax_lines` (conceptos fiscales por pedido).
  - Las dos usan `security_invoker`. Solo `authenticated` y `service_role` pueden leerlas; anon no.
- **Reemplazada:** `public_catalog_products`, la vista pública de la tienda. Ahora solo muestra productos que se pueden vender: con perfil activo, que no sea DEMO y con tasa vigente.

### Funciones nuevas
Todas en el esquema `private`, con `search_path` fijo y sin acceso de anon salvo `product_tax_ready`.
- `store_today`
- `guard_tax_profile_rates`
- `products_tax_defaults`
- `split_line_taxes`
- `line_ieps_quota`
- `product_tax_ready`
- `substitute_line_total`

anon recibe `execute` solo sobre `product_tax_ready`, que devuelve un booleano y la necesita la vista pública.

### Funciones reemplazadas
Cada una reemplaza su última versión; ninguna se modificó después de la versión que se sustituye.
- `private.create_order`, de 1500 (con la versión 1900 de la envoltura pública intacta).
- `private.propose_substitution`, de 1600.
- `private.apply_substitution_outcome`, de 1600.
- `private.get_order_for_customer`, de 1600.

### Disparadores nuevos
- `products_tax_defaults` (`products`). En altas sin perfil asigna el predeterminado. Cambiar el perfil reabre la revisión fiscal. Validar o editar datos fiscales exige `tax.write`.
- `tax_profile_rates_guard` y `audit_tax_profile_rates` (`tax_profile_rates`).

### Datos que escribe
- 5 `insert` en `tax_profile_rates`, uno por cada perfil DEMO, con sus tasas actuales.
- 4 `insert` en `tax_profiles`: `IVA16`, `IVA0`, `IVA_EXENTO` y `ENTREGA_IVA16`. Usa `on conflict do nothing`.
- 4 `insert` en `tax_profile_rates`, uno por cada perfil base, vigentes desde hoy.
- 1 `update` en `tax_profiles`: marca `IVA16` como predeterminado, solo si no hay ningún otro.

### Políticas RLS nuevas
- `tax_profile_rates_admin_read`, `_insert`, `_update` y `_delete`.
- **No cambia ninguna política existente.**

---

## 3. Operaciones destructivas y efectos sobre datos existentes

**No hay operaciones destructivas.**
- No hay `drop` de tablas, columnas, vistas, políticas ni datos.
- No hay `delete`.
- El único `update` toca una bandera de un perfil que la propia migración acaba de crear.
- Ningún producto, pedido, pago, cliente ni categoría cambia de valor.

Sí hay **cambios de comportamiento** que se notan en cuanto se aplica:

| Efecto | Detalle | Qué hacer |
|---|---|---|
| **La tienda pasa de 1 producto a 0** | El agua (`AGU-CIEL-1500`) tiene perfil `DEMO_BEBIDAS_16` y la vista pública nueva oculta los productos con perfil DEMO. | Esperado. Para volver a mostrarlo: en el portal, cambiar su perfil a `IVA16` (o al que indique el contador). Los productos nuevos ya nacen con `IVA16` y se ven de inmediato. |
| **El portal «Productos» empieza a funcionar** | Hoy falla porque el código ya desplegado lee objetos de 2000. | Es el motivo de la migración. |
| **La base rechaza vender con perfiles DEMO** | Incluye la tarifa de entrega (`DEMO_ENTREGA_16`). Con 2000, ningún pedido se puede crear hasta asignar `ENTREGA_IVA16` (o el que indique el contador) en Configuración de la tienda. | Coherente con no abrir ventas todavía. El código ya bloquea los DEMO antes de llegar a la base. |
| **Pedidos anteriores** | Conservan su fotografía. Las columnas nuevas quedan vacías (`null`) en esos pedidos; el portal las muestra como «sin dato». | Ninguna. |
| **Bloqueos** | `alter table` en 5 tablas pequeñas: bloqueo exclusivo de milisegundos, sin reescritura. | Ejecutar cuando nadie esté usando el portal. |

---

## 4. Procedimiento

Todos los comandos se ejecutan en PowerShell, desde la carpeta del proyecto:

```powershell
Set-Location C:\Users\Nomi\vacation-pantry
```

En cada salida de la CLI, comprobar la línea del destino. Debe indicar el proyecto remoto, nunca `local stack`.

### Paso A · Respaldo 🟠

**A.1.** Supabase → Project → **Database → Backups**. Anotar si hay respaldos automáticos y la fecha del más reciente. En el plan Free no hay respaldos automáticos; entonces el respaldo A.2 es el único y es obligatorio.

**A.2.** Respaldo lógico. Inicia sesión en el navegador, sin escribir contraseñas en la terminal:

```powershell
npx supabase login
```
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
```powershell
Get-ChildItem $respaldo | Select-Object Name, Length
```
```powershell
(Select-String -Path "$respaldo\esquema.sql" -Pattern 'tax_profiles' -SimpleMatch | Measure-Object).Count; (Select-String -Path "$respaldo\datos.sql" -Pattern 'AGU-CIEL-1500' -SimpleMatch | Measure-Object).Count
```

**Éxito:**
- Los tres archivos existen y pesan más de 0 bytes.
- Los dos conteos son mayores que 0.
- El destino que indica la CLI es el remoto.

El volcado contiene datos personales y las cuentas de `auth`:
- Se guarda fuera del repositorio.
- No se sube a ningún servicio.
- No se comparte.

**A.3.** Fotografía de referencia en solo lectura. Supabase → SQL Editor:

```sql
select (select count(*) from public.tax_profiles) as perfiles,
       (select count(*) from public.products) as productos,
       (select count(*) from public.categories) as categorias,
       (select count(*) from public.product_images) as fotos,
       (select count(*) from public.orders) as pedidos,
       (select count(*) from public.order_items) as lineas,
       (select count(*) from public.payments) as pagos,
       (select count(*) from public.customers) as clientes,
       (select sum(total_cents) from public.orders) as suma_totales_pedidos,
       (select sum(price_cents) from public.products) as suma_precios;
```

Anotar la fila completa. Debe repetirse **idéntica** después de migrar, salvo `perfiles` (+4).

### Paso B · Comprobación previa (solo lectura) 🟢

```powershell
npx supabase migration list --remote
```
**Éxito:**
- Las versiones `20261208000100` a `20261208001900` aparecen aplicadas en remoto.
- **Solo** `20261209002000` aparece sin valor remoto.

```powershell
npx supabase db push --remote --dry-run
```
**Éxito:** la lista de migraciones que se aplicarían contiene **únicamente** `20261209002000_fiscal_module.sql`.

SQL Editor (solo lectura):

```sql
select (select count(*) from public.tax_profiles where code in ('IVA16','IVA0','IVA_EXENTO','ENTREGA_IVA16')) as perfiles_base_ya_existentes,
       to_regclass('public.tax_profile_rates') is null as tabla_tasas_no_existe,
       (select count(*) from pg_type where typname = 'ieps_quota_measure') as tipo_ieps_ya_existe,
       (select count(*) from public.tax_profiles
         where not ((iva_treatment = 'taxed' and iva_rate > 0) or (iva_treatment <> 'taxed' and iva_rate = 0))) as perfiles_incoherentes;
```
**Éxito:** `0`, `true`, `0`, `0`.

Cualquier otra respuesta en este paso → **detenerse**, no migrar.

### Paso C · Aplicar 🟠

Solo con los pasos A y B en verde, y con autorización expresa.

```powershell
npx supabase db push --remote
```
Responder **y** solo si la confirmación lista únicamente `20261209002000_fiscal_module.sql`.

**Éxito:**
- La salida muestra `Applying migration 20261209002000_fiscal_module.sql...` y termina en `Finished supabase db push.`
- No aparece ningún `ERROR`.

En el ensayo local tardó unos 3 segundos.

**Si falla:** no queda nada aplicado, porque es una sola transacción.
- Copiar el error. **No reintentar.**
- Confirmar con `npx supabase migration list --remote` que `20261209002000` sigue sin valor remoto.

### Paso D · Verificación posterior (solo lectura) 🟢

**D.1.** SQL Editor → pegar **completo** `docs/sql/verificacion-20261209002000.sql`.
- Las 15 filas deben mostrar `ok = true`.
- Conteos finales esperados:

| perfiles | versiones_de_tasa | productos | pedidos | lineas | productos_visibles |
|---|---|---|---|---|---|
| 9 | 9 | 1 | 4 | 4 | 0 |

**D.2.** Repetir la consulta de A.3:
- Todo idéntico, salvo `perfiles` = 9.
- `suma_totales_pedidos` y `suma_precios` no cambian.

**D.3.** Ejecutar:
```powershell
npx supabase migration list --remote
```
**Éxito:** `20261209002000` aparece con valor remoto.

**D.4.** Comprobación funcional en Production. Solo navegar, sin crear nada.

| Página | Esperado |
|---|---|
| `https://vacation-pantry.vercel.app/es/tienda` | Responde y muestra «0 productos en la tienda». Es el efecto esperado de la sección 3. |
| Portal → Catálogo → **Productos** | Carga la lista: el agua con su perfil DEMO y la revisión «Pendiente». **Hoy esta pantalla falla.** |
| Portal → **Perfiles fiscales** | 9 perfiles, cada uno con su tasa vigente. |
| Portal → Configuración de la tienda | Carga sin error. |

Si alguna fila de D.1 sale `false`, o el portal no carga: ir a la sección 5, caso B.

### Paso E · Después de migrar (decisión del propietario) 🟠

- **Agua de prueba.** Asignarle `IVA16` en el portal (vuelve a verse en la tienda), o dejarla oculta, o marcarla «Descontinuado».
- **Tarifa de entrega.** Cuando el contador lo confirme, asignar `ENTREGA_IVA16` en Configuración de la tienda. Sin eso no se pueden crear pedidos, lo cual es correcto mientras las ventas sigan cerradas.

---

## 5. Reversión y sus limitaciones

| Caso | Cuándo | Acción | Pérdida de datos |
|---|---|---|---|
| A. Falla durante `db push` | Error en el paso C | Nada que revertir: la transacción no se confirmó. | Ninguna |
| B. Se aplicó, pero la verificación falla o la tienda/portal no operan | Paso D con `false` | Con autorización: SQL Editor → ejecutar **completo** `docs/sql/reversion-20261209002000.sql` (una transacción). | Ninguna |
| C. Daño de datos (no lo causa esta migración, pero se cubre) | Datos faltantes o incorrectos | Restaurar desde Supabase Backups o desde el volcado del paso A.2. | Lo posterior al respaldo |

### Qué hace la reversión B
- Restaura literalmente las versiones 0700/1500/1600 de:
  - `public_catalog_products`;
  - `create_order`;
  - las dos funciones de sustitución;
  - `get_order_for_customer`.
- Quita los disparadores `products_tax_defaults` y `tax_profile_rates_guard`.
- Retira a anon el permiso sobre `product_tax_ready`.
- Se probó en una base local 0100–2000 con datos de la forma de producción.

### Limitaciones
1. **No borra** las tablas, columnas, vistas, perfiles base ni versiones de tasa que creó 2000. Es a propósito, para no perder información.
   - Por eso el código desplegado (`c9c8c05`) **sigue funcionando** después de revertir: los objetos que lee siguen existiendo.
   - La tienda vuelve a mostrar el agua con su perfil DEMO.
2. **No quita el registro** de la versión `20261209002000` en `supabase_migrations.schema_migrations`.
   - `db push` no la volverá a aplicar, y no se debe forzar: fallaría, porque las columnas ya existen.
   - Volver a activar el módulo fiscal exige una **migración nueva** revisada.
3. **Pedidos creados entre la migración y la reversión** conservan su fotografía fiscal nueva. La versión restaurada de `create_order` vuelve a calcular con las tasas de `tax_profiles`, no con las vigencias.
4. **El disparador `audit_tax_profile_rates` se conserva.** No afecta a nada mientras no se escriba en esa tabla.
5. **La restauración completa desde el volcado (caso C) no se ha ensayado.** Requiere apoyo técnico y conviene hacerla primero en un proyecto nuevo para comparar.

---

## 6. Compatibilidad con Production

| Pregunta | Respuesta |
|---|---|
| ¿Producción está en el estado que la migración espera? | Sí: 0100–1900 aplicadas y sin deriva; ningún objeto de 2000 existe ni hay perfiles base. |
| ¿Algún dato existente impide aplicarla? | No: los 5 perfiles son coherentes, así que todos reciben su versión de tasa y ninguna restricción nueva falla con los datos actuales. |
| ¿El código desplegado (`c9c8c05`) es compatible después de migrar? | Sí, y lo necesita: se escribió para 0100–2000. Hoy funciona a medias porque falta 2000. |
| ¿El código desplegado es compatible si se revierte? | Sí: la reversión no borra los objetos que el código lee. |
| ¿Afecta a Vercel? | No. No hay que volver a desplegar ni cambiar variables. |
| ¿Afecta a los Preview? | Sí, igual que a Production, porque comparten la base. |

---

## 7. Autorizaciones que se piden

1. Ejecutar el respaldo del paso A (el volcado contiene datos personales).
2. Aplicar la migración (paso C).
3. Solo en caso de fallo: ejecutar la reversión B.
4. Después: qué hacer con el producto de agua y cuándo asignar `ENTREGA_IVA16` (paso E).
