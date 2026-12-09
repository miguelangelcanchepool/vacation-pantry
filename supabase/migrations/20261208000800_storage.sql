-- Vacation Pantry | Etapa B / 8: Storage del catálogo (migración 6 del plan V2)
--
-- V2 12.1–12.3 y D-18:
-- * Bucket público "catalog" (solo lectura pública): JPEG, PNG, WebP o AVIF,
--   máximo 5 MB.
-- * Rutas: categories/{category_id}/{uuid}.webp, products/{product_id}/{uuid}.webp,
--   villas/{villa_id}/{uuid}.webp.
-- * Escritura y borrado: authenticated con catalog.write (categories/ y
--   products/) o villas.write (villas/).
-- * No hay bucket para comprobantes bancarios (D-11).

begin;

-- ---------------------------------------------------------------------------
-- 1. Bucket
-- ---------------------------------------------------------------------------

-- Falla si el bucket ya existe: no se sobrescribe una configuración previa.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'catalog',
  'catalog',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
);

-- ---------------------------------------------------------------------------
-- 2. Quién puede escribir cada carpeta
-- ---------------------------------------------------------------------------

-- Carpeta superior permitida para el usuario actual: categories/ y
-- products/ con catalog.write; villas/ con villas.write. La ruta debe tener
-- exactamente carpeta/id/archivo.
create or replace function private.can_write_catalog_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    array_length(string_to_array(p_name, '/'), 1) = 3
    and case split_part(p_name, '/', 1)
      when 'categories' then private.has_permission('catalog.write')
      when 'products' then private.has_permission('catalog.write')
      when 'villas' then private.has_permission('villas.write')
      else false
    end;
$$;

revoke all on function private.can_write_catalog_object(text) from public, anon, authenticated;
grant execute on function private.can_write_catalog_object(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Políticas en storage.objects (solo para el bucket catalog)
-- ---------------------------------------------------------------------------

-- La lectura pública la resuelve el bucket público (URL pública). Los
-- administradores también pueden listar objetos del bucket desde la API.
create policy catalog_objects_admin_read
on storage.objects
for select
to authenticated
using (
  bucket_id = 'catalog'
  and (select private.has_permission('catalog.read'))
);

create policy catalog_objects_admin_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'catalog'
  and private.can_write_catalog_object(name)
);

create policy catalog_objects_admin_update
on storage.objects
for update
to authenticated
using (
  bucket_id = 'catalog'
  and private.can_write_catalog_object(name)
)
with check (
  bucket_id = 'catalog'
  and private.can_write_catalog_object(name)
);

create policy catalog_objects_admin_delete
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'catalog'
  and private.can_write_catalog_object(name)
);

commit;
