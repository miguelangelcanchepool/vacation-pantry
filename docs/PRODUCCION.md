# Paso a producción · Vacation Pantry

Proyecto Vercel actual: `https://vacation-pantry.vercel.app` (sin cambio de dominio).
Supabase: proyecto `mxszfrqowcvfjxiqrrrv`, migraciones 0100–1900 aplicadas.
Pendiente: migración `20261209002000_fiscal_module.sql` y el despliegue del código.

## 1. Variables en Vercel (Production)

| Variable | Valor | Tipo |
|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | `https://vacation-pantry.vercel.app` (sin barra final) | pública |
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto Supabase | pública |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | llave `sb_publishable_…` | pública |
| `SUPABASE_SECRET_KEY` | llave `sb_secret_…` | **secreta**, solo servidor |
| `ADMIN_DATA_SOURCE` | `supabase` | servidor |
| `STORE_DATA_SOURCE` | `supabase` | servidor |
| `CRON_SECRET` | 64 caracteres aleatorios (ver abajo) | **secreta** |
| `MERCADOPAGO_*` | **no configurar** hasta tener credenciales y pruebas completas | — |

`APP_ENV` no hace falta en Vercel (`VERCEL_ENV=production` activa las reglas de producción).

Generar `CRON_SECRET` en la terminal propia y pegarlo directo en Vercel
(no guardarlo en archivos del repositorio ni en el chat):

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Vercel Cron envía `Authorization: Bearer <CRON_SECRET>` automáticamente.

## 2. Tareas automáticas (`vercel.json`)

| Ruta | Programa | Hace |
|---|---|---|
| `/api/cron/expire` | `*/15 * * * *` | Cancela pedidos sin pago vencidos y sustituciones sin respuesta |
| `/api/cron/reconcile` | `0 * * * *` | Concilia pagos y reembolsos de Mercado Pago (sin credenciales responde `gateway_not_configured`) |

**Plan de Vercel:** el plan Hobby solo admite tareas diarias; con `*/15` u horario el
despliegue se rechaza. Opciones (decisión del responsable):
1. Plan Pro (recomendado: conserva los 15 minutos de vencimiento).
2. Hobby: cambiar ambos a diario y aceptar que un pedido sin pago puede ocupar horario y cupón hasta un día; o programar las llamadas con `pg_cron`/un servicio externo (requiere otra migración o configuración, no incluida).

Pruebas locales: sin `Authorization` o con secreto incorrecto → 401; con secreto → 200;
sin `CRON_SECRET` → 503. El webhook de Mercado Pago responde 503 mientras no haya credenciales.

## 3. Pasos seguros de despliegue (en orden)

> Cada paso lo ejecuta y autoriza el responsable. Nada de esto se hizo en esta fase.

1. **Respaldo**: en Supabase → Database → Backups, confirmar un respaldo reciente (o crear uno).
2. **Revisión**: leer `supabase/migrations/20261209002000_fiscal_module.sql` y `docs/FISCAL.md`.
3. **Aplicar la migración 2000** (antes que el código: el código nuevo lee sus tablas y vistas).
   Desde la carpeta del proyecto ligado:
   ```powershell
   npx supabase migration list --linked
   ```
   Debe mostrar 0100–1900 aplicadas y solo 2000 pendiente. Luego:
   ```powershell
   npx supabase db push --linked --dry-run
   ```
   Si el ensayo muestra únicamente `20261209002000_fiscal_module.sql`:
   ```powershell
   npx supabase db push --linked
   ```
   La migración corre en una transacción; si falla no deja cambios.
   Efecto inmediato: la base rechaza ventas con perfiles DEMO (la tienda ya no podía venderlos).
4. **Clasificación fiscal** (con el contador): en el portal o con
   `docs/sql/fiscal-asignacion-propuesta.sql`: agua → `IVA16`, entrega → `ENTREGA_IVA16`,
   validar perfiles y productos, capturar claves SAT.
5. **Variables en Vercel** (sección 1) y decisión del plan (sección 2).
6. **Verificación local contra producción** (solo lectura):
   ```powershell
   npm run check:production
   ```
   Debe terminar "Sin bloqueos". Los avisos (validaciones pendientes, fotos, villas) no bloquean.
7. **Commit y push** del código a la rama que despliega Vercel; revisar el despliegue de vista previa y luego el de producción.
8. **Prueba de humo en producción** con un pedido de prueba por transferencia (correo `@example.com`),
   confirmarlo y cancelarlo desde el portal; revisar Vercel → Cron Jobs tras 15 minutos.

## 4. Datos de prueba existentes en producción

Pedidos `VP-000001` a `VP-000004` son de pruebas anteriores (`VP-000004` sigue en
"preparación" con reembolso parcial). No se modificaron. Limpiarlos o cerrarlos requiere autorización.
