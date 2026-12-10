-- ===========================================================================
-- Catálogo: productos en borrador, aprobación y publicación
-- ===========================================================================
-- Requiere 20261210002100_users_module (roles Encargado/Operador).
--
-- Reglas (todas en la base, también para llamadas directas a la API):
--   C1. publication_status: draft (borrador) → pending_review (pendiente de
--       aprobación) → published. Un producto publicado no vuelve a borrador:
--       se desactiva (is_active = false) y conserva su información e historial.
--   C2. Solo se puede activar (vender) un producto publicado, y publicar exige
--       precio. Los borradores no tienen precio obligatorio y quedan inactivos:
--       la tienda (RLS de anon y vista pública) y el checkout ya exigen
--       is_active, así que nunca se muestran ni se pueden comprar.
--   C3. Publicar requiere el permiso nuevo catalog.publish (Owner; el
--       Administrador solo si el Owner se lo concede).
--   C4. Precio, precio de comparación y perfil fiscal requieren prices.write,
--       también al CREAR (antes solo se revisaba al editar). Sin ese permiso,
--       el producto nace sin precio y con el perfil fiscal predeterminado.
--   C5. Archivar (deleted_at) requiere catalog.publish.
--   C6. El rol Administrador deja de tener prices.write por defecto: el Owner
--       lo concede expresamente (en Production solo existe la cuenta Owner).
--   C7. Pedidos existentes intactos: order_items guarda copia de nombre y
--       precio; desactivar un producto no toca pedidos ni historial.
-- ===========================================================================

-- Todo el archivo es una sola transacción: si una sentencia falla, no queda
-- ningún cambio (ni permiso, ni columnas, ni restricciones).
begin;

-- ---------------------------------------------------------------------------
-- 1. Permiso nuevo
-- ---------------------------------------------------------------------------

insert into public.permissions (code, description)
values ('catalog.publish', 'Publicar productos nuevos y archivar productos')
on conflict (code) do nothing;

insert into public.role_permissions (role_code, permission_code)
values ('owner', 'catalog.publish')
on conflict do nothing;

-- C6: precios solo por concesión expresa del Owner.
delete from public.role_permissions where role_code = 'admin' and permission_code = 'prices.write';

-- ---------------------------------------------------------------------------
-- 2. Columnas y restricciones
-- ---------------------------------------------------------------------------

-- Los productos existentes ya tenían precio aprobado: quedan publicados.
alter table public.products
  add column publication_status text not null default 'published'
    check (publication_status in ('draft', 'pending_review', 'published')),
  add column created_by uuid references public.admin_users(id) on delete restrict,
  add column submitted_at timestamptz,
  add column submitted_by uuid references public.admin_users(id) on delete restrict,
  add column published_at timestamptz,
  add column published_by uuid references public.admin_users(id) on delete restrict;

alter table public.products alter column publication_status set default 'draft';

-- Un borrador puede no tener precio todavía y nace inactivo.
alter table public.products alter column price_cents drop not null;
alter table public.products alter column is_active set default false;

alter table public.products
  add constraint products_unpublished_inactive_ck
    check (publication_status = 'published' or not is_active),
  add constraint products_published_price_ck
    check (publication_status <> 'published' or price_cents is not null);

create index products_review_idx
  on public.products (publication_status, submitted_at)
  where publication_status <> 'published' and deleted_at is null;

comment on column public.products.publication_status is
  'draft | pending_review | published. Solo un producto publicado puede activarse.';

-- ---------------------------------------------------------------------------
-- 3. Reglas para sesiones de administrador
-- ---------------------------------------------------------------------------
-- El nombre ordena este disparador antes de products_tax_defaults, que asigna
-- el perfil fiscal predeterminado cuando llega vacío.

create or replace function private.guard_product_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  -- Procesos del servidor y editor SQL (sin sesión) no pasan por estas reglas.
  if v_uid is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- C4: sin prices.write no se asigna precio ni perfil fiscal.
    if (new.price_cents is not null or new.compare_at_price_cents is not null or new.tax_profile_id is not null)
       and not private.has_permission('prices.write') then
      raise exception 'prices_forbidden' using errcode = '42501';
    end if;
    -- C3
    if new.publication_status = 'published' and not private.has_permission('catalog.publish') then
      raise exception 'publish_forbidden' using errcode = '42501';
    end if;
    if new.deleted_at is not null then
      raise exception 'invalid_value' using errcode = '22023';
    end if;
    new.created_by := v_uid;
    new.submitted_at := case when new.publication_status = 'pending_review' then now() end;
    new.submitted_by := case when new.publication_status = 'pending_review' then v_uid end;
    new.published_at := case when new.publication_status = 'published' then now() end;
    new.published_by := case when new.publication_status = 'published' then v_uid end;
    return new;
  end if;

  -- UPDATE: las columnas de seguimiento solo las escribe esta función.
  new.created_by := old.created_by;
  new.submitted_at := old.submitted_at;
  new.submitted_by := old.submitted_by;
  new.published_at := old.published_at;
  new.published_by := old.published_by;

  if new.publication_status is distinct from old.publication_status then
    if old.publication_status = 'published' then
      -- C1: un producto publicado se desactiva, no vuelve a borrador.
      raise exception 'product_published' using errcode = '22023';
    end if;
    if new.publication_status = 'published' then
      if not private.has_permission('catalog.publish') then
        raise exception 'publish_forbidden' using errcode = '42501';
      end if;
      new.published_at := now();
      new.published_by := v_uid;
    elsif new.publication_status = 'pending_review' then
      new.submitted_at := now();
      new.submitted_by := v_uid;
    else
      new.submitted_at := null;
      new.submitted_by := null;
    end if;
  end if;

  -- C5
  if new.deleted_at is distinct from old.deleted_at and not private.has_permission('catalog.publish') then
    raise exception 'publish_forbidden' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_product_review() from public, anon, authenticated;

create trigger products_guard_review
before insert or update on public.products
for each row execute function private.guard_product_review();

-- La regla de precios existente (products_guard_prices) sigue aplicando al
-- editar: cambiar o borrar precio, precio de comparación o perfil fiscal exige
-- prices.write.

commit;
