-- ===========================================================================
-- Pruebas del módulo Usuarios (20261210002100). SOLO BASE LOCAL.
--   npx supabase db query -f supabase/tests/users_module.sql
-- Todo ocurre dentro de una transacción que termina en ROLLBACK: no deja
-- datos. Cualquier regla incumplida aborta con "FALLO: ...".
-- ===========================================================================

begin;

-- Ayudantes --------------------------------------------------------------------

create function pg_temp.login(p_user uuid, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;

create function pg_temp.as_service() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"service_role"}', true);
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

grant execute on all functions in schema pg_temp to authenticated, service_role;
create temp table t_tokens (name text primary key, token text);
grant all on t_tokens to authenticated, service_role;

-- Datos de prueba (como postgres, sin JWT: canal de alta inicial) -----------

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'owner.test@example.com'),
  ('00000000-0000-4000-8000-0000000000a2', 'owner2.test@example.com'),
  ('00000000-0000-4000-8000-0000000000b1', 'admin.test@example.com'),
  ('00000000-0000-4000-8000-0000000000c1', 'encargado.test@example.com'),
  ('00000000-0000-4000-8000-0000000000d1', 'operador.test@example.com');
insert into public.admin_users (id, full_name, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'Owner Prueba', 'owner.test@example.com'),
  ('00000000-0000-4000-8000-0000000000a2', 'Owner Dos', 'owner2.test@example.com'),
  ('00000000-0000-4000-8000-0000000000b1', 'Admin Prueba', 'admin.test@example.com'),
  ('00000000-0000-4000-8000-0000000000c1', 'Encargado Prueba', 'encargado.test@example.com'),
  ('00000000-0000-4000-8000-0000000000d1', 'Operador Prueba', 'operador.test@example.com');
insert into public.user_roles (user_id, role_code) values
  ('00000000-0000-4000-8000-0000000000a1', 'owner'),
  ('00000000-0000-4000-8000-0000000000a2', 'owner'),
  ('00000000-0000-4000-8000-0000000000b1', 'admin'),
  ('00000000-0000-4000-8000-0000000000c1', 'manager'),
  ('00000000-0000-4000-8000-0000000000d1', 'operator');

-- 1. Permisos de los roles nuevos ---------------------------------------------

select pg_temp.check(
  (select array_agg(permission_code order by permission_code) from public.role_permissions where role_code = 'manager')
  = array['catalog.read','catalog.write','orders.create','orders.deliver','orders.operate','orders.read','payments.read'],
  'permisos del Encargado');
select pg_temp.check(
  (select array_agg(permission_code order by permission_code) from public.role_permissions where role_code = 'operator')
  = array['catalog.read','orders.deliver','orders.operate','orders.read','payments.read'],
  'permisos del Operador');
select pg_temp.check(not exists (select 1 from public.role_permissions where permission_code = 'users.manage' and role_code <> 'owner'),
  'users.manage solo para owner');

-- 2. Solo el Owner con MFA administra usuarios ---------------------------------

select pg_temp.login('00000000-0000-4000-8000-0000000000a1', 'aal1');
set local role authenticated;
select pg_temp.expect_error($$select public.admin_invite_user('X', 'x@example.com', 'operator')$$, 'permission_denied');
reset role;

-- Admin, Encargado y Operador (con MFA) no pueden nada del módulo.
select pg_temp.login('00000000-0000-4000-8000-0000000000b1', 'aal2');
set local role authenticated;
select pg_temp.expect_error($$select public.admin_invite_user('X', 'x@example.com', 'operator')$$, 'permission_denied');
select pg_temp.expect_error($$select public.admin_set_user_role('00000000-0000-4000-8000-0000000000d1', 'admin')$$, 'permission_denied');
select pg_temp.expect_error($$select public.admin_set_user_active('00000000-0000-4000-8000-0000000000d1', false)$$, 'permission_denied');
select pg_temp.expect_error($$select public.admin_reset_user_access('00000000-0000-4000-8000-0000000000d1')$$, 'permission_denied');
select pg_temp.expect_error($$select public.admin_set_admin_permission('refunds.create', true)$$, 'permission_denied');
-- Escritura directa: sin permisos SQL.
select pg_temp.expect_error($$update public.user_roles set role_code = 'owner' where user_id = '00000000-0000-4000-8000-0000000000b1'$$, 'permission denied');
select pg_temp.expect_error($$insert into public.user_roles (user_id, role_code) values ('00000000-0000-4000-8000-0000000000b1', 'owner')$$, 'permission denied');
select pg_temp.expect_error($$update public.admin_users set is_active = true$$, 'permission denied');
select pg_temp.expect_error($$insert into public.role_permissions values ('admin', 'users.manage')$$, 'permission denied');
select pg_temp.expect_error($$select public.store_access_link_lookup(repeat('a', 64))$$, 'permission denied');
select pg_temp.check((select count(*) from public.access_links) = 0, 'el Admin no ve enlaces');
select pg_temp.check((select count(*) from public.admin_users) = 1, 'el Admin solo ve su perfil');
reset role;

