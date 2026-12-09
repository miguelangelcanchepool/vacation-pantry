# Plan para abrir pedidos reales · Vacation Pantry

> Preparado el 9 dic 2026 a partir de una auditoría **de solo lectura** en Production
> (base `mxszfrqowcvfjxiqrrrv`, despliegue `5c9ddc5`). No se cambió nada en Production.
> Ninguna clasificación fiscal de este documento es definitiva: todas requieren validación del contador.

## Resumen

| Etapa | Qué resuelve | ¿Bloquea abrir? | ¿Toca Production? | ¿Requiere código? |
|---|---|---|---|---|
| 1. Configuración fiscal (para el contador) | Saber qué perfil lleva cada concepto | Sí | No (solo documento) | No |
| 2. Aplicar la clasificación validada | Que la tienda acepte pedidos | Sí | Sí (portal) | No |
| 3. Avisos de pedidos nuevos | Enterarse a tiempo de cada pedido | Sí (recomendado) | Sí (variables y migración) | Sí |
| 4. Tareas programadas | Vencer pedidos sin pago y conciliar | Sí (recomendado) | Sí (plan de Vercel) | No (opción A) |
| 5. Mercado Pago | Pago con tarjeta | No (transferencia ya funciona) | Sí | No (ya programado) |
| 6. Apertura controlada | Confirmar el flujo completo | — | Sí (1 pedido real) | No |

**Orden importante.** En cuanto se termine la etapa 2, la tienda acepta pedidos reales por transferencia: no hay
un interruptor de "tienda cerrada". Por eso la etapa 2 se aplica **al final**, cuando las etapas 3 y 4
estén listas, o se decide de forma explícita abrir sin ellas (ver etapa 6).

---

## Etapa 1 · Configuración fiscal que necesita corregirse

### Estado actual en Production (lectura del 9 dic 2026)

| Concepto | Precio | Perfil actual | ¿Se puede vender? | Efecto hoy |
|---|---|---|---|---|
| Tarifa de entrega | $99.00 | `DEMO_ENTREGA_16` (IVA 16 %) | **No** (perfil DEMO) | **Todo pedido se rechaza** con "La tienda todavía no está lista para recibir pedidos" |
| Agua natural purificada 1.5 L (`AGU-CIEL-1500`) | $23.50 | `DEMO_BEBIDAS_16` (IVA 16 %) | **No** (perfil DEMO) | Oculta en la tienda |
| Leche Deslactosada 1 L | $20.00 | `IVA16` (predeterminado, revisión *pendiente*) | Sí | Se vende con IVA 16 % |
| Agua Tónica | $50.00 | `IVA16` (predeterminado, revisión *pendiente*) | Sí | Se vende con IVA 16 % y sin IEPS |
| [PRUEBA] Producto interno (`TEST-QA-001`) | $12.00 | `IVA16` | No (inactivo, descontinuado) | Ninguno |

Perfiles base disponibles (creados por la migración 2000, **activos y sin validar**): `IVA16` (predeterminado),
`IVA0`, `IVA_EXENTO`, `ENTREGA_IVA16`. Ninguno tiene clave SAT de producto. La tienda no tiene clave SAT
de producto ni de unidad para la entrega.

### Lo mínimo para habilitar pedidos

1. **Tarifa de entrega → un perfil que no sea DEMO.** Propuesta: `ENTREGA_IVA16` (IVA 16 %, objeto de impuesto `02`).
   Sin este cambio no entra ningún pedido.

Lo demás no bloquea técnicamente, pero conviene resolverlo antes de vender:

2. **Agua natural → perfil real.** Propuesta: `IVA16` (LIVA art. 2-A, fr. I, inc. c: el agua no gaseosa ni
   compuesta en envases **menores de 10 litros** no aplica tasa 0 %). Sin el cambio el agua sigue oculta.
3. **Leche Deslactosada → revisar.** Tiene `IVA16` solo porque es el predeterminado. La leche suele estar
   en tasa 0 % (LIVA art. 2-A, fr. I, productos destinados a la alimentación). Si el contador lo confirma,
   pasaría a `IVA0`. **Hoy se estaría cobrando IVA 16 % sobre un producto posiblemente de tasa 0 %.**
4. **Agua Tónica → revisar.** Es una bebida saborizada, posiblemente con azúcares añadidos (LIEPS art. 2,
   fr. I, inc. G). Hay que decidir si Vacation Pantry, como revendedor, traslada IEPS. Si lo traslada,
   hay que crear un perfil con la cuota por litro vigente y capturar los litros por unidad. Mientras
   tanto se vende como `IVA16` sin IEPS.

