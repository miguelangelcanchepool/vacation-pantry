-- Vacation Pantry | Alta del primer Owner (proyecto de desarrollo mxszfrqowcvfjxiqrrrv)
--
-- NO EJECUTAR sin autorización expresa.
--
-- Requisitos previos (ver docs/supabase-fase-1.md, sección 3):
--   1. La Etapa A y la corrección 0500 están aplicadas y verificadas.
--   2. El usuario ya existe en Authentication -> Users, creado desde el panel
--      con "Auto Confirm User". La contraseña la define su titular en el panel;
--      este script no la lee ni la guarda.
--   3. Sustituir __CORREO_DEL_OWNER__ y __NOMBRE_COMPLETO__ (1 a 120
--      caracteres) en la PARTE 1. No se guardan en el repositorio.
--
-- Ejecutar en el SQL Editor (rol postgres). La PARTE 1 es una sola transacción:
-- si cualquier comprobación falla, no se guarda nada.

-- ===========================================================================
-- PARTE 1. Registro del perfil y del rol owner
-- ===========================================================================

begin;

-- Datos del alta.
select set_config('owner.email', '__CORREO_DEL_OWNER__', true);
select set_config('owner.full_name', '__NOMBRE_COMPLETO__', true);

-- Auditoría: el editor SQL no envía identidad. Con esta línea el alta queda
-- registrada con origen 'system' (carga inicial) y no como 'webhook'.
select set_config('request.jwt.claim.role', 'service_role', true);

do $$
declare
  v_email     text := current_setting('owner.email');
  v_full_name text := btrim(current_setting('owner.full_name'));
  v_user_id   uuid;
  v_confirmed timestamptz;
  v_count     int;
begin
  -- 1. Datos completos.
  if v_full_name = '' or v_full_name like '\_\_%' then
    raise exception 'Falta el nombre completo (sustituir __NOMBRE_COMPLETO__)';
  end if;
  if v_email = '' or v_email like '\_\_%' then
    raise exception 'Falta el correo (sustituir __CORREO_DEL_OWNER__)';
  end if;

  -- 2. Debe existir exactamente un usuario de Auth con ese correo.
  select count(*) into v_count
  from auth.users
  where lower(email) = lower(v_email);
  if v_count <> 1 then
    raise exception 'Se esperaba 1 usuario de Auth con ese correo; hay %', v_count;
  end if;

  select id, email_confirmed_at into v_user_id, v_confirmed
  from auth.users
  where lower(email) = lower(v_email);

  if v_confirmed is null then
    raise exception 'El correo del usuario no está confirmado';
  end if;

  -- 3. Es el PRIMER administrador: no debe existir ninguno.
  if exists (select 1 from public.admin_users)
     or exists (select 1 from public.user_roles) then
    raise exception 'Ya existen administradores; el alta inicial se cancela';
  end if;

  -- 4. Perfil y rol.
  insert into public.admin_users (id, full_name, email)
  select id, v_full_name, email
  from auth.users
  where id = v_user_id;

  insert into public.user_roles (user_id, role_code, granted_by)
  values (v_user_id, 'owner', null);

  -- 5. El rol owner tiene los 23 permisos del catálogo.
  select count(*) into v_count
  from public.role_permissions
  where role_code = 'owner';
  if v_count <> 23
     or v_count <> (select count(*) from public.permissions) then
    raise exception 'El rol owner tiene % permisos; se esperaban 23', v_count;
  end if;

  -- 6. Permisos efectivos: private.has_permission() como lo verá la app
  --    (misma función que usa RLS), simulando la sesión del nuevo Owner.
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_user_id, 'role', 'authenticated')::text, true);

  select count(*) into v_count
  from public.permissions p
  where private.has_permission(p.code);

  perform set_config('request.jwt.claims', '', true);

  if v_count <> 23 then
    raise exception 'has_permission() concede % permisos; se esperaban 23', v_count;
  end if;

  raise notice 'Owner registrado: % (%), 23 permisos efectivos', v_full_name, v_user_id;
end $$;

commit;

-- ===========================================================================
-- PARTE 2. Verificación (solo lectura)
-- ===========================================================================

select
  au.email,
  au.full_name,
  au.is_active,
  ur.role_code,
  (select count(*) from public.role_permissions rp
    where rp.role_code = ur.role_code)                         as permisos_del_rol,
  (select count(*) from public.admin_users)                    as total_admins,
  (select count(*) from private.audit_log
    where table_name in ('public.admin_users', 'public.user_roles')
      and record_id = au.id::text)                             as eventos_auditoria,
  (select string_agg(distinct actor_source::text, ',')
     from private.audit_log
    where table_name in ('public.admin_users', 'public.user_roles')
      and record_id = au.id::text)                             as origen_auditoria
from public.admin_users au
join public.user_roles ur on ur.user_id = au.id;

-- Resultado esperado: 1 fila, is_active = true, role_code = owner,
-- permisos_del_rol = 23, total_admins = 1, eventos_auditoria = 2,
-- origen_auditoria = system.
