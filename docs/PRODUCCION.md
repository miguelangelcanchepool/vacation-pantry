# Paso a producción · Vacation Pantry

Proyecto Vercel actual: `https://vacation-pantry.vercel.app` (sin cambio de dominio).
Supabase: proyecto `mxszfrqowcvfjxiqrrrv`, migraciones 0100–1900 aplicadas.
Pendiente: migración `20261209002000_fiscal_module.sql` y el despliegue del código (ver `docs/PUBLICACION.md`).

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

## 3. Pasos seguros de despliegue

El procedimiento ejecutable, con los comandos exactos, los criterios de éxito y la recuperación,
está en **`docs/PUBLICACION.md`**. Es el único procedimiento vigente.

Nota: con la CLI de Supabase 3.x el destino por omisión es la base **local**. Todos los
comandos contra producción llevan `--remote`; `--linked` está obsoleto.

## 4. Datos de prueba existentes en producción

Pedidos `VP-000001` a `VP-000004` son de pruebas anteriores (`VP-000004` sigue en
"preparación" con reembolso parcial). No se modificaron. Limpiarlos o cerrarlos requiere autorización.

## 5. Catálogo: por qué la tienda publicada muestra más productos que el portal

- La tienda publicada es el despliegue anterior (`origin/main`): sirve el catálogo **estático**
  de `src/lib/catalog/demo-data.ts` (50 productos ficticios, insignia "Demo", aviso
  "Precios ficticios · No se procesan pagos").
- Supabase (fuente de verdad) tiene **1 producto real**: `AGU-CIEL-1500` (agua natural 1.5 L).
- El código actual lee solo Supabase fuera de desarrollo (`getStoreDataSource()`); el catálogo
  estático solo se usa en desarrollo con `STORE_DATA_SOURCE=demo`.
- Los 50 productos estáticos **no se migran**: sus precios, marcas y fotos son ilustrativos.
  Cargar el catálogo real: Portal → Catálogo → Productos → Importar CSV (plantilla incluida;
  primero "Revisar" sin aplicar, después "Aplicar"). Cada producto necesita categoría,
  precio real y perfil fiscal validado (`docs/FISCAL.md`).

## 6. Alta de administradores

El portal no invita administradores en modo real (el botón solo existe en la demostración).
Alta: crear el usuario en Supabase → Authentication → Users ("Auto Confirm User", la contraseña
la define su titular) y registrar perfil y rol con el procedimiento de `docs/sql/owner-inicial.sql`
adaptado al rol `admin`. Cada cuenta debe registrar MFA (TOTP) en su primer acceso; el portal
exige AAL2 en la base (migración 1900).

## 7. Recuperación

- **Código**: en Vercel → Deployments, "Promote to Production" del despliegue anterior (inmediato).
- **Migración 2000**: es aditiva (columnas, tablas, vistas y funciones nuevas o reemplazadas).
  Si el código nuevo falla, volver al despliegue anterior basta: el código anterior no usa las
  piezas nuevas. Si la base misma no se comporta bien, existe una reversión funcional probada
  sin pérdida de datos (`docs/sql/reversion-20261209002000.sql`). Ante un daño de datos, restaurar
  el respaldo. Casos y pasos: `docs/PUBLICACION.md` → Recuperación.
- **Mercado Pago**: deshabilitar el método en el portal (Métodos de pago) deja solo transferencia
  sin desplegar nada.

## 8. Arquitectura (resumen)

| Capa | Dónde | Notas |
|---|---|---|
| Tienda (lectura) | `src/lib/catalog/repository.ts` | Vistas públicas con llave publicable y RLS; caché `catalog` y `store-settings` que el portal vence al guardar. |
| Tienda (escritura) | `src/lib/checkout/actions.ts`, `src/lib/cart/actions.ts` | Server Actions; la base calcula precios, impuestos y totales (`store_create_order`) con llave secreta solo en el servidor. |
| Portal | `src/services/admin/remote/*` | Server Actions con sesión del usuario (`remoteContext`: cuenta activa, permiso, MFA) y RLS; nunca llave secreta. |
| Pagos | `src/lib/payments/*`, `/api/webhooks/mercadopago` | Firma HMAC, consulta del pago en la API, registro idempotente. |
| Tareas | `/api/cron/expire`, `/api/cron/reconcile` | `CRON_SECRET`; idempotentes (se pueden repetir). |
| Base | `supabase/migrations/*` | RLS en todas las tablas, funciones `SECURITY DEFINER` con `search_path` vacío, permisos de ejecución revocados a `anon` salvo lectura del catálogo. |

## 9. Pruebas de operación (después de publicar)

1. Tienda: categorías, búsqueda, ficha, carrito en celular y computadora; cambio MXN/USD.
2. Pedido por transferencia con correo `@example.com`; abrir el enlace privado; confirmar el pago
   en Portal → Pagos; avanzar a preparación, en camino y entregado.
3. Sustitución con aceptación del cliente desde su enlace; reembolso parcial por transferencia.
4. Esperar 15 min (o el horario elegido) y revisar Vercel → Cron Jobs: respuestas 200.
5. Portal → Auditoría: cada acción anterior aparece con su autor.

## 10. Pendientes externos (no dependen del código)

| Pendiente | Responsable |
|---|---|
| Catálogo real (productos, precios, fotos) | Dueña de la tienda |
| Clasificación fiscal validada y claves SAT | Contador |
| Tarifa de envío real y su perfil fiscal | Dueña + contador |
| Datos bancarios para transferencia | Dueña |
| Plan de Vercel (cron cada 15 min) | Responsable de la cuenta |
| Credenciales de Mercado Pago | Titular de la cuenta (`docs/MERCADO_PAGO.md`) |
| Cierre de pedidos de prueba `VP-000001`–`VP-000004` | Responsable (autorización) |
