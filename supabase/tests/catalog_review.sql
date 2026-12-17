-- ===========================================================================
-- Pruebas de 20261210002200_catalog_review (borradores, aprobación y
-- publicación de productos). SOLO BASE LOCAL. Requiere un perfil fiscal
-- predeterminado activo y una categoría visible (datos locales de prueba).
-- Todo en una transacción que termina en ROLLBACK. "set local role
-- authenticated" + claims del JWT reproduce exactamente una llamada directa a
-- la API (PostgREST) con la sesión de cada rol.
-- ===========================================================================

begin;

create function pg_temp.login(p_user uuid, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;

create function pg_temp.anon() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"anon"}', true);
$$;

create function pg_temp.expect_error(p_sql text, p_match text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm ilike '%' || p_match || '%' then return; end if;
    raise exception 'FALLO: esperaba "%" y fue "%" en: %', p_match, sqlerrm, p_sql;
  end;
  raise exception 'FALLO: esperaba error "%" en: %', p_match, p_sql;
end;
$$;

create function pg_temp.check(p_ok boolean, p_what text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'FALLO: %', p_what; end if;
end;
$$;

grant execute on all functions in schema pg_temp to authenticated, anon;

-- Datos de prueba -------------------------------------------------------------

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000001a1', 'owner.cat@example.com'),
  ('00000000-0000-4000-8000-0000000001b1', 'admin.cat@example.com'),
  ('00000000-0000-4000-8000-0000000001c1', 'encargado.cat@example.com'),
  ('00000000-0000-4000-8000-0000000001d1', 'operador.cat@example.com');
insert into public.admin_users (id, full_name, email) values
  ('00000000-0000-4000-8000-0000000001a1', 'Owner Cat', 'owner.cat@example.com'),
  ('00000000-0000-4000-8000-0000000001b1', 'Admin Cat', 'admin.cat@example.com'),
  ('00000000-0000-4000-8000-0000000001c1', 'Encargado Cat', 'encargado.cat@example.com'),
  ('00000000-0000-4000-8000-0000000001d1', 'Operador Cat', 'operador.cat@example.com');
insert into public.user_roles (user_id, role_code) values
  ('00000000-0000-4000-8000-0000000001a1', 'owner'),
  ('00000000-0000-4000-8000-0000000001b1', 'admin'),
  ('00000000-0000-4000-8000-0000000001c1', 'manager'),
  ('00000000-0000-4000-8000-0000000001d1', 'operator');

create temp table t_ctx as
select
  (select id from public.categories where deleted_at is null and is_active and private.category_is_visible(id) limit 1) as category_id,
  (select id from public.tax_profiles where is_default_for_new_products and is_active limit 1) as default_tax,
  (select id from public.tax_profiles where is_active and not is_default_for_new_products limit 1) as other_tax,
  (select md5(string_agg(t::text, ',' order by t.id)) from public.order_items t) as items_hash;
grant select on t_ctx to authenticated, anon;

-- Columnas mínimas de un producto (sin precio ni perfil fiscal).
create function pg_temp.draft_sql(p_slug text, p_extra text default '') returns text language sql as $$
  select format(
    'insert into public.products (category_id, slug, name_es, name_en, unit_label_es, unit_label_en%s) values (%L, %L, %L, %L, %L, %L%s)',
    case when p_extra = '' then '' else ', ' || split_part(p_extra, '=', 1) end,
    (select category_id from t_ctx), p_slug, 'Prueba ' || p_slug, 'Test ' || p_slug, '1 pieza', '1 piece',
    case when p_extra = '' then '' else ', ' || split_part(p_extra, '=', 2) end);
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;

select pg_temp.check((select category_id is not null and default_tax is not null from t_ctx), 'datos locales: categoría visible y perfil fiscal predeterminado');

-- 1. Permisos de cada rol -----------------------------------------------------

select pg_temp.check(exists (select 1 from public.permissions where code = 'catalog.publish'), 'existe catalog.publish');
select pg_temp.check(exists (select 1 from public.role_permissions where role_code = 'owner' and permission_code = 'catalog.publish'), 'el Owner publica');
select pg_temp.check(not exists (select 1 from public.role_permissions where role_code in ('admin', 'manager', 'operator') and permission_code in ('catalog.publish', 'prices.write')),
  'Administrador, Encargado y Operador sin precios ni publicación por defecto');
select pg_temp.check(exists (select 1 from public.role_permissions where role_code = 'manager' and permission_code = 'catalog.write'), 'el Encargado edita catálogo');

-- 2. Encargado: crear ---------------------------------------------------------

select pg_temp.login('00000000-0000-4000-8000-0000000001c1', 'aal2');
set local role authenticated;
-- No asigna precio, precio de comparación ni perfil fiscal.
select pg_temp.expect_error(pg_temp.draft_sql('enc-con-precio', 'price_cents=4500'), 'prices_forbidden');
select pg_temp.expect_error(pg_temp.draft_sql('enc-con-comparacion', 'compare_at_price_cents=9900'), 'prices_forbidden');
select pg_temp.expect_error(format('%s', pg_temp.draft_sql('enc-con-perfil', 'tax_profile_id=' || quote_literal((select default_tax from t_ctx)))), 'prices_forbidden');
-- No publica ni crea productos activos.
select pg_temp.expect_error(pg_temp.draft_sql('enc-publicado', 'publication_status=''published'''), 'publish_forbidden');
select pg_temp.expect_error(pg_temp.draft_sql('enc-activo', 'is_active=true'), 'products_unpublished_inactive_ck');
-- Borrador sin precio: sí.
reset role;
-- is_active tiene default true: el portal lo envía en false para borradores.
select pg_temp.login('00000000-0000-4000-8000-0000000001c1', 'aal2');
set local role authenticated;
do $$ begin execute pg_temp.draft_sql('enc-borrador', 'is_active=false'); end $$;
do $$ begin execute pg_temp.draft_sql('enc-pendiente', 'is_active=false'); end $$;
reset role;

select pg_temp.check((select publication_status = 'draft' and price_cents is null and not is_active
                             and created_by = '00000000-0000-4000-8000-0000000001c1'
                             and tax_profile_id = (select default_tax from t_ctx)
                      from public.products where slug = 'enc-borrador'),
  'borrador: sin precio, inactivo, autor registrado y perfil fiscal predeterminado');

-- 3. Encargado: editar su borrador -------------------------------------------

select pg_temp.login('00000000-0000-4000-8000-0000000001c1', 'aal2');
set local role authenticated;
update public.products set name_es = 'Nombre editado', description_es = 'Descripción', brand = 'Marca', availability = 'unavailable', max_per_order = 3
where slug = 'enc-borrador';
select pg_temp.expect_error($$update public.products set price_cents = 1000 where slug = 'enc-borrador'$$, 'prices.write');
select pg_temp.expect_error(format('update public.products set tax_profile_id = %L where slug = %L', (select other_tax from t_ctx), 'enc-borrador'), 'prices.write');
-- Enviar a aprobación: sí. Publicar o activar: no.
update public.products set publication_status = 'pending_review' where slug = 'enc-pendiente';
select pg_temp.expect_error($$update public.products set publication_status = 'published' where slug = 'enc-pendiente'$$, 'publish_forbidden');
select pg_temp.expect_error($$update public.products set is_active = true where slug = 'enc-pendiente'$$, 'products_unpublished_inactive_ck');
-- Las columnas de seguimiento no se pueden falsificar.
update public.products set published_by = '00000000-0000-4000-8000-0000000001c1', published_at = now(),
  created_by = '00000000-0000-4000-8000-0000000001a1' where slug = 'enc-borrador';
-- Archivar: no.
select pg_temp.expect_error($$update public.products set deleted_at = now() where slug = 'enc-borrador'$$, 'publish_forbidden');
reset role;

select pg_temp.check((select name_es = 'Nombre editado' and availability = 'unavailable' from public.products where slug = 'enc-borrador'), 'el Encargado edita datos generales');
select pg_temp.check((select published_by is null and published_at is null and created_by = '00000000-0000-4000-8000-0000000001c1' from public.products where slug = 'enc-borrador'),
  'columnas de seguimiento intactas');
select pg_temp.check((select publication_status = 'pending_review' and submitted_by = '00000000-0000-4000-8000-0000000001c1' and submitted_at is not null from public.products where slug = 'enc-pendiente'),
  'pendiente de aprobación registrado');

-- 4. La tienda no muestra borradores ----------------------------------------

select pg_temp.anon();
set local role anon;
select pg_temp.check(not exists (select 1 from public.products where slug in ('enc-borrador', 'enc-pendiente')), 'anon: borradores ocultos (tabla)');
select pg_temp.check(not exists (select 1 from public.public_catalog_products where slug in ('enc-borrador', 'enc-pendiente')), 'anon: borradores ocultos (vista)');
reset role;

-- 5. Owner: revisar, poner precio y publicar ---------------------------------

select pg_temp.login('00000000-0000-4000-8000-0000000001a1', 'aal2');
set local role authenticated;
-- Sin precio no se publica.
select pg_temp.expect_error($$update public.products set publication_status = 'published', is_active = true where slug = 'enc-pendiente'$$, 'products_published_price_ck');
update public.products set price_cents = 4500 where slug = 'enc-pendiente';
update public.products set publication_status = 'published', is_active = true where slug = 'enc-pendiente';
-- El Owner sí puede crear un producto ya publicado con precio.
do $$ begin execute pg_temp.draft_sql('owner-publicado', 'price_cents=3000') ; end $$;
reset role;
select pg_temp.check((select publication_status = 'draft' from public.products where slug = 'owner-publicado'), 'por defecto se crea en borrador');
select pg_temp.login('00000000-0000-4000-8000-0000000001a1', 'aal2');
set local role authenticated;
update public.products set publication_status = 'published', is_active = true where slug = 'owner-publicado';
reset role;

select pg_temp.check((select publication_status = 'published' and is_active and published_by = '00000000-0000-4000-8000-0000000001a1' and published_at is not null
                      from public.products where slug = 'enc-pendiente'),
  'publicado por el Owner');

select pg_temp.anon();
set local role anon;
select pg_temp.check(exists (select 1 from public.public_catalog_products where slug = 'enc-pendiente'), 'anon: publicado visible');
reset role;

-- 6. Encargado: productos publicados -----------------------------------------

select pg_temp.login('00000000-0000-4000-8000-0000000001c1', 'aal2');
set local role authenticated;
update public.products set name_es = 'Publicado editado', availability = 'unavailable' where slug = 'enc-pendiente';
update public.products set availability = 'available' where slug = 'enc-pendiente';
update public.products set is_active = false where slug = 'enc-pendiente';
update public.products set is_active = true where slug = 'enc-pendiente';
select pg_temp.expect_error($$update public.products set price_cents = 1 where slug = 'enc-pendiente'$$, 'prices.write');
select pg_temp.expect_error($$update public.products set price_cents = null where slug = 'enc-pendiente'$$, 'prices.write');
select pg_temp.expect_error($$update public.products set compare_at_price_cents = 99999 where slug = 'enc-pendiente'$$, 'prices.write');
select pg_temp.expect_error(format('update public.products set tax_profile_id = %L where slug = %L', (select other_tax from t_ctx), 'enc-pendiente'), 'prices.write');
select pg_temp.expect_error($$update public.products set publication_status = 'draft' where slug = 'enc-pendiente'$$, 'product_published');
select pg_temp.expect_error($$update public.products set deleted_at = now() where slug = 'enc-pendiente'$$, 'publish_forbidden');
-- Desactivar no borra: el producto sigue existiendo.
update public.products set is_active = false where slug = 'enc-pendiente';
reset role;

select pg_temp.check((select price_cents = 4500 and not is_active and deleted_at is null and publication_status = 'published' from public.products where slug = 'enc-pendiente'),
  'precio intacto; desactivado sin borrar');
select pg_temp.anon();
set local role anon;
select pg_temp.check(not exists (select 1 from public.public_catalog_products where slug = 'enc-pendiente'), 'anon: desactivado oculto');
reset role;

-- Ningún precio publicado puede quedar vacío, ni con permiso.
select pg_temp.login('00000000-0000-4000-8000-0000000001a1', 'aal2');
set local role authenticated;
select pg_temp.expect_error($$update public.products set price_cents = null where slug = 'enc-pendiente'$$, 'products_published_price_ck');
reset role;

-- 7. Administrador: solo con concesión expresa del Owner ---------------------

select pg_temp.login('00000000-0000-4000-8000-0000000001b1', 'aal2');
set local role authenticated;
select pg_temp.expect_error($$update public.products set price_cents = 2000 where slug = 'enc-borrador'$$, 'prices.write');
select pg_temp.expect_error($$update public.products set publication_status = 'published' where slug = 'enc-borrador'$$, 'publish_forbidden');
reset role;

select pg_temp.login('00000000-0000-4000-8000-0000000001a1', 'aal2');
set local role authenticated;
select public.admin_set_admin_permission('prices.write', true);
select public.admin_set_admin_permission('catalog.publish', true);
reset role;

select pg_temp.login('00000000-0000-4000-8000-0000000001b1', 'aal2');
set local role authenticated;
update public.products set price_cents = 2000 where slug = 'enc-borrador';
update public.products set publication_status = 'published', is_active = true, availability = 'available' where slug = 'enc-borrador';
reset role;
select pg_temp.check((select published_by = '00000000-0000-4000-8000-0000000001b1' from public.products where slug = 'enc-borrador'), 'Administrador con permiso concedido publica');

-- El Owner puede retirarlos; catalog.publish no se puede dar a otros roles por la API.
select pg_temp.login('00000000-0000-4000-8000-0000000001a1', 'aal2');
set local role authenticated;
select public.admin_set_admin_permission('catalog.publish', false);
select pg_temp.expect_error($$insert into public.role_permissions (role_code, permission_code) values ('manager', 'catalog.publish')$$, 'permission denied');
reset role;

-- 8. Operador y cuentas inactivas: sin escritura en catálogo -----------------

select pg_temp.login('00000000-0000-4000-8000-0000000001d1', 'aal2');
set local role authenticated;
select pg_temp.expect_error(pg_temp.draft_sql('op-borrador', 'is_active=false'), 'row-level security');
update public.products set name_es = 'X' where slug = 'enc-borrador';
reset role;
select pg_temp.check((select name_es <> 'X' from public.products where slug = 'enc-borrador'), 'el Operador no edita productos');

update public.admin_users set is_active = false where id = '00000000-0000-4000-8000-0000000001c1';
select pg_temp.login('00000000-0000-4000-8000-0000000001c1', 'aal2');
set local role authenticated;
select pg_temp.expect_error(pg_temp.draft_sql('inactivo-borrador', 'is_active=false'), 'row-level security');
reset role;

-- Sin MFA (aal1) tampoco.
select pg_temp.login('00000000-0000-4000-8000-0000000001a1', 'aal1');
set local role authenticated;
select pg_temp.expect_error(pg_temp.draft_sql('aal1-borrador', 'is_active=false'), 'row-level security');
reset role;

-- 9. Pedidos existentes intactos ---------------------------------------------

update public.products set is_active = false where publication_status = 'published';
select pg_temp.check((select md5(string_agg(t::text, ',' order by t.id)) from public.order_items t) is not distinct from (select items_hash from t_ctx),
  'desactivar productos no altera pedidos');

-- 10. Auditoría ---------------------------------------------------------------

select pg_temp.check(exists (
  select 1 from private.audit_log
  where table_name = 'public.products' and actor_user_id = '00000000-0000-4000-8000-0000000001c1' and action = 'insert'),
  'la creación del Encargado queda auditada');
select pg_temp.check(exists (
  select 1 from private.audit_log
  where table_name = 'public.products' and actor_user_id = '00000000-0000-4000-8000-0000000001a1'
    and new_data ->> 'publication_status' = 'published' and old_data ->> 'publication_status' = 'pending_review'),
  'la publicación del Owner queda auditada');

select 'OK: catálogo con aprobación' as resultado;

rollback;
