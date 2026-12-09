-- Vacation Pantry | Etapa B / 7: catálogo (migración 5 del plan V2, sección 20)
--
-- Tablas: categories, products, product_cost_estimates, product_images,
-- product_highlights; vista public_catalog_products. Referencias en la
-- arquitectura V2: 3.4 (columnas comunes), 3.5 (bilingüe), 4.1 (catálogo),
-- 6.1 (reglas), 10.1 (permisos), 11 (RLS).
--
-- Decisiones aprobadas para esta migración:
-- * prices.write protege price_cents, compare_at_price_cents y tax_profile_id
--   (10.1: "cambiar precios y perfil fiscal de productos").
-- * El público ve un producto solo si él, su categoría y la categoría padre
--   están activos y sin eliminar (6.1.2).
-- * search_text usa el diccionario 'simple' (nombre ES + nombre EN + marca).
-- * product_images admite DELETE con catalog.write para poder retirar fotos.
-- * MFA (aal2) en RLS sigue pendiente: mismo patrón que la Etapa A.
--
-- Sin DELETE en categories ni products: se usa is_active o deleted_at.
-- No crea datos: el catálogo se captura desde el portal.

begin;

-- ---------------------------------------------------------------------------
-- 1. Tipo de disponibilidad (V2 3.6 y 4.1)
-- ---------------------------------------------------------------------------

create type public.product_availability as enum (
  'available',     -- Disponible
  'unavailable',   -- No disponible (se muestra, no se puede agregar)
  'discontinued'   -- Descontinuado (no se muestra)
);

-- ---------------------------------------------------------------------------
-- 2. Categorías (V2 4.1): árbol de dos niveles
-- ---------------------------------------------------------------------------

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid
    references public.categories(id) on delete restrict,
  slug text not null
    check (slug ~ '^[a-z0-9-]+$'),
  name_es text not null
    check (char_length(btrim(name_es)) between 1 and 80),
  name_en text not null
    check (char_length(btrim(name_en)) between 1 and 80),
  description_es text,
  description_en text,
  -- Ruta en el bucket catalog (V2 12.2); nunca la URL completa.
  image_path text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,

  constraint categories_not_own_parent_ck
    check (parent_id is null or parent_id <> id),
  constraint categories_image_path_ck
    check (image_path is null or image_path like 'categories/' || id::text || '/%')
);

create unique index categories_slug_uq
  on public.categories (slug)
  where deleted_at is null;

create index categories_parent_sort_idx
  on public.categories (parent_id, sort_order);

create trigger categories_set_updated_at
before update on public.categories
for each row execute function public.set_updated_at();

-- Máximo dos niveles: el padre no puede tener padre, y una categoría con
-- subcategorías no puede convertirse en subcategoría.
create or replace function private.check_category_parent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.parent_id is null then
    return new;
  end if;

  if exists (
    select 1 from public.categories
    where id = new.parent_id
      and parent_id is not null
  ) then
    raise exception 'La categoría padre ya es una subcategoría (máximo dos niveles)'
      using errcode = 'check_violation';
  end if;

  if exists (
    select 1 from public.categories
    where parent_id = new.id
  ) then
    raise exception 'Una categoría con subcategorías no puede ser subcategoría'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function private.check_category_parent() from public, anon, authenticated;

create trigger categories_check_parent
before insert or update of parent_id on public.categories
for each row execute function private.check_category_parent();

-- ---------------------------------------------------------------------------
-- 3. Productos (V2 4.1): cada presentación comercial es un producto
-- ---------------------------------------------------------------------------