select pg_temp.login('00000000-0000-4000-8000-0000000000d1', 'aal2');
set local role authenticated;
select pg_temp.expect_error($$select public.admin_set_user_role('00000000-0000-4000-8000-0000000000d1', 'admin')$$, 'permission_denied');
select pg_temp.check(private.has_permission('orders.read'), 'el Operador lee pedidos');
select pg_temp.check(not private.has_permission('catalog.write'), 'el Operador no edita catálogo');
select pg_temp.check(not private.has_permission('orders.cancel'), 'el Operador no cancela pedidos');
reset role;

select pg_temp.login('00000000-0000-4000-8000-0000000000c1', 'aal2');
set local role authenticated;
select pg_temp.check(private.has_permission('catalog.write'), 'el Encargado edita catálogo');
select pg_temp.check(not private.has_permission('prices.write'), 'el Encargado no cambia precios');
select pg_temp.check(not private.has_permission('payments.verify'), 'el Encargado no verifica pagos');
reset role;

-- 3. Owner: roles, Owner protegido, acciones sobre sí mismo --------------------

select pg_temp.login('00000000-0000-4000-8000-0000000000a1', 'aal2');
set local role authenticated;
select pg_temp.expect_error($$select public.admin_invite_user('Nuevo', 'nuevo@example.com', 'owner')$$, 'role_not_assignable');
select pg_temp.expect_error($$select public.admin_set_user_role('00000000-0000-4000-8000-0000000000d1', 'owner')$$, 'role_not_assignable');
select pg_temp.expect_error($$select public.admin_set_user_role('00000000-0000-4000-8000-0000000000a1', 'admin')$$, 'self_action_forbidden');
select pg_temp.expect_error($$select public.admin_set_user_active('00000000-0000-4000-8000-0000000000a1', false)$$, 'self_action_forbidden');
select pg_temp.expect_error($$select public.admin_set_user_active('00000000-0000-4000-8000-0000000000a2', false)$$, 'owner_protected');
select pg_temp.expect_error($$select public.admin_set_user_role('00000000-0000-4000-8000-0000000000a2', 'admin')$$, 'owner_protected');
select pg_temp.expect_error($$select public.admin_reset_user_access('00000000-0000-4000-8000-0000000000a2')$$, 'owner_protected');
select pg_temp.expect_error($$select public.admin_invite_user('Repetido', 'admin.test@example.com', 'operator')$$, 'email_in_use');
select public.admin_set_user_role('00000000-0000-4000-8000-0000000000d1', 'manager');
reset role;
select pg_temp.check((select role_code from public.user_roles where user_id = '00000000-0000-4000-8000-0000000000d1') = 'manager', 'cambio de rol aplicado');
select pg_temp.check((select granted_by from public.user_roles where user_id = '00000000-0000-4000-8000-0000000000d1') = '00000000-0000-4000-8000-0000000000a1', 'granted_by = Owner');

-- 4. Nadie se convierte en Owner por la API, ni con la llave secreta ----------

select pg_temp.as_service();
set local role service_role;
select pg_temp.expect_error($$update public.user_roles set role_code = 'owner' where user_id = '00000000-0000-4000-8000-0000000000b1'$$, 'owner_role_locked');
select pg_temp.expect_error($$insert into public.role_permissions values ('manager', 'users.manage')$$, 'permission_reserved');
select pg_temp.expect_error($$insert into public.role_permissions values ('operator', 'orders.cancel')$$, 'role_not_configurable');
reset role;
select set_config('request.jwt.claims', '', true);
select pg_temp.expect_error($$insert into public.role_permissions values ('admin', 'users.manage')$$, 'permission_reserved');

