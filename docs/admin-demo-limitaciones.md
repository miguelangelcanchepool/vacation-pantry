# Portal administrativo: limitaciones de la demostración

Estado: **Etapa 3 aprobada como demostración** (7 de diciembre de 2026).

El portal funciona solo en desarrollo local, con datos de demostración en memoria. En producción, todas las rutas `/admin` responden 404. No hay conexión con Supabase ni se ha ejecutado SQL.

Esta nota registra decisiones provisionales que **no forman parte de la arquitectura V2** y que no deben llevarse a producción tal como están.

---

## 1. Zonas identificadas por el nombre de la propiedad (provisional)

**Cómo funciona hoy.** La arquitectura V2 no define zonas de entrega. Para mostrar Cancún o Isla Mujeres, la demo busca el nombre de la propiedad que tiene el pedido (`orders.property_name`) dentro del Directorio operativo y toma la zona de esa entrada.

- Código: `zoneForProperty` en `src/services/admin/core.ts`.

**Limitaciones.** No existe un vínculo directo entre el pedido y la zona.

- Si el nombre se escribe distinto o la propiedad no está en el directorio, el pedido queda sin zona.
- Si se renombra una propiedad en el directorio, los pedidos anteriores dejan de encontrarla.
- Si dos propiedades tienen el mismo nombre, la zona puede asignarse mal.

**Pendiente.** Esto es aceptable solo para la demostración. Antes de producción hay que decidir en la arquitectura cómo se guarda la zona del pedido. Esa decisión requiere aprobación y no se toma durante la implementación.

## 2. Categoría histórica solo en español (definición V2 vigente)

**Cómo funciona.** Cada línea del pedido guarda una copia en texto de la categoría principal del producto (`order_items.category_name_es`) al momento de la compra. No es un enlace al catálogo.

Renombrar, desactivar o reorganizar categorías después no altera los pedidos existentes. También se copian, igual que en V2:

- el nombre del producto y su unidad, en español e inglés;
- el precio.

**Limitación de idioma.** V2 solo define la copia en español. Por eso, en el portal en inglés la categoría del pedido se muestra en español.

**Decisión vigente.** Se conserva la definición de V2:

- se guarda la categoría principal, no la subcategoría;
- solo en español;
- sin campos nuevos;
- sin cambios al esquema.

## 3. Intentos de entrega fallidos: solo en el historial del pedido

**Cómo funciona.** El pedido mantiene los ocho estados de V2 y no existe un estado de «entrega fallida». La acción «No se pudo entregar» es la transición que V2 ya define: de `out_for_delivery` a `ready_for_delivery`.

- Exige el permiso `orders.deliver` y un motivo obligatorio.
- Queda registrada en el historial del pedido (`order_status_history`): estados de origen y destino, quién la hizo, cuándo y el motivo.
- También queda registrada en la Auditoría.
- Al reintentar, se borra la hora de salida de la entrega (`deliveries.dispatched_at`) para registrar la nueva salida. La salida fallida se conserva en el historial.

**Limitación.** Los intentos fallidos solo se ven en el historial, dentro del detalle de cada pedido. El módulo Entregas no muestra un contador.

## 4. Permisos del Directorio operativo (provisionales)

El Directorio operativo no tiene permisos propios en V2. La lista de permisos del código, en `src/lib/admin/permissions.ts`, es exactamente la de V2: 23 permisos, sin agregados.

En la demo, el directorio usa provisionalmente permisos que ya existen:

| Acción | Permiso provisional | Dónde está marcado |
|---|---|---|
| Consultar | `orders.read` | `src/components/admin/shell/nav-config.ts` |
| Activar o desactivar entradas | `orders.operate` | `src/services/admin/people.ts` |

La pantalla del directorio muestra un aviso de que el permiso es provisional.

**Pendiente.** Definir el permiso definitivo del directorio requiere aprobación, porque modifica la arquitectura V2.

---

## Anotado para la Etapa 4

- **Contador de intentos fallidos en Entregas.** Mostrar en el módulo Entregas cuántos intentos fallidos tiene cada pedido.
  - Se calcula desde el historial del pedido, contando las transiciones `out_for_delivery` → `ready_for_delivery`.
  - No requiere campos nuevos ni cambios al esquema.