create table public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null
    references public.categories(id) on delete restrict,
  tax_profile_id uuid not null
    references public.tax_profiles(id) on delete restrict,
  slug text not null
    check (slug ~ '^[a-z0-9-]+$'),
  sku text
    check (sku is null or char_length(btrim(sku)) > 0),
  name_es text not null
    check (char_length(btrim(name_es)) > 0),
  name_en text not null
    check (char_length(btrim(name_en)) > 0),
  description_es text,
  description_en text,
  brand text,
  -- Unidad/presentación visible: "1 litro", "paquete de 6".
  unit_label_es text not null
    check (char_length(btrim(unit_label_es)) > 0),
  unit_label_en text not null
    check (char_length(btrim(unit_label_en)) > 0),
  -- Precio final al público en centavos MXN, IVA incluido cuando aplique.
  price_cents bigint not null
    check (price_cents > 0),
  compare_at_price_cents bigint,
  availability public.product_availability not null default 'available',
  max_per_order integer
    check (max_per_order is null or max_per_order > 0),
  search_text tsvector
    generated always as (
      to_tsvector(
        'simple'::regconfig,
        coalesce(name_es, '') || ' ' ||
        coalesce(name_en, '') || ' ' ||
        coalesce(brand, '')
      )
    ) stored,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,

  constraint products_compare_at_price_ck
    check (compare_at_price_cents is null or compare_at_price_cents > price_cents)
);

create unique index products_slug_uq
  on public.products (slug)
  where deleted_at is null;

create unique index products_sku_uq
  on public.products (sku)
  where deleted_at is null and sku is not null;

create index products_category_sort_idx
  on public.products (category_id, sort_order);

create index products_availability_idx
  on public.products (availability)
  where deleted_at is null;

create index products_search_idx
  on public.products using gin (search_text);

create index products_tax_profile_idx
  on public.products (tax_profile_id);

create trigger products_set_updated_at
before update on public.products
for each row execute function public.set_updated_at();

-- Cambiar precio o perfil fiscal requiere prices.write además de
-- catalog.write (V2 10.1 y 11). Solo aplica a sesiones de administrador;
-- los procesos del servidor (sin auth.uid()) no pasan por esta regla.
create or replace function private.guard_product_prices()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return new;
  end if;

  if (
    new.price_cents is distinct from old.price_cents
    or new.compare_at_price_cents is distinct from old.compare_at_price_cents
    or new.tax_profile_id is distinct from old.tax_profile_id
  ) and not private.has_permission('prices.write') then
    raise exception 'Cambiar precio o perfil fiscal requiere prices.write'
      using errcode = 'insufficient_privilege';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_product_prices() from public, anon, authenticated;

create trigger products_guard_prices
before update on public.products
for each row execute function private.guard_product_prices();

-- ---------------------------------------------------------------------------
-- 4. Costo estimado (V2 4.1, PRIVADO): separado porque RLS no oculta columnas
-- ---------------------------------------------------------------------------

create table public.product_cost_estimates (
  product_id uuid primary key
    references public.products(id) on delete cascade,
  estimated_cost_cents bigint not null
    check (estimated_cost_cents >= 0),
  preferred_supplier text,
  updated_by uuid
    references public.admin_users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create trigger product_cost_estimates_set_updated_at
before update on public.product_cost_estimates
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 5. Fotografías (V2 4.1 y 12.2)
-- ---------------------------------------------------------------------------

create table public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null
    references public.products(id) on delete cascade,
  -- Ruta en el bucket catalog: products/{product_id}/{uuid}.webp
  storage_path text not null unique,
  alt_es text not null
    check (char_length(btrim(alt_es)) > 0),
  alt_en text not null
    check (char_length(btrim(alt_en)) > 0),
  width integer
    check (width is null or width > 0),
  height integer
    check (height is null or height > 0),
  is_primary boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),

  constraint product_images_path_ck
    check (storage_path like 'products/' || product_id::text || '/%')
);

create unique index product_images_primary_uq
  on public.product_images (product_id)
  where is_primary;

create index product_images_product_sort_idx
  on public.product_images (product_id, sort_order);

-- ---------------------------------------------------------------------------
-- 6. Secciones comerciales (V2 4.1)
-- ---------------------------------------------------------------------------

create table public.product_highlights (
  product_id uuid not null
    references public.products(id) on delete cascade,
  highlight text not null
    check (highlight in ('bestSeller', 'recommended', 'popular', 'featured')),
  sort_order integer not null default 0,
  primary key (product_id, highlight)
);

create index product_highlights_highlight_idx
  on public.product_highlights (highlight, sort_order);