-- 5. Permisos configurables del Administrador ----------------------------------

select pg_temp.login('00000000-0000-4000-8000-0000000000a1', 'aal2');
set local role authenticated;
select pg_temp.expect_error($$select public.admin_set_admin_permission('users.manage', true)$$, 'permission_reserved');
select pg_temp.expect_error($$select public.admin_set_admin_permission('catalog.read', false)$$, 'permission_required');
select public.admin_set_admin_permission('refunds.create', false);
reset role;
select pg_temp.login('00000000-0000-4000-8000-0000000000b1', 'aal2');
set local role authenticated;
select pg_temp.check(not private.has_permission('refunds.create'), 'el Admin pierde refunds.create al instante');
select pg_temp.check(private.has_permission('orders.cancel'), 'el Admin conserva sus otros permisos');
reset role;
select pg_temp.login('00000000-0000-4000-8000-0000000000a1', 'aal2');
set local role authenticated;
select public.admin_set_admin_permission('refunds.create', true);
reset role;

-- 6. Invitación: un solo uso, vencimiento, revocación -------------------------

select pg_temp.login('00000000-0000-4000-8000-0000000000a1', 'aal2');
set local role authenticated;
insert into t_tokens select 'inv', (public.admin_invite_user('Nueva Persona', 'Nueva.Persona@Example.com', 'operator')) ->> 'token';
insert into t_tokens select 'inv_old', (public.admin_invite_user('Otra', 'otra@example.com', 'operator')) ->> 'token';
insert into t_tokens select 'inv_new', (public.admin_invite_user('Otra', 'otra@example.com', 'manager')) ->> 'token';
select pg_temp.check((select count(*) from public.access_links where email in ('nueva.persona@example.com', 'otra@example.com')) = 3, 'el Owner ve los enlaces');
select pg_temp.expect_error($$select token_hash from public.access_links$$, 'permission denied');
reset role;

select pg_temp.check((select length(token) from t_tokens where name = 'inv') = 64, 'token de 256 bits');
select pg_temp.check(not exists (select 1 from public.access_links l join t_tokens t on l.token_hash = t.token), 'solo se guarda el hash');
select pg_temp.check((select expires_at - created_at from public.access_links where email = 'nueva.persona@example.com') = interval '48 hours', 'vence en 48 h');
select pg_temp.check((select revoked_at is not null from public.access_links where role_code = 'operator' and email = 'otra@example.com'), 'la invitación anterior queda revocada');

select pg_temp.as_service();
set local role service_role;
select pg_temp.expect_error(format('select public.store_access_link_lookup(%L)', (select token from t_tokens where name = 'inv_old')), 'link_invalid');
select pg_temp.check((public.store_access_link_lookup((select token from t_tokens where name = 'inv')) ->> 'role_code') = 'operator', 'lookup de invitación');
select pg_temp.expect_error($$select public.store_access_link_lookup('no-es-un-token')$$, 'link_invalid');
reset role;

-- Una sola invitación abierta por correo (índice), aunque se intente directo.
select pg_temp.expect_error($$insert into public.access_links (kind, token_hash, email, full_name, role_code, expires_at, created_by)
  values ('invitation', repeat('b', 64), 'nueva.persona@example.com', 'X', 'operator', now() + interval '1 day', '00000000-0000-4000-8000-0000000000a1')$$, 'access_links_one_open_invitation');

-- Registro del envío por correo: solo el Owner y sin contenido.
select pg_temp.login('00000000-0000-4000-8000-0000000000b1', 'aal2');
set local role authenticated;
select pg_temp.expect_error(format('select public.admin_record_link_email(%L, true)', (select id from public.access_links where email = 'nueva.persona@example.com' limit 1)), 'permission_denied');
reset role;
select pg_temp.login('00000000-0000-4000-8000-0000000000a1', 'aal2');
set local role authenticated;
select public.admin_record_link_email((select id from public.access_links where email = 'nueva.persona@example.com'), true);
select public.admin_record_link_email((select id from public.access_links where email = 'otra@example.com' and revoked_at is null), false, 'auth_failed');
select pg_temp.expect_error(format('select public.admin_record_link_email(%L, false, %L)', (select id from public.access_links where email = 'otra@example.com' and revoked_at is null), 'Texto <libre>'), 'invalid_value');
reset role;
select pg_temp.check((select emailed_at is not null and email_error is null from public.access_links where email = 'nueva.persona@example.com'), 'envío registrado');
select pg_temp.check((select emailed_at is null and email_error = 'auth_failed' from public.access_links where email = 'otra@example.com' and revoked_at is null), 'error de envío registrado');

