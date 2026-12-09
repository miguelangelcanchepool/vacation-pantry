-- Vacation Pantry · Propuesta de asignación fiscal (NO es una migración)
--
-- Ejecutar SOLO cuando:
--   1. La migración 20261209002000_fiscal_module.sql ya esté aplicada.
--   2. El contador haya validado lo descrito en docs/FISCAL.md (sección 4).
--   3. El responsable lo autorice.
-- Alternativa recomendada: hacerlo desde el portal (Perfiles fiscales →
-- Clasificar y Configuración de la tienda); queda auditado con el usuario.
--
-- No borra datos, no toca pedidos y no cambia tasas. Es idempotente.
-- Las claves SAT quedan vacías hasta que el contador las indique.

begin;

-- Producto: agua 1.5 L → IVA16 (revisión pendiente hasta que el contador la valide en el portal).
update public.products p
set tax_profile_id = (select id from public.tax_profiles where code = 'IVA16'),
    tax_review_status = 'pending',
    tax_review_notes = 'Propuesta: LIVA art. 2-A fr. I inc. c) (agua en envase menor de 10 L). Pendiente de validar.'
where p.sku = 'AGU-CIEL-1500'
  and p.deleted_at is null
  and p.tax_profile_id <> (select id from public.tax_profiles where code = 'IVA16');

-- Tarifa de entrega → ENTREGA_IVA16.
update public.store_settings
set delivery_fee_tax_profile_id = (select id from public.tax_profiles where code = 'ENTREGA_IVA16')
where id = 1;

-- Perfiles DEMO: se desactivan (no se borran; los pedidos anteriores conservan su foto).
update public.tax_profiles
set is_active = false
where code ~* '^DEMO[_-]'
  and is_active
  and not exists (
    select 1 from public.products p
    where p.tax_profile_id = tax_profiles.id and p.deleted_at is null
  )
  and id is distinct from (select delivery_fee_tax_profile_id from public.store_settings where id = 1);

-- Verificación: debe devolver 0 filas.
select p.sku, tp.code
from public.products p
join public.tax_profiles tp on tp.id = p.tax_profile_id
where p.is_active and p.deleted_at is null and not private.product_tax_ready(p.id);

commit;