**El precio no cambia en ningún caso:** los precios incluyen impuestos (`prices_include_tax = true`). Lo que
cambia es el desglose (base, IVA, IEPS) que se guarda en cada pedido nuevo. Por ejemplo, la leche a $20.00
con `IVA16` desglosa $17.24 + $2.76 de IVA; con `IVA0` desglosa $20.00 + $0.00. Esto cambia el margen, no
lo que paga el cliente. Los pedidos ya creados conservan su copia fiscal.

### Preguntas para el contador (además de las de [FISCAL.md §5](FISCAL.md))

1. ¿Confirma `ENTREGA_IVA16` (IVA 16 %) para la tarifa de entrega como concepto propio? ¿Qué clave SAT de servicio y de unidad?
2. ¿Confirma `IVA16` para el agua purificada de 1.5 L?
3. ¿La leche deslactosada lleva tasa 0 %?
4. Agua tónica: ¿se traslada IEPS en la reventa? Si sí: tasa o cuota, medida (litro) y vigencia 2027.
5. ¿Pueden marcarse `IVA16`, `IVA0`, `IVA_EXENTO` y `ENTREGA_IVA16` como validados? El portal guarda la
   validación con fecha, usuario y notas.
6. Claves SAT de producto y de unidad para cada producto. No bloquean la venta, pero las va a necesitar
   el CFDI.

**Autorización necesaria:** ninguna; esta etapa es solo el documento. **Dependencia:** respuesta del contador.

---

## Etapa 2 · Aplicar la clasificación validada (sin tocar precios)

### Cómo hacerlo (portal, recomendado)

Se hace desde el portal y no con SQL: cada cambio queda en la auditoría con el usuario que lo hizo, y la
tienda se actualiza en la siguiente visita (`updateTag`).

| Paso | Dónde | Qué se cambia | Qué **no** cambia |
|---|---|---|---|
| 2.1 | Configuración → Perfiles fiscales | Marcar como validados los perfiles que apruebe el contador (con notas) | Tasas |
| 2.2 | Configuración → Tienda → "Perfil fiscal de la tarifa de entrega" | `DEMO_ENTREGA_16` → `ENTREGA_IVA16`. La lista ya oculta los perfiles DEMO. | Tarifa $99.00, anticipación (24 h), plazo de pago (2 h) y demás campos: el formulario los vuelve a guardar con el mismo valor |
| 2.3 | Catálogo → Productos → Agua natural → Perfil fiscal | `DEMO_BEBIDAS_16` → `IVA16` (o lo que diga el contador) | Precio, nombre, categoría, imágenes |
| 2.4 | Igual, para Leche y Agua Tónica | Solo si el contador lo indica | Ídem |
| 2.5 | Configuración → Tienda | Claves SAT de la entrega, si ya se tienen | — |

### Verificación (solo lectura)

- Consulta: `store_settings.delivery_fee_tax_profile_id` apunta a `ENTREGA_IVA16`, la tarifa sigue en 9900 y
  los precios coinciden con la foto previa (`snapshot.mjs`).
- Tienda: el agua aparece y el checkout carga con "Transferencia bancaria" disponible.
- Lo único que no se puede comprobar sin un pedido es el desglose de un pedido real. Eso es la etapa 6.

### Riesgos

- **Desde 2.2 la tienda acepta pedidos reales.** Por eso va al final (ver el resumen).
- El formulario de la tienda guarda todos sus campos. Antes de guardar hay que confirmar en pantalla que
  la tarifa, los horarios y las instrucciones no cambiaron.
- Reclasificar la leche a `IVA0` reduce el IVA a pagar, pero cambia los reportes desde ese día. Hay que
  anotar la fecha del cambio.

**Autorizaciones necesarias:** (a) la validación del contador por escrito; (b) tu autorización para editar en
Production la configuración de la tienda y los productos indicados. Los cambios los hace la persona
propietaria en el portal (con MFA), o yo con tu sesión si lo autorizas expresamente. **Dependencias:** etapa 1;
para abrir, también las etapas 3 y 4.

---

## Etapa 3 · Avisos de pedidos nuevos

### Situación

No existe ningún aviso: no hay correo, WhatsApp, tiempo real en el portal ni recarga automática. Un pedido
solo se ve al abrir o recargar Pedidos. El cliente **tampoco recibe correo**: si pierde su enlace privado,
no puede volver a consultar su pedido.

### Propuesta: correo primero, WhatsApp después

**Diseño durable (no se pierde un aviso si falla el envío):**

1. **Migración nueva:** una tabla privada `notification_outbox` con un disparador. Cuando se crea un pedido y
   cuando un pedido pasa a *Pago confirmado*, se agrega una fila en la misma transacción. Si el pedido
   existe, el aviso existe.
2. **Envío inmediato:** `placeOrder` usa `after()` de Next.js para mandar el aviso justo después de responder
   al cliente, sin hacerlo esperar.
