# Módulo fiscal · Vacation Pantry

> Estado: código y migración `20261209002000_fiscal_module.sql` listos en local,
> **sin aplicar en producción**. Ninguna tasa ni clasificación de este documento
> es definitiva: todas requieren validación del contador.

## 1. Modelo

Vacation Pantry compra a proveedores y revende: es el enajenante. El precio al
público **incluye** IVA y, cuando corresponde, IEPS. Por cada línea (después de
prorratear el cupón) la base de datos separa los impuestos:

```
importe = (base + IEPS) × (1 + IVA)
IVA   = round(importe × t / (1 + t))                      t = tasa de IVA
IEPS  = cuota + round((importe − IVA − cuota) × r / (1 + r))   r = tasa ad valorem
base  = importe − IVA − IEPS
```

- El IEPS forma parte de la base del IVA y se calcula una sola vez: no hay doble tributación.
- Cuota específica: centavos por **litro** (con los litros por unidad del producto) o por **unidad**.
- Si la cuota supera el precio, la venta se rechaza (`tax_quota_exceeds_price`).
- La tarifa de entrega se desglosa con su propio perfil (`ENTREGA_IVA16` propuesto).
- El mismo cálculo existe en TypeScript (`src/lib/business-rules/taxes.ts`) y tiene pruebas.

## 2. Perfiles y vigencias

| Perfil | Uso | Tasa inicial | Fundamento a validar |
|---|---|---|---|
| `IVA16` | Predeterminado para productos nuevos | IVA 16 % | LIVA art. 1 |
| `IVA0` | Productos de tasa 0 % | IVA 0 % | LIVA art. 2-A |
| `IVA_EXENTO` | Actos exentos | Exento | LIVA art. 9 y 15 |
| `ENTREGA_IVA16` | Tarifa de entrega | IVA 16 % | LIVA art. 14 (prestación de servicios) |

- Los cuatro se crean **sin validar** (`validated_at` vacío). El contador los marca en el portal.
- Los perfiles `DEMO_*` existentes **no se borran**; la base y el código impiden venderlos.
- Una tasa es una **versión con vigencia** (`tax_profile_rates.valid_from`, zona horaria de la tienda).
  Las vigentes y pasadas no se modifican (ya se usaron); se programa una nueva. Las programadas se pueden cancelar.
- Desde el portal no se puede fechar una tasa antes de hoy.
- Cada pedido guarda la foto fiscal: perfil, tasas, vigencia, cuota, base, IVA, IEPS, claves SAT y objeto de impuesto, por línea y para la entrega.
  Cambiar una tasa nunca altera pedidos anteriores.

## 3. Portal (Configuración → Perfiles fiscales)

- Crear perfil (con su tasa inicial), editar datos generales, activar o desactivar.
- Programar y cancelar tasas; ver la vigente, las programadas y las anteriores.
- Marcar el perfil como validado por el contador (con notas) y elegir el predeterminado.
- **Clasificación fiscal del catálogo**: perfil de cada producto, estado de revisión
  (pendiente / validado), clave de producto o servicio, clave de unidad, litros por unidad,
  y si hoy se puede vender. Filtros: pendientes, no se pueden vender.
- Configuración de la tienda: perfil y claves SAT de la tarifa de entrega.
- Detalle del pedido: IVA, IEPS y base gravable incluidos. Página del cliente: IVA e IEPS incluidos.
- Todo cambio queda en la auditoría con el usuario. Requiere el permiso `tax.write` y MFA (aal2).

Un producto solo se vende si su perfil está activo, no es DEMO, tiene tasa vigente y,
cuando la cuota es por litro, tiene los litros por unidad capturados.
La misma regla (`private.product_tax_ready`) filtra la vista pública del catálogo: un producto
que no se puede vender **no aparece en la tienda** (antes aparecía y fallaba al pagar). Cada
cambio fiscal en el portal vence la caché del catálogo de la tienda. Una tasa programada que
entra en vigor se refleja en la tienda al renovarse la caché (minutos).

La migración no reclasifica ningún producto existente. A un producto **nuevo** sin perfil se le
asigna el predeterminado (`IVA16`) con revisión *pendiente*: es venta a 16 % hasta que el
contador lo clasifique. Para alimentos que podrían ser tasa 0 % conviene elegir el perfil al
darlos de alta (el CSV lo exige por fila); `npm run check:production` lista los pendientes. No existe facturación electrónica (CFDI): solo se guardan los datos que la harán posible.

## 4. Propuesta de clasificación del catálogo actual (para validar)

Catálogo en producción al 8 dic 2026 (lectura): **1 producto activo**.

| SKU | Producto | Perfil actual | Propuesta | Motivo (a validar) | Falta |
|---|---|---|---|---|---|
| `AGU-CIEL-1500` | Agua natural purificada 1.5 L | `DEMO_BEBIDAS_16` | `IVA16` | LIVA art. 2-A, fr. I, inc. c): el agua no gaseosa ni compuesta en envases **menores de 10 litros** no aplica tasa 0 % | Clave SAT de producto y unidad |
| (entrega) | Tarifa de entrega ($99.00) | `DEMO_ENTREGA_16` | `ENTREGA_IVA16` | Servicio prestado en territorio nacional | Clave SAT de servicio y unidad |

No se propone IEPS para el agua natural. El script
[`docs/sql/fiscal-asignacion-propuesta.sql`](sql/fiscal-asignacion-propuesta.sql) aplica esta
propuesta **solo después** de la migración 2000 y de la validación; también se puede hacer
desde el portal (recomendado, queda auditado con el usuario).

## 5. Preguntas para el contador

1. ¿Confirma IVA 16 % para el agua purificada de 1.5 L (art. 2-A, fr. I, inc. c)?
2. ¿Confirma IVA 16 % para la tarifa de entrega y que se factura como concepto propio?
3. Para futuras categorías (bebidas saborizadas, alimentos con alta densidad calórica, bebidas
   alcohólicas, tabaco): ¿Vacation Pantry, como revendedor, traslada IEPS o solo lo cubre el
   fabricante o importador? Si lo traslada, ¿qué tasa o cuota y medida, y con qué vigencia
   (las cuotas se actualizan cada año)?
4. Claves SAT de producto o servicio y de unidad para cada producto y para la entrega.
5. Objeto de impuesto (CFDI 4.0) por perfil: se propone `02` para todos, incluido el exento;
   confirmar.
6. Tratamiento de cupones: el descuento se prorratea entre las líneas elegibles antes de
   separar impuestos (reduce la base). En sustituciones la línea nueva conserva el mismo
   porcentaje de descuento. ¿Correcto para el CFDI?
7. Reembolsos por sustitución o retiro de artículos: ¿se emitirá nota de crédito (CFDI de egreso)?
8. Confirmar que no aplica el estímulo de IVA de la región fronteriza en Isla Mujeres/Cancún.

## 6. Preparado para CFDI (sin facturación electrónica)

La vista `public.order_tax_lines` (con RLS del usuario) devuelve por pedido las líneas
vigentes (pendientes o compradas) y la entrega con importe, base, IVA, IEPS, tasas, claves
SAT y objeto de impuesto. **No existe timbrado ni emisión de CFDI**: requeriría un PAC,
los datos fiscales del cliente (RFC, régimen, uso de CFDI, CP) y del emisor, que no se capturan.

Notas sobre totales: `orders.tax_*_cents` guarda lo cobrado al crear el pedido. Tras una
sustitución, el estado actual está en `order_tax_lines` y el reembolso en `refunds`;
la suma de líneas vigentes es igual al total cobrado menos lo reembolsado.