-- Paso 1: claim marca el enlace como usado; paso 2: attach asocia la cuenta.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000e1', 'nueva.persona@example.com');
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000e2', 'intrusa@example.com');
select pg_temp.as_service();
set local role service_role;
insert into t_tokens select 'inv_link', public.store_access_link_claim((select token from t_tokens where name = 'inv')) ->> 'link_id';
-- Segundo uso: rechazado.
select pg_temp.expect_error(format('select public.store_access_link_claim(%L)', (select token from t_tokens where name = 'inv')), 'link_invalid');
select pg_temp.expect_error(format('select public.store_access_link_lookup(%L)', (select token from t_tokens where name = 'inv')), 'link_invalid');
-- No se puede asociar a una cuenta con otro correo.
select pg_temp.expect_error(format('select public.store_access_link_attach(%L, %L)', (select token from t_tokens where name = 'inv_link'), '00000000-0000-4000-8000-0000000000e2'), 'link_invalid');
select public.store_access_link_attach((select token from t_tokens where name = 'inv_link')::uuid, '00000000-0000-4000-8000-0000000000e1');
-- Repetir con la misma cuenta no hace nada; con otra, se rechaza.
select public.store_access_link_attach((select token from t_tokens where name = 'inv_link')::uuid, '00000000-0000-4000-8000-0000000000e1');
select pg_temp.expect_error(format('select public.store_access_link_attach(%L, %L)', (select token from t_tokens where name = 'inv_link'), '00000000-0000-4000-8000-0000000000e2'), 'link_invalid');
-- Las funciones del servidor no son del Owner ni de nadie con sesión.
reset role;
select pg_temp.login('00000000-0000-4000-8000-0000000000a1', 'aal2');
set local role authenticated;
select pg_temp.expect_error(format('select public.store_access_link_claim(%L)', repeat('c', 64)), 'permission denied');
select pg_temp.expect_error(format('select public.store_access_link_attach(%L, %L)', gen_random_uuid(), gen_random_uuid()), 'permission denied');
reset role;
select pg_temp.check((select accepted_user_id from public.access_links where email = 'nueva.persona@example.com') = '00000000-0000-4000-8000-0000000000e1', 'enlace asociado a la cuenta creada');
select pg_temp.check((select role_code from public.user_roles where user_id = '00000000-0000-4000-8000-0000000000e1') = 'operator', 'la cuenta invitada recibe el rol de la invitación');
select pg_temp.check((select granted_by from public.user_roles where user_id = '00000000-0000-4000-8000-0000000000e1') = '00000000-0000-4000-8000-0000000000a1', 'el rol lo concedió el Owner que invitó');

-- Vencida.
update public.access_links set created_at = now() - interval '3 days', expires_at = now() - interval '1 minute'
where email = 'otra@example.com' and revoked_at is null;
select pg_temp.as_service();
set local role service_role;
select pg_temp.expect_error(format('select public.store_access_link_lookup(%L)', (select token from t_tokens where name = 'inv_new')), 'link_invalid');
reset role;

-- Los enlaces no se borran.
select pg_temp.expect_error($$delete from public.access_links$$, 'access_links_append_only');

-- 7. Desactivar corta el acceso de inmediato -----------------------------------

insert into auth.sessions (id, user_id) values ('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-0000000000c1');
select pg_temp.login('00000000-0000-4000-8000-0000000000a1', 'aal2');
set local role authenticated;
insert into t_tokens select 'reset_c1', (public.admin_reset_user_access('00000000-0000-4000-8000-0000000000c1')) ->> 'token';
select public.admin_set_user_active('00000000-0000-4000-8000-0000000000c1', false);
select pg_temp.expect_error($$select public.admin_reset_user_access('00000000-0000-4000-8000-0000000000c1')$$, 'user_inactive');
reset role;
select pg_temp.check(not exists (select 1 from auth.sessions where user_id = '00000000-0000-4000-8000-0000000000c1'), 'sesiones cerradas al desactivar');
select pg_temp.check((select revoked_at is not null from public.access_links where user_id = '00000000-0000-4000-8000-0000000000c1'), 'enlaces pendientes revocados al desactivar');