3. **Reintento:** la tarea programada (etapa 4) envía lo que haya quedado pendiente. La documentación de Next.js
   advierte que `after()` es *best-effort* y no reintenta, por eso hace falta la tabla.
4. **Proveedor de correo: [Resend](https://resend.com)** por su API REST con `fetch`, sin dependencias nuevas.
   Se usa una variable secreta `RESEND_API_KEY` y otra `ORDER_ALERT_EMAILS` con la lista del equipo.

**Correos propuestos:**

| Correo | Para | Contenido |
|---|---|---|
| Nuevo pedido | Equipo | Número, cliente, fecha y horario de entrega, total, método de pago, enlace al portal |
| Pago confirmado | Equipo | Número y total: ya se puede preparar |
| Confirmación al cliente | Cliente | Número, resumen, instrucciones de transferencia y **enlace privado** del pedido |

**WhatsApp (fase posterior).** WhatsApp Cloud API de Meta, o Twilio sobre la misma API. Requiere:

- una cuenta de Meta Business verificada;
- un número dedicado que no se use en la app de WhatsApp;
- plantillas de mensaje aprobadas por Meta;
- un token de acceso;
- un costo por conversación.

El mismo `notification_outbox` sirve para WhatsApp agregando un canal. No se recomiendan servicios no
oficiales (bots con QR): pueden bloquear el número.

**Medida mínima sin código:** mientras no haya avisos, alguien revisa Portal → Pedidos en horarios fijos
(por ejemplo, cada 2 horas en horario de atención). El plazo de pago es de 2 h.

### Dependencias y riesgos

- **Dominio propio.** Resend solo envía a cualquier destinatario desde un dominio verificado (registros SPF y
  DKIM en el DNS). Con `vercel.app`, solo llegarían los correos al equipo, no al cliente. Hay que confirmar
  si existe dominio de la empresa.
- Los avisos al equipo llevan datos personales del cliente: la lista de destinatarios debe ser corta.
- El correo al cliente lleva su enlace privado. Es el mismo modelo que un "enlace mágico", aceptable, pero
  no debe reenviarse.
- Hay que probarlo en local y en una base que **no** sea la de Production. Hoy Preview comparte la base de
  Production (ver etapa 5).

**Autorizaciones necesarias:**

1. Elegir el proveedor y aceptar sus términos y costos (lo hace la titular).
2. Crear la cuenta y la llave; la titular la guarda directamente en Vercel.
3. Configurar el DNS del dominio.
4. Ejecutar la **migración nueva** en Production.
5. Desplegar el código.

Son autorizaciones separadas.

---

## Etapa 4 · Vencimientos y conciliación automáticos

### Situación

Las rutas `/api/cron/expire` (vence pedidos sin pago y sustituciones sin respuesta) y `/api/cron/reconcile`
(Mercado Pago) existen y están probadas, pero **nadie las llama**:

- `vercel.json` no tiene tareas;
- la base no tiene `pg_cron`.

Un pedido por transferencia que nunca se paga se queda en *Pendiente de pago* indefinidamente: ocupa el
horario y el cupón, y ensucia el listado.

### Opciones

| Opción | Cambios | Pros | Contras |
|---|---|---|---|
| **A. Vercel Pro + `crons` en `vercel.json`** (recomendada) | 1 commit: `expire` cada 15 min y `reconcile` cada hora (y el reintento de avisos de la etapa 3) | Sin migración; código ya probado; resuelve también los términos de Hobby ("personal or non-commercial use"), que una tienda que vende probablemente no cumple | Costo mensual del plan Pro |
| B. Hobby + tareas diarias | 1 commit con horario diario | Sin costo | Un pedido sin pago (plazo 2 h) se cancela hasta ~24 h después; sigue el tema del uso comercial |
| C. `pg_cron` + `pg_net` en Supabase | Migración nueva; `CRON_SECRET` guardado en Supabase Vault | Cada 15 min sin pagar Vercel | Migración sin ensayar; dos lugares con tareas; sigue el tema del uso comercial |
| D. Programador externo (GitHub Actions, cron-job.org) | Configuración externa | Sin costo | El secreto vive en un tercero; sin puntualidad garantizada |

**Recomendación: A.** Si no se contrata Pro, usar B como medida temporal, aceptando el retraso por escrito.
El detalle está en [PUBLICACION.md §7](PUBLICACION.md#7-plan-de-vercel-y-tareas-programadas-).

### Requisitos comunes

- `CRON_SECRET` en Vercel (Production), marcado como *Sensitive*. Hay que confirmar que ya existe: sin él, las
  rutas responden `unconfigured`.
- Verificación después del despliegue (solo lectura): Vercel → Cron Jobs muestra ejecuciones con respuesta 200
  y `ok: true`. `store_log_job_run` deja el resultado en la base.

**Autorizaciones necesarias:**

1. Cambiar el plan de Vercel (la titular, por el costo).
2. Commit del cambio en `vercel.json`.
3. Despliegue a Production.

**Dependencias:** ninguna técnica. La etapa 3 aprovecha la misma tarea para reintentar avisos.

---

## Etapa 5 · Mercado Pago (más adelante)

La integración está programada y probada sin credenciales; los detalles están en
[MERCADO_PAGO.md](MERCADO_PAGO.md). Hoy está desactivada (`environment = sandbox`) y la tienda solo ofrece
transferencia. Falta lo siguiente:

| # | Qué | Quién |
|---|---|---|
| 1 | Cuenta de Mercado Pago de la empresa y aplicación *Checkout Pro* | Titular |
| 2 | **Entorno de pruebas con base propia.** Preview comparte la base de Production, así que un pago de prueba ahí crearía pedidos reales. Se necesita un proyecto Supabase de *staging* (con las migraciones 0100–2000) y variables de Preview que apunten a él. | Titular (crear el proyecto) + yo (aplicar migraciones en *staging*, con autorización) |
| 3 | **Webhook alcanzable.** Las vistas previas de Vercel están protegidas con inicio de sesión (302): Mercado Pago no puede notificar ahí. Se necesita la excepción *Protection Bypass for Automation* o un dominio de *staging* sin protección. | Titular |
| 4 | Credenciales **de prueba** en Vercel (Preview): `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET`, `MERCADOPAGO_ENVIRONMENT=sandbox` | Titular, directamente en Vercel |
| 5 | Pruebas en sandbox: aprobado, rechazado, pendiente, webhook repetido, firma alterada, reembolso parcial y total, conciliación | Yo, en *staging* |
| 6 | Política CSP con los dominios de Mercado Pago | Código (commit) |
| 7 | Etapa 4 resuelta (la conciliación horaria es parte de la seguridad del pago) | — |
| 8 | Credenciales **de producción**, `MERCADOPAGO_ENVIRONMENT=production`, habilitar en el portal y hacer una compra real mínima con reembolso | Titular + autorización expresa |

**Riesgos:**

- Pagos duplicados o recibidos después de cancelar el pedido quedan en revisión con alerta; el reembolso es
  manual.
- Las comisiones de Mercado Pago reducen el margen.
- Las alertas de pago necesitan los avisos de la etapa 3 para que alguien las vea a tiempo.

**Autorizaciones:** cada fila con la palabra "Titular", más una autorización separada para activar el medio
de pago en Production.

---

## Etapa 6 · Apertura controlada

1. **Limpieza previa** (requiere autorización: cambia estados de pedidos). `VP-000004`, de prueba, sigue
   *En preparación* y aparecería en la operación diaria. Propuesta: cancelarlo desde el portal con el motivo
   "Pedido de prueba". `VP-000001` a `000003` ya están en estado final.
2. Confirmar en pantalla los datos de transferencia, el número de WhatsApp, el horario (09:00–12:00) y los
   días bloqueados.
3. Aplicar la etapa 2.
4. **Un pedido real controlado** (requiere tu autorización expresa: es una compra). Lo hace una persona del
   equipo con un producto barato y pago por transferencia. Se verifica:
   - el desglose fiscal;
   - el correo de aviso;
   - el pago confirmado en el portal;
   - el flujo hasta *Entregado* o la cancelación con reembolso.
5. Abrir la venta y revisar la primera semana.

### Si se decide abrir antes de tener las etapas 3 y 4

Es posible, con estas condiciones por escrito:

- revisar el portal en horarios fijos;
- cancelar a mano, desde el portal, los pedidos sin pago después de 2 h;
- vender solo por transferencia.

---

## Autorizaciones, en una tabla

| # | Acción | Tipo | Quién |
|---|---|---|---|
| 1 | Validación fiscal (etapa 1) | Externa | Contador |
| 2 | Editar perfiles fiscales, tienda y productos en Production (etapa 2) | Cambio en Production | Tú |
| 3 | Plan de Vercel y `crons` (etapa 4) | Costo + commit + despliegue | Titular / tú |
| 4 | Proveedor de correo, dominio y DNS (etapa 3) | Cuentas y costos | Titular |
| 5 | Migración `notification_outbox` y código de avisos (etapa 3) | Migración + commit + despliegue | Tú |
| 6 | Cancelar `VP-000004` (etapa 6) | Cambio de pedido | Tú |
| 7 | Pedido real controlado (etapa 6) | Compra | Tú |
| 8 | Proyecto Supabase de *staging* y Mercado Pago (etapa 5) | Cuentas, credenciales, activación | Titular / tú |