-- ---------------------------------------------------------------------------
-- 7. Visibilidad pública (V2 6.1.2)
-- ---------------------------------------------------------------------------

-- Una categoría es visible si está activa, sin eliminar y, si es
-- subcategoría, su padre también. SECURITY DEFINER evita la recursión de
-- RLS (la política de categories consulta la propia tabla).
create or replace function private.category_is_visible(p_category_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.categories c
    left join public.categories parent on parent.id = c.parent_id
    where c.id = p_category_id
      and c.is_active
      and c.deleted_at is null
      and (
        c.parent_id is null
        or (parent.is_active and parent.deleted_at is null)
      )
  );
$$;

revoke all on function private.category_is_visible(uuid) from public, anon, authenticated;

-- anon necesita USAGE en private solo para ejecutar esta función desde las
-- políticas. El esquema private no está expuesto en la API.
grant usage on schema private to anon;
grant execute on function private.category_is_visible(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8. RLS: sin acceso directo de partida
-- ---------------------------------------------------------------------------

alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_cost_estimates enable row level security;
alter table public.product_images enable row level security;
alter table public.product_highlights enable row level security;

-- El proyecto concede privilegios por defecto a las tablas nuevas: se
-- retiran todos y se conceden solo los necesarios.
revoke all on public.categories from public, anon, authenticated;
revoke all on public.products from public, anon, authenticated;
revoke all on public.product_cost_estimates from public, anon, authenticated;
revoke all on public.product_images from public, anon, authenticated;
revoke all on public.product_highlights from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 9. categories
-- ---------------------------------------------------------------------------

grant select, insert, update on public.categories to authenticated;

create policy categories_admin_read
on public.categories
for select
to authenticated
using ((select private.has_permission('catalog.read')));

create policy categories_admin_insert
on public.categories
for insert
to authenticated
with check ((select private.has_permission('catalog.write')));

create policy categories_admin_update
on public.categories
for update
to authenticated
using ((select private.has_permission('catalog.write')))
with check ((select private.has_permission('catalog.write')));

-- Público: no contiene datos internos.
grant select on public.categories to anon;

create policy categories_public_read
on public.categories
for select
to anon
using (private.category_is_visible(id));

-- ---------------------------------------------------------------------------
-- 10. products
-- ---------------------------------------------------------------------------

grant select, insert, update on public.products to authenticated;

create policy products_admin_read
on public.products
for select
to authenticated
using ((select private.has_permission('catalog.read')));

create policy products_admin_insert
on public.products
for insert
to authenticated
with check ((select private.has_permission('catalog.write')));

create policy products_admin_update
on public.products
for update
to authenticated
using ((select private.has_permission('catalog.write')))
with check ((select private.has_permission('catalog.write')));

-- Público: todas las columnas excepto tax_profile_id (tax_profiles no es
-- público; el precio ya incluye IVA).
grant select (
  id,
  category_id,
  slug,
  sku,
  name_es,
  name_en,
  description_es,
  description_en,
  brand,
  unit_label_es,
  unit_label_en,
  price_cents,
  compare_at_price_cents,
  availability,
  max_per_order,
  search_text,
  is_active,
  sort_order,
  created_at,
  updated_at,
  deleted_at
)
on public.products to anon;

-- "unavailable" se muestra como No disponible; "discontinued" no se muestra.
create policy products_public_read
on public.products
for select
to anon
using (
  deleted_at is null
  and is_active
  and availability <> 'discontinued'
  and private.category_is_visible(category_id)
);

-- ---------------------------------------------------------------------------
-- 11. product_cost_estimates (sin acceso público)
-- ---------------------------------------------------------------------------

grant select, insert, update on public.product_cost_estimates to authenticated;

create policy product_cost_estimates_admin_read
on public.product_cost_estimates
for select
to authenticated
using ((select private.has_permission('costs.read')));

create policy product_cost_estimates_admin_insert
on public.product_cost_estimates
for insert
to authenticated
with check ((select private.has_permission('costs.write')));

create policy product_cost_estimates_admin_update
on public.product_cost_estimates
for update
to authenticated
using ((select private.has_permission('costs.write')))
with check ((select private.has_permission('costs.write')));

-- ---------------------------------------------------------------------------
-- 12. product_images
-- ---------------------------------------------------------------------------

grant select, insert, update, delete on public.product_images to authenticated;

create policy product_images_admin_read
on public.product_images
for select
to authenticated
using ((select private.has_permission('catalog.read')));

create policy product_images_admin_insert
on public.product_images
for insert
to authenticated
with check ((select private.has_permission('catalog.write')));

create policy product_images_admin_update
on public.product_images
for update
to authenticated
using ((select private.has_permission('catalog.write')))
with check ((select private.has_permission('catalog.write')));

create policy product_images_admin_delete
on public.product_images
for delete
to authenticated
using ((select private.has_permission('catalog.write')));

grant select on public.product_images to anon;

-- Visible si su producto es visible (la subconsulta aplica la RLS de products).
create policy product_images_public_read
on public.product_images
for select
to anon
using (
  exists (select 1 from public.products p where p.id = product_id)
);

-- ---------------------------------------------------------------------------
-- 13. product_highlights
-- ---------------------------------------------------------------------------

grant select, insert, update, delete on public.product_highlights to authenticated;

create policy product_highlights_admin_read
on public.product_highlights
for select
to authenticated
using ((select private.has_permission('catalog.read')));

create policy product_highlights_admin_insert
on public.product_highlights
for insert
to authenticated
with check ((select private.has_permission('catalog.write')));

create policy product_highlights_admin_update
on public.product_highlights
for update
to authenticated
using ((select private.has_permission('catalog.write')))
with check ((select private.has_permission('catalog.write')));

create policy product_highlights_admin_delete
on public.product_highlights
for delete
to authenticated
using ((select private.has_permission('catalog.write')));

grant select on public.product_highlights to anon;

create policy product_highlights_public_read
on public.product_highlights
for select
to anon
using (
  exists (select 1 from public.products p where p.id = product_id)
);

-- ---------------------------------------------------------------------------
-- 14. Vista pública del catálogo (V2 11): producto + precio + foto principal
-- ---------------------------------------------------------------------------

-- security_invoker: se evalúa con los permisos y la RLS de quien consulta.
-- No incluye costo, perfil fiscal ni metadatos internos.
create or replace view public.public_catalog_products
with (security_invoker = true)
as
select
  p.id,
  p.category_id,
  p.slug,
  p.sku,
  p.name_es,
  p.name_en,
  p.description_es,
  p.description_en,
  p.brand,
  p.unit_label_es,
  p.unit_label_en,
  p.price_cents,
  p.compare_at_price_cents,
  p.availability,
  p.max_per_order,
  p.sort_order,
  p.search_text,
  img.storage_path as primary_image_path,
  img.alt_es as primary_image_alt_es,
  img.alt_en as primary_image_alt_en,
  img.width as primary_image_width,
  img.height as primary_image_height
from public.products p
left join public.product_images img
  on img.product_id = p.id
  and img.is_primary
where p.deleted_at is null
  and p.is_active
  and p.availability <> 'discontinued'
  and private.category_is_visible(p.category_id);

-- Solo lectura (la 0500 corrigió privilegios por defecto en las vistas).
revoke all on public.public_catalog_products from public, anon, authenticated;
grant select on public.public_catalog_products to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 15. Auditoría (private.audit_trigger, migración 0300)
-- ---------------------------------------------------------------------------

create trigger audit_categories
after insert or update or delete on public.categories
for each row execute function private.audit_trigger();

create trigger audit_products
after insert or update or delete on public.products
for each row execute function private.audit_trigger();

create trigger audit_product_cost_estimates
after insert or update or delete on public.product_cost_estimates
for each row execute function private.audit_trigger();

create trigger audit_product_images
after insert or update or delete on public.product_images
for each row execute function private.audit_trigger();

create trigger audit_product_highlights
after insert or update or delete on public.product_highlights
for each row execute function private.audit_trigger();

commit;
