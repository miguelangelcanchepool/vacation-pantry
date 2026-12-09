# Mercado Pago (Checkout Pro) · qué falta para activarlo

La integración está programada y desactivada. Mientras falten las credenciales,
la tienda solo ofrece transferencia bancaria, el webhook responde 503 y la
conciliación horaria se omite (`gateway_not_configured`). No se ha hecho
ninguna llamada a la API de Mercado Pago ni ningún cobro.

## Lo que ya está listo

| Pieza | Archivo | Qué hace |
|---|---|---|
| Cliente de la API (sin SDK) | `src/lib/payments/mercadopago.ts` | Crea la preferencia, consulta pagos, busca pagos por pedido, reembolsa y consulta reembolsos. |
| Pago desde la tienda | `src/lib/checkout/actions.ts` | Crea el pedido, la preferencia (monto en MXN, vence con el plazo de pago, sin OXXO ni cajero, 1 sola exhibición) y redirige a Mercado Pago. |
| Webhook | `src/app/api/webhooks/mercadopago/route.ts` | Valida la firma `x-signature` (HMAC-SHA256, tiempo constante), registra el evento una sola vez, consulta el pago en la API (nunca confía en el cuerpo) y actualiza pago y pedido. Falla temporal → 500 para que Mercado Pago reintente. |
| Registro del pago | `store_record_gateway_payment` (SQL 1500 + 1900) | Verifica pedido, monto y moneda; cobro duplicado, monto distinto o pago después de cancelar → `in_process` + alerta, sin aprobar. Un pago aprobado no retrocede por notificaciones atrasadas (1900). |
| Conciliación (cada hora) | `src/app/api/cron/reconcile/route.ts` | Reprocesa notificaciones fallidas, consulta pagos pendientes de más de 30 min (también los que nunca notificaron, por `external_reference`) y cierra reembolsos en proceso. |
| Reembolsos | Portal → Pagos | Se solicitan y se ejecutan contra la API con llave de idempotencia; transferencias con referencia bancaria. |
| Portal | Configuración de la tienda → Métodos de pago | Habilitar Mercado Pago solo se permite si el servidor tiene credenciales; el entorno (sandbox/production) de la base debe coincidir con el del servidor. |

## Lo que falta (en orden)

1. **Cuenta y aplicación**: en <https://www.mercadopago.com.mx/developers/panel> crear una aplicación de tipo *Checkout Pro* con la cuenta de la empresa.
2. **Credenciales de prueba** (Credenciales de prueba → Access Token) y **usuarios de prueba** (vendedor y comprador) para el sandbox.
3. **Webhook**: en la aplicación → Webhooks, URL `https://<dominio>/api/webhooks/mercadopago`, evento **Pagos**. Copiar la **clave secreta** que muestra Mercado Pago.
   - En desarrollo local Mercado Pago no llega a `localhost`: probar en una vista previa de Vercel o con un túnel HTTPS.
4. **Variables** (Vercel → Settings → Environment Variables, y `.env.local` para pruebas):
   - `MERCADOPAGO_ACCESS_TOKEN`
   - `MERCADOPAGO_WEBHOOK_SECRET`
   - `MERCADOPAGO_ENVIRONMENT=sandbox` (después `production`)
   - `NEXT_PUBLIC_SITE_URL=https://<dominio>` (se usa en `back_urls` y `notification_url`)
   - `CRON_SECRET` (conciliación horaria)
5. **Portal**: Configuración de la tienda → Métodos de pago → Mercado Pago → entorno *Pruebas* → Habilitar.
6. **Pruebas en sandbox** (con tarjetas de prueba de Mercado Pago, sin dinero real):
   - Pago aprobado → pedido `payment_confirmed`.
   - Pago rechazado → pedido sigue `pending_payment`; el cliente puede reintentar desde su enlace.
   - Pago pendiente → `in_process`; al vencer el plazo el pedido **no** se cancela mientras haya un pago en proceso.
   - Reenviar el mismo webhook → no duplica nada.
   - Webhook con firma alterada → 401, sin cambios.
   - Reembolso parcial y total desde el portal.
   - Conciliación: pagar, bloquear el webhook y ejecutar `/api/cron/reconcile` → el pago se registra.
7. **Producción**: credenciales productivas, `MERCADOPAGO_ENVIRONMENT=production`, cambiar el entorno en el portal y hacer una compra real mínima con reembolso inmediato (requiere tu autorización explícita).

## Decisiones pendientes que afectan a Mercado Pago

- **V2 8.6 · cobro duplicado**: hoy queda en revisión con alerta; el reembolso automático "requiere confirmar". Se reembolsa manualmente desde el portal.
- **Pagado después de cancelar**: queda alerta `paid_after_cancellation`; el reembolso es manual.
- **Mediación o contracargo (D-05)**: se conserva el estado y se registra alerta.
- **CSP**: al activar Mercado Pago conviene definir la política de seguridad de contenido (dominios de Mercado Pago).
