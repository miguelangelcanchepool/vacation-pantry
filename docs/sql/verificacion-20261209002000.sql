-- Vacation Pantry | Verificación posterior a la migración 20261209002000_fiscal_module.sql
--
-- SOLO LECTURA: únicamente consultas SELECT. No modifica nada.
-- Ejecutar en Supabase → SQL Editor justo después de `npx supabase db push --remote`.
-- Cada fila muestra `ok = true` si la comprobación pasa. Cualquier `false` → detenerse
-- y seguir la sección "Recuperación" de docs/PUBLICACION.md (no improvisar arreglos).
--
-- Valores esperados en producción (estado al 8 dic 2026): 5 perfiles DEMO + 4 base = 9 perfiles,
-- 1 producto, 4 pedidos de prueba. Si esos números cambiaron antes de migrar, ajustar
-- las columnas "esperado" con los conteos tomados en el paso de comprobación previa.

select * from (
  select 1 as n, 'Migración registrada' as comprobacion,
         exists (select 1 from supabase_migrations.schema_migrations where version = '20261209002000') as ok,
         'versión 20261209002000' as esperado
  union all
  select 2, 'Perfiles base creados (IVA16, IVA0, IVA_EXENTO, ENTREGA_IVA16)',
         (select count(*) from public.tax_profiles where code in ('IVA16', 'IVA0', 'IVA_EXENTO', 'ENTREGA_IVA16')) = 4, '4'
  union all
  select 3, 'Un solo perfil predeterminado y es IVA16',
         (select string_agg(code, ',') from public.tax_profiles where is_default_for_new_products) = 'IVA16', 'IVA16'
  union all
  select 4, 'Todos los perfiles tienen tasa vigente hoy',
         not exists (select 1 from public.tax_profile_current_rates where rate_id is null), 'ninguno sin tasa'
  union all
  select 5, 'Ningún perfil base está validado todavía (lo hace el contador)',
         not exists (select 1 from public.tax_profiles where code in ('IVA16', 'IVA0', 'IVA_EXENTO', 'ENTREGA_IVA16') and validated_at is not null), 'sin validar'
  union all
  select 6, 'Ningún producto cambió de perfil (siguen en su perfil anterior)',
         not exists (select 1 from public.products p join public.tax_profiles t on t.id = p.tax_profile_id
                     where t.code in ('IVA16', 'IVA0', 'IVA_EXENTO', 'ENTREGA_IVA16')), 'ninguno en perfiles base'
  union all
  select 7, 'Productos en revisión fiscal pendiente',
         not exists (select 1 from public.products where tax_review_status <> 'pending'), 'todos pending'
  union all
  select 8, 'Pedidos anteriores intactos (sin fotografía fiscal nueva)',
         not exists (select 1 from public.orders where tax_base_cents is not null and placed_at < (
           select min(created_at) from public.tax_profile_rates where legal_basis like 'LIVA%')), 'sin cambios'
  union all
  select 9, 'Catálogo público: solo productos que se pueden vender',
         (select count(*) from public.public_catalog_products)
           = (select count(*) from public.products p where p.deleted_at is null and p.is_active
                and p.availability <> 'discontinued' and private.category_is_visible(p.category_id)
                and private.product_tax_ready(p.id)), 'iguales (hoy 0: producto con perfil DEMO)'
  union all
  select 10, 'anon NO lee tasas ni conceptos fiscales',
         not has_table_privilege('anon', 'public.tax_profile_rates', 'select')
         and not has_table_privilege('anon', 'public.order_tax_lines', 'select')
         and not has_table_privilege('anon', 'public.tax_profile_current_rates', 'select'), 'sin acceso'
  union all
  select 11, 'anon lee el catálogo y evalúa product_tax_ready',
         has_table_privilege('anon', 'public.public_catalog_products', 'select')
         and has_function_privilege('anon', 'private.product_tax_ready(uuid)', 'execute'), 'con acceso'
  union all
  select 12, 'anon NO ejecuta funciones internas nuevas',
         not has_function_privilege('anon', 'private.create_order(jsonb)', 'execute')
         and not has_function_privilege('anon', 'private.split_line_taxes(bigint,numeric,numeric,numeric)', 'execute')
         and not has_function_privilege('anon', 'private.store_today()', 'execute'), 'sin acceso'
  union all
  select 13, 'RLS activo en tax_profile_rates',
         (select relrowsecurity from pg_class where oid = 'public.tax_profile_rates'::regclass), 'true'
  union all
  select 14, 'Funciones SECURITY DEFINER con search_path fijo',
         not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                     where n.nspname in ('public', 'private') and p.prosecdef
                       and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')), 'todas'
  union all
  select 15, 'create_order con bloqueo por llave de idempotencia',
         pg_get_functiondef('private.create_order(jsonb)'::regprocedure) like '%pg_advisory_xact_lock%', 'presente'
) v order by n;

-- Conteos de referencia (comparar con los de la comprobación previa).
select (select count(*) from public.tax_profiles) as perfiles,
       (select count(*) from public.tax_profile_rates) as versiones_de_tasa,
       (select count(*) from public.products) as productos,
       (select count(*) from public.orders) as pedidos,
       (select count(*) from public.order_items) as lineas,
       (select count(*) from public.public_catalog_products) as productos_visibles;
