-- Vacation Pantry | PROPUESTA de migración 20261208000600_owner_guard.sql
--
-- ESTADO: propuesta. No está en supabase/migrations/ para que ningún
-- "db push" la aplique sin aprobación. Al aprobarla se copia sin cambios a
-- supabase/migrations/20261208000600_owner_guard.sql.
--
-- Objetivo: proteger las cuentas Owner en la propia base, además de los
-- permisos actuales (authenticated no tiene INSERT/UPDATE/DELETE en
-- admin_users ni user_roles). Así la protección se mantiene aunque en el
-- futuro se añadan políticas de escritura o se use la llave secreta.
--
-- Reglas:
--   R1. Solo un Owner activo puede modificar, desactivar, eliminar o degradar
--       una cuenta Owner, o conceder el rol owner. Un Admin no puede.
--   R2. Nadie puede desactivar, eliminar ni degradar al ÚLTIMO Owner activo
--       (tampoco él mismo, ni service_role, ni el editor SQL).
--   R3. El rol owner conserva todos sus permisos: nadie puede quitarle ni
--       cambiar una fila de role_permissions (tampoco al borrar un permiso
--       del catálogo, que lo haría en cascada). Retirar un permiso del
--       catálogo exigirá una migración que desactive este trigger de forma
--       explícita.
--   Las operaciones sin identidad de usuario (editor SQL como postgres,
--   service_role) quedan sujetas solo a R2: son el canal de alta inicial y
--   de recuperación.
--
-- No crea tablas ni permisos nuevos ni modifica datos.

begin;

-- ---------------------------------------------------------------------------
-- 1. ¿El usuario es un Owner activo?
-- ---------------------------------------------------------------------------

create or replace function private.is_active_owner(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.admin_users au on au.id = ur.user_id
    where ur.user_id = p_user_id
      and ur.role_code = 'owner'
      and au.is_active
  );
$$;

