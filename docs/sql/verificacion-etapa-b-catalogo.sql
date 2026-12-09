-- Vacation Pantry | Verificación de las migraciones 0700 (catálogo) y 0800 (Storage)
-- SOLO LECTURA. Ejecutar después del db push en el proyecto de desarrollo.
-- Cada fila debe mostrar ok = true.

with checks(check_name, ok) as (
  values
    -- Tablas y RLS
    ('tablas del catálogo creadas',
      (select count(*) = 5 from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
          and c.relname in ('categories', 'products', 'product_cost_estimates', 'product_images', 'product_highlights'))),
    ('RLS activado en las 5 tablas',
      (select bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname in ('categories', 'products', 'product_cost_estimates', 'product_images', 'product_highlights'))),
    ('enum product_availability',
      exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
        where n.nspname = 'public' and t.typname = 'product_availability')),

    -- Privilegios de anon
    ('anon no lee costos',
      not has_table_privilege('anon', 'public.product_cost_estimates', 'select')),
    ('anon no lee tax_profile_id',
      not has_column_privilege('anon', 'public.products', 'tax_profile_id', 'select')),
    ('anon lee price_cents',
      has_column_privilege('anon', 'public.products', 'price_cents', 'select')),
    ('anon no escribe products',
      not has_table_privilege('anon', 'public.products', 'insert')
      and not has_table_privilege('anon', 'public.products', 'update')
      and not has_table_privilege('anon', 'public.products', 'delete')),
    ('anon no escribe categories',
      not has_table_privilege('anon', 'public.categories', 'insert')
      and not has_table_privilege('anon', 'public.categories', 'update')
      and not has_table_privilege('anon', 'public.categories', 'delete')),

    -- Privilegios de authenticated (el detalle lo decide RLS)
    ('authenticated sin DELETE en categories/products',
      not has_table_privilege('authenticated', 'public.categories', 'delete')
      and not has_table_privilege('authenticated', 'public.products', 'delete')),
    ('authenticated con DELETE en product_images',
      has_table_privilege('authenticated', 'public.product_images', 'delete')),

    -- Vista pública
    ('vista con security_invoker',
      exists (select 1 from pg_class where oid = 'public.public_catalog_products'::regclass
        and 'security_invoker=true' = any (reloptions))),
    ('vista de solo lectura para anon',
      has_table_privilege('anon', 'public.public_catalog_products', 'select')
      and not has_table_privilege('anon', 'public.public_catalog_products', 'insert')
      and not has_table_privilege('anon', 'public.public_catalog_products', 'update')),
    ('vista sin tax_profile_id',
      not exists (select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'public_catalog_products' and column_name = 'tax_profile_id')),

    -- Triggers
    ('trigger dos niveles en categories',
      exists (select 1 from pg_trigger where tgname = 'categories_check_parent' and not tgisinternal)),
    ('trigger prices.write en products',
      exists (select 1 from pg_trigger where tgname = 'products_guard_prices' and not tgisinternal)),
    ('auditoría en las 5 tablas',
      (select count(*) = 5 from pg_trigger where not tgisinternal and tgname in (
        'audit_categories', 'audit_products', 'audit_product_cost_estimates', 'audit_product_images', 'audit_product_highlights'))),

    -- Sin políticas DELETE en categories/products
    ('sin políticas DELETE en categories/products',
      not exists (select 1 from pg_policies where schemaname = 'public'
        and tablename in ('categories', 'products') and cmd = 'DELETE')),

    -- Storage
    ('bucket catalog público, 5 MB, 4 formatos',
      exists (select 1 from storage.buckets where id = 'catalog' and public
        and file_size_limit = 5242880
        and allowed_mime_types @> array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
        and array_length(allowed_mime_types, 1) = 4)),
    ('4 políticas del bucket catalog',
      (select count(*) = 4 from pg_policies where schemaname = 'storage' and tablename = 'objects'
        and policyname like 'catalog_objects_admin_%')),

    -- Catálogo vacío tras la migración (sin datos precargados)
    ('catálogo sin datos precargados',
      (select count(*) = 0 from public.products) and (select count(*) = 0 from public.categories))
)
select check_name, ok from checks order by ok, check_name;