select pg_temp.login('00000000-0000-4000-8000-0000000000c1', 'aal2');
set local role authenticated;
select pg_temp.check(not private.has_permission('catalog.read'), 'cuenta desactivada: sin permisos');
select pg_temp.check((select count(*) from public.admin_users) = 0, 'cuenta desactivada: no ve su perfil');
select pg_temp.check((select count(*) from public.orders) = 0, 'cuenta desactivada: no ve pedidos');
select pg_temp.expect_error($$select public.admin_set_user_active('00000000-0000-4000-8000-0000000000c1', true)$$, 'permission_denied');
reset role;

-- 8. Restablecer acceso: borra MFA y sesiones, un solo uso ---------------------

insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, friendly_name)
values ('00000000-0000-4000-8000-00000000f101', '00000000-0000-4000-8000-0000000000b1', 'totp', 'verified', now(), now(), 'prueba');
insert into auth.sessions (id, user_id) values ('00000000-0000-4000-8000-00000000f002', '00000000-0000-4000-8000-0000000000b1');
select pg_temp.login('00000000-0000-4000-8000-0000000000a1', 'aal2');
set local role authenticated;
insert into t_tokens select 'reset_b1', (public.admin_reset_user_access('00000000-0000-4000-8000-0000000000b1')) ->> 'token';
reset role;
select pg_temp.as_service();
set local role service_role;
select pg_temp.check((public.store_access_link_claim((select token from t_tokens where name = 'reset_b1'))) ->> 'user_id' = '00000000-0000-4000-8000-0000000000b1', 'uso del restablecimiento');
select pg_temp.expect_error(format('select public.store_access_link_claim(%L)', (select token from t_tokens where name = 'reset_b1')), 'link_invalid');
-- Un restablecimiento no sirve para asociar cuentas.
select pg_temp.expect_error(format('select public.store_access_link_attach(%L, %L)', (select id from public.access_links where kind = 'reset' and user_id = '00000000-0000-4000-8000-0000000000b1' and used_at is not null), '00000000-0000-4000-8000-0000000000b1'), 'link_invalid');
reset role;
select pg_temp.check(not exists (select 1 from auth.mfa_factors where user_id = '00000000-0000-4000-8000-0000000000b1'), 'MFA borrado');
select pg_temp.check(not exists (select 1 from auth.sessions where user_id = '00000000-0000-4000-8000-0000000000b1'), 'sesiones cerradas al restablecer');

-- 9. Límite: 20 enlaces por hora por Owner -----------------------------------

select pg_temp.login('00000000-0000-4000-8000-0000000000a2', 'aal2');
set local role authenticated;
do $$
begin
  for i in 1..20 loop
    perform public.admin_invite_user('Lote ' || i, 'lote' || i || '@example.com', 'operator');
  end loop;
end;
$$;
select pg_temp.expect_error($$select public.admin_invite_user('Lote 21', 'lote21@example.com', 'operator')$$, 'rate_limited');
reset role;

-- 10. Auditoría ----------------------------------------------------------------

select pg_temp.check(exists (
  select 1 from private.audit_log
  where table_name = 'public.admin_users' and record_id = '00000000-0000-4000-8000-0000000000c1'
    and actor_user_id = '00000000-0000-4000-8000-0000000000a1' and new_data ->> 'is_active' = 'false'),
  'la desactivación registra al Owner');
select pg_temp.check(exists (
  select 1 from private.audit_log
  where table_name = 'public.user_roles' and actor_user_id = '00000000-0000-4000-8000-0000000000a1'
    and record_id like '%00000000-0000-4000-8000-0000000000d1%'),
  'el cambio de rol registra al Owner');
select pg_temp.check(exists (
  select 1 from private.audit_log
  where table_name = 'public.role_permissions' and actor_user_id = '00000000-0000-4000-8000-0000000000a1'),
  'el cambio de permisos registra al Owner');
select pg_temp.check((select count(*) from private.audit_log where table_name = 'public.access_links' and action = 'insert' and actor_user_id = '00000000-0000-4000-8000-0000000000a1') >= 4,
  'cada enlace emitido registra al Owner');
select pg_temp.check(not exists (select 1 from private.audit_log where table_name = 'public.access_links' and (new_data ? 'token_hash' or old_data ? 'token_hash')),
  'la auditoría no guarda el hash');

select 'OK: módulo Usuarios' as resultado;

rollback;