-- ¿Queda otro Owner activo además de p_user_id?
create or replace function private.other_active_owner_exists(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.admin_users au on au.id = ur.user_id
    where ur.role_code = 'owner'
      and au.is_active
      and ur.user_id <> p_user_id
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Protección en admin_users
-- ---------------------------------------------------------------------------

create or replace function private.guard_owner_admin_users()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  -- Solo afecta a cuentas con rol owner.
  if not exists (
    select 1 from public.user_roles
    where user_id = old.id and role_code = 'owner'
  ) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  -- R1: un usuario identificado que no es Owner activo no toca un Owner.
  if v_actor is not null and not private.is_active_owner(v_actor) then
    raise exception 'Solo un Owner activo puede modificar una cuenta Owner'
      using errcode = '42501';
  end if;

  -- R2: no dejar el portal sin Owner activo.
  if old.is_active
     and (tg_op = 'DELETE' or not new.is_active)
     and not private.other_active_owner_exists(old.id) then
    raise exception 'No se puede desactivar ni eliminar al último Owner activo'
      using errcode = '42501';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger guard_owner_admin_users
before update or delete on public.admin_users
for each row execute function private.guard_owner_admin_users();

-- ---------------------------------------------------------------------------
-- 3. Protección en user_roles
-- ---------------------------------------------------------------------------

create or replace function private.guard_owner_user_roles()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_touches_owner boolean;
begin
  v_touches_owner :=
    (tg_op in ('INSERT', 'UPDATE') and new.role_code = 'owner')
    or (tg_op in ('UPDATE', 'DELETE') and old.role_code = 'owner');

  if not v_touches_owner then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  -- R1: conceder, cambiar o quitar el rol owner requiere ser Owner activo.
  if v_actor is not null and not private.is_active_owner(v_actor) then
    raise exception 'Solo un Owner activo puede conceder o retirar el rol owner'
      using errcode = '42501';
  end if;

  -- R2: no degradar ni quitar el rol al último Owner activo.
  if tg_op in ('UPDATE', 'DELETE')
     and old.role_code = 'owner'
     and (tg_op = 'DELETE'
          or new.role_code <> 'owner'
          or new.user_id <> old.user_id)
     and exists (select 1 from public.admin_users
                 where id = old.user_id and is_active)
     and not private.other_active_owner_exists(old.user_id) then
    raise exception 'No se puede degradar ni retirar el rol al último Owner activo'
      using errcode = '42501';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger guard_owner_user_roles
before insert or update or delete on public.user_roles
for each row execute function private.guard_owner_user_roles();

-- ---------------------------------------------------------------------------
-- 4. Protección de los permisos del rol owner
-- ---------------------------------------------------------------------------

create or replace function private.guard_owner_role_permissions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- R3: ninguna fila del rol owner se borra ni se modifica.
  if old.role_code = 'owner' then
    raise exception 'Los permisos del rol owner no se pueden retirar ni modificar'
      using errcode = '42501';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger guard_owner_role_permissions
before update or delete on public.role_permissions
for each row execute function private.guard_owner_role_permissions();

-- ---------------------------------------------------------------------------
-- 5. Las funciones no se pueden llamar desde la API
-- ---------------------------------------------------------------------------

revoke all on function private.is_active_owner(uuid)
  from public, anon, authenticated;
revoke all on function private.other_active_owner_exists(uuid)
  from public, anon, authenticated;
revoke all on function private.guard_owner_admin_users()
  from public, anon, authenticated;
revoke all on function private.guard_owner_user_roles()
  from public, anon, authenticated;
revoke all on function private.guard_owner_role_permissions()
  from public, anon, authenticated;

commit;

-- ===========================================================================
-- PRUEBAS (ejecutar DESPUÉS de aplicar la 0600 y de crear el Owner).
-- Corren en una transacción con ROLLBACK: no dejan cambios.
-- ===========================================================================
--
-- begin;
--
-- -- P1. Nadie desactiva al último Owner (sin identidad, como postgres).
-- do $$ begin
--   update public.admin_users set is_active = false
--   where id = (select user_id from public.user_roles where role_code = 'owner' limit 1);
--   raise exception 'P1: se desactivó al último Owner';
-- exception when insufficient_privilege then raise notice 'P1 ok';
-- end $$;
--
-- -- P2. Nadie degrada al último Owner a admin.
-- do $$ begin
--   update public.user_roles set role_code = 'admin' where role_code = 'owner';
--   raise exception 'P2: se degradó al último Owner';
-- exception when insufficient_privilege then raise notice 'P2 ok';
-- end $$;
--
-- -- P3. Nadie retira el rol ni elimina al último Owner.
-- do $$ begin
--   delete from public.user_roles where role_code = 'owner';
--   raise exception 'P3: se retiró el rol al último Owner';
-- exception when insufficient_privilege then raise notice 'P3 ok';
-- end $$;
--
-- -- P4. Un usuario identificado que no es Owner (p. ej. un Admin) no puede
-- --     modificar al Owner, aunque tuviera privilegios de escritura.
-- select set_config('request.jwt.claims',
--   '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
-- do $$ begin
--   update public.admin_users set full_name = 'X'
--   where id = (select user_id from public.user_roles where role_code = 'owner' limit 1);
--   raise exception 'P4: un no-Owner modificó al Owner';
-- exception when insufficient_privilege then raise notice 'P4 ok';
-- end $$;
--
-- -- P5. Un no-Owner no puede conceder el rol owner.
-- do $$ begin
--   update public.user_roles set role_code = 'owner' where role_code = 'admin';
--   raise notice 'P5 ok (no hay Admin al que promover)';
-- exception when insufficient_privilege then raise notice 'P5 ok';
-- end $$;
--
-- -- P6. Nadie retira permisos al rol owner (ni directamente ni en cascada).
-- do $$ begin
--   delete from public.role_permissions where role_code = 'owner' and permission_code = 'audit.read';
--   raise exception 'P6: se retiró un permiso al rol owner';
-- exception when insufficient_privilege then raise notice 'P6 ok';
-- end $$;
-- do $$ begin
--   delete from public.permissions where code = 'audit.read';
--   raise exception 'P6: se borró un permiso del catálogo';
-- exception when insufficient_privilege then raise notice 'P6 cascada ok';
-- end $$;
--
-- -- P7. Los permisos efectivos del Owner siguen siendo 23.
-- select set_config('request.jwt.claims', json_build_object('sub',
--   (select user_id from public.user_roles where role_code = 'owner' limit 1),
--   'role', 'authenticated')::text, true);
-- select count(*) as permisos_efectivos   -- esperado: 23
-- from public.permissions p where private.has_permission(p.code);
--
-- rollback;
