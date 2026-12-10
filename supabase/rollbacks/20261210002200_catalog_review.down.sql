-- ===========================================================================
-- REVERSA de 20261210002200_catalog_review. NO es una migración: solo se
-- ejecuta a mano, con autorización, si hay que deshacer la 2200.
-- Una sola transacción. Se niega a continuar (sin cambiar nada) si revertir
-- perdería información: productos sin precio (borradores) o archivados por el
-- flujo nuevo. Precios, productos y su historial no se tocan.
--   psql … -v ON_ERROR_STOP=1 -f supabase/rollbacks/20261210002200_catalog_review.down.sql
-- ===========================================================================

begin;

do $$
begin
  if exists (select 1 from public.products where price_cents is null) then
    raise exception 'reversa_bloqueada: hay productos sin precio (borradores). Asígnales precio o archívalos antes de revertir.';
  end if;
end;
$$;

drop trigger if exists products_guard_review on public.products;
drop function if exists private.guard_product_review();
drop index if exists public.products_review_idx;

alter table public.products
  drop constraint if exists products_unpublished_inactive_ck,
  drop constraint if exists products_published_price_ck;

alter table public.products alter column price_cents set not null;
alter table public.products alter column is_active set default true;

alter table public.products
  drop column if exists publication_status,
  drop column if exists created_by,
  drop column if exists submitted_at,
  drop column if exists submitted_by,
  drop column if exists published_at,
  drop column if exists published_by;

-- guard_owner_role_permissions (migración anterior) impide retirar permisos
-- del Owner; se suspende solo dentro de esta transacción.
alter table public.role_permissions disable trigger guard_owner_role_permissions;
delete from public.role_permissions where permission_code = 'catalog.publish';
alter table public.role_permissions enable trigger guard_owner_role_permissions;
delete from public.permissions where code = 'catalog.publish';

-- El Administrador recupera prices.write, como antes de la 2200.
insert into public.role_permissions (role_code, permission_code)
values ('admin', 'prices.write')
on conflict do nothing;

delete from supabase_migrations.schema_migrations where version = '20261210002200';

commit;
