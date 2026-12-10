-- ===========================================================================
-- Vacation Pantry · Módulo Usuarios (empleados del portal).
-- PENDIENTE DE AUTORIZACIÓN para Production: probada solo en la base local.
--
-- Reglas:
--   R1. Solo el Owner (users.manage, cuenta activa, MFA) invita, asigna
--       roles, activa/desactiva, restablece accesos y configura los permisos
--       del rol Administrador. Lo comprueban estas funciones Y triggers.
--   R2. Nadie crea, asigna ni se convierte en Owner por la API (ni con la
--       llave secreta). El rol owner solo se concede desde el editor SQL.
--   R3. Nadie cambia su propio rol, sus permisos ni su estado.
--   R4. users.manage es exclusivo del rol owner.
--   R5. Los enlaces de acceso son de un solo uso, vencen a las 48 horas y se
--       guardan como hash SHA-256 (el token solo se muestra una vez).
--   R6. Desactivar corta el acceso de inmediato: has_permission() exige
--       cuenta activa en cada consulta y se cierran sus sesiones.
--   R7. No se borran usuarios ni historial. Todo queda en private.audit_log.
--   R8. Una invitación abierta por correo y un restablecimiento abierto por
--       usuario; máximo 20 enlaces por hora por Owner (protege el envío).
--   R9. Aceptar una invitación: primero se marca el enlace como usado
--       (claim) y después se asocia la cuenta creada (attach), para que un
--       fallo intermedio no deje el enlace reutilizable.
--
-- No toca pedidos, pagos, catálogo ni checkout.
-- ===========================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Roles Encargado y Operador
-- ---------------------------------------------------------------------------

alter table public.roles drop constraint if exists roles_code_check;
alter table public.roles add constraint roles_code_check
  check (code in ('owner', 'admin', 'manager', 'operator'));

insert into public.roles (code, name_es, description, is_system) values
  ('manager', 'Encargado', 'Pedidos, catálogo e inventario', true),
  ('operator', 'Operador', 'Gestión de pedidos', true)
on conflict (code) do nothing;

-- catalog.read es la base de toda cuenta del portal: varias políticas lo usan
-- para reconocer una cuenta administrativa activa.
insert into public.role_permissions (role_code, permission_code)
select 'manager', p.code
from public.permissions p
where p.code in (
  'catalog.read', 'catalog.write',
  'orders.read', 'orders.create', 'orders.operate', 'orders.deliver',
  'payments.read'
)
on conflict do nothing;

insert into public.role_permissions (role_code, permission_code)
select 'operator', p.code
from public.permissions p
where p.code in ('catalog.read', 'orders.read', 'orders.operate', 'orders.deliver', 'payments.read')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. Reglas en la base (triggers)
-- ---------------------------------------------------------------------------

-- ¿La operación llega por la API (anon, authenticated o service_role)?
-- El editor SQL y las migraciones no traen claims de JWT.
create or replace function private.request_from_api()
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_role text := nullif(current_setting('request.jwt.claim.role', true), '');
begin
  if v_role is null then
    begin
      v_role := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
    exception
      when others then
        v_role := null;
    end;
  end if;
  return v_role is not null;
end;
$$;

create or replace function private.guard_user_roles_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  -- R2: el rol owner no se concede por la API.
  if tg_op in ('INSERT', 'UPDATE')
     and new.role_code = 'owner'
     and (tg_op = 'INSERT' or old.role_code <> 'owner' or old.user_id <> new.user_id)
     and private.request_from_api() then
    raise exception 'owner_role_locked' using errcode = '42501';
  end if;

  -- R3: nadie cambia su propio rol.
  if v_actor is not null
     and ((tg_op in ('INSERT', 'UPDATE') and new.user_id = v_actor)
          or (tg_op in ('UPDATE', 'DELETE') and old.user_id = v_actor)) then
    raise exception 'self_action_forbidden' using errcode = '42501';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger guard_user_roles_rules
before insert or update or delete on public.user_roles
for each row execute function private.guard_user_roles_rules();

create or replace function private.guard_admin_users_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  -- R3: nadie se activa ni se desactiva a sí mismo.
  if v_actor is not null and old.id = v_actor and new.is_active is distinct from old.is_active then
    raise exception 'self_action_forbidden' using errcode = '42501';
  end if;
  -- El correo de la cuenta no cambia desde el portal.
  if private.request_from_api() and new.email is distinct from old.email then
    raise exception 'email_locked' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger guard_admin_users_rules
before update on public.admin_users
for each row execute function private.guard_admin_users_rules();

create or replace function private.guard_role_permissions_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_role text := case when tg_op = 'DELETE' then old.role_code else new.role_code end;
  v_permission text := case when tg_op = 'DELETE' then old.permission_code else new.permission_code end;
begin
  -- R4: users.manage solo para owner (también para el editor SQL).
  if tg_op in ('INSERT', 'UPDATE') and new.permission_code = 'users.manage' and new.role_code <> 'owner' then
    raise exception 'permission_reserved' using errcode = '42501';
  end if;

  if private.request_from_api() then
    -- Por la API solo se configura el rol Administrador, y nunca catalog.read.
    if v_role <> 'admin' or (tg_op <> 'INSERT' and old.role_code <> 'admin') then
      raise exception 'role_not_configurable' using errcode = '42501';
    end if;
    if v_permission = 'catalog.read' then
      raise exception 'permission_required' using errcode = '42501';
    end if;
    -- R3: nadie cambia los permisos de su propio rol.
    if v_actor is not null and exists (
      select 1 from public.user_roles where user_id = v_actor and role_code = v_role
    ) then
      raise exception 'self_action_forbidden' using errcode = '42501';
    end if;
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger guard_role_permissions_rules
before insert or update or delete on public.role_permissions
for each row execute function private.guard_role_permissions_rules();

-- ---------------------------------------------------------------------------
-- 3. Enlaces de acceso (invitación y restablecimiento)
-- ---------------------------------------------------------------------------

create type public.access_link_kind as enum ('invitation', 'reset');

create table public.access_links (
  id uuid primary key default gen_random_uuid(),
  kind public.access_link_kind not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  email extensions.citext not null,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 120),
  role_code text references public.roles(code) on delete restrict
    check (role_code is null or role_code <> 'owner'),
  user_id uuid references public.admin_users(id) on delete restrict,
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references public.admin_users(id) on delete restrict,
  created_by uuid not null references public.admin_users(id) on delete restrict,
  created_at timestamptz not null default now(),
  -- Cuenta creada al aceptar una invitación.
  accepted_user_id uuid references public.admin_users(id) on delete restrict,
  -- Envío por correo (sin contenido): hora del envío o código del error.
  emailed_at timestamptz,
  email_error text check (email_error is null or email_error ~ '^[a-z_]{1,40}$'),
  constraint access_links_kind_ck check (
    (kind = 'invitation' and role_code is not null and user_id is null)
    or (kind = 'reset' and user_id is not null)
  ),
  constraint access_links_expiry_ck check (expires_at > created_at)
);

create index access_links_email_idx on public.access_links (email, created_at desc);
create index access_links_user_idx on public.access_links (user_id, created_at desc);
create index access_links_creator_idx on public.access_links (created_by, created_at desc);

-- R8: un enlace abierto por correo (invitación) y por usuario (restablecimiento).
create unique index access_links_one_open_invitation
  on public.access_links (email)
  where kind = 'invitation' and used_at is null and revoked_at is null;
create unique index access_links_one_open_reset
  on public.access_links (user_id)
  where kind = 'reset' and used_at is null and revoked_at is null;

alter table public.access_links enable row level security;
revoke all on public.access_links from anon, authenticated;
-- Sin token_hash: el hash nunca sale por la API.
grant select (id, kind, email, full_name, role_code, user_id, expires_at, used_at,
              revoked_at, revoked_by, created_by, created_at, accepted_user_id,
              emailed_at, email_error)
  on public.access_links to authenticated;

create policy access_links_read_managers
on public.access_links
for select
to authenticated
using ((select private.has_permission('users.manage')));

-- Auditoría sin el hash del token.
create or replace function private.audit_access_links()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  insert into private.audit_log (actor_user_id, actor_source, action, table_name, record_id, old_data, new_data)
  values (
    v_actor,
    private.audit_actor_source(v_actor),
    lower(tg_op),
    'public.access_links',
    new.id::text,
    case when tg_op = 'UPDATE' then to_jsonb(old) - 'token_hash' end,
    to_jsonb(new) - 'token_hash'
  );
  return null;
end;
$$;

create trigger audit_access_links
after insert or update on public.access_links
for each row execute function private.audit_access_links();

-- Los enlaces no se borran (historial).
create or replace function private.guard_access_links_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'access_links_append_only' using errcode = '42501';
end;
$$;

create trigger guard_access_links_delete
before delete on public.access_links
for each row execute function private.guard_access_links_delete();

-- ---------------------------------------------------------------------------
-- 4. Ayudantes privados
-- ---------------------------------------------------------------------------

create or replace function private.assert_users_manager()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('users.manage') then
    raise exception 'permission_denied: users.manage' using errcode = '42501';
  end if;
  return auth.uid();
end;
$$;

-- Destino válido para una acción del Owner: existe, no es Owner ni el propio actor.
create or replace function private.assert_manageable_user(p_actor uuid, p_user_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_user_id is null or not exists (select 1 from public.admin_users where id = p_user_id) then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  if p_user_id = p_actor then
    raise exception 'self_action_forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from public.user_roles where user_id = p_user_id and role_code = 'owner') then
    raise exception 'owner_protected' using errcode = '42501';
  end if;
end;
$$;

-- R8: máximo 20 enlaces por hora por Owner.
create or replace function private.assert_link_rate(p_actor uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.access_links
      where created_by = p_actor and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
end;
$$;

-- Token aleatorio de 256 bits (hex) y su hash SHA-256.
create or replace function private.new_access_token()
returns table (token text, token_hash text)
language sql
volatile
set search_path = ''
as $$
  with t as (select encode(extensions.gen_random_bytes(32), 'hex') as token)
  select t.token, encode(extensions.digest(t.token, 'sha256'), 'hex') from t;
$$;

-- Cierra todas las sesiones de un usuario (los refresh tokens caen en cascada).
create or replace function private.close_user_sessions(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.sessions where user_id = p_user_id;
$$;

-- ---------------------------------------------------------------------------
-- 5. Funciones del Owner (sesión del usuario, MFA, users.manage)
-- ---------------------------------------------------------------------------

create or replace function public.admin_invite_user(p_full_name text, p_email text, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.assert_users_manager();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := btrim(coalesce(p_full_name, ''));
  v_token record;
  v_id uuid;
  v_expires timestamptz := now() + interval '48 hours';
begin
  if p_role is null or p_role not in ('admin', 'manager', 'operator') then
    raise exception 'role_not_assignable' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 120 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(v_email) > 254 then
    raise exception 'invalid_value' using errcode = '22023';
  end if;
  if exists (select 1 from public.admin_users where email = v_email::extensions.citext)
     or exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'email_in_use' using errcode = '23505';
  end if;

  perform private.assert_link_rate(v_actor);

  -- Una invitación vigente por correo: las anteriores se revocan.
  update public.access_links
  set revoked_at = now(), revoked_by = v_actor
  where kind = 'invitation' and email = v_email::extensions.citext
    and used_at is null and revoked_at is null;

  select * into v_token from private.new_access_token();
  insert into public.access_links (kind, token_hash, email, full_name, role_code, expires_at, created_by)
  values ('invitation', v_token.token_hash, v_email, v_name, p_role, v_expires, v_actor)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'token', v_token.token, 'expires_at', v_expires);
end;
$$;

create or replace function public.admin_reset_user_access(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.assert_users_manager();
  v_user record;
  v_token record;
  v_id uuid;
  v_expires timestamptz := now() + interval '48 hours';
begin
  perform private.assert_manageable_user(v_actor, p_user_id);
  select id, email, full_name, is_active into v_user from public.admin_users where id = p_user_id;
  if not v_user.is_active then
    raise exception 'user_inactive' using errcode = '42501';
  end if;
  perform private.assert_link_rate(v_actor);

  update public.access_links
  set revoked_at = now(), revoked_by = v_actor
  where kind = 'reset' and user_id = p_user_id and used_at is null and revoked_at is null;

  select * into v_token from private.new_access_token();
  insert into public.access_links (kind, token_hash, email, full_name, user_id, expires_at, created_by)
  values ('reset', v_token.token_hash, v_user.email, v_user.full_name, p_user_id, v_expires, v_actor)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'token', v_token.token, 'expires_at', v_expires);
end;
$$;

create or replace function public.admin_revoke_access_link(p_link_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.assert_users_manager();
begin
  update public.access_links
  set revoked_at = now(), revoked_by = v_actor
  where id = p_link_id and used_at is null and revoked_at is null;
  if not found then
    raise exception 'link_not_found' using errcode = 'P0002';
  end if;
end;
$$;

-- Resultado del envío por correo de un enlace (sin contenido del mensaje).
create or replace function public.admin_record_link_email(p_link_id uuid, p_sent boolean, p_error text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_users_manager();
  if p_sent is null or (p_error is not null and p_error !~ '^[a-z_]{1,40}$') then
    raise exception 'invalid_value' using errcode = '22023';
  end if;
  update public.access_links
  set emailed_at = case when p_sent then now() else emailed_at end,
      email_error = case when p_sent then null else coalesce(p_error, 'send_failed') end
  where id = p_link_id and used_at is null and revoked_at is null;
  if not found then
    raise exception 'link_not_found' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.admin_set_user_role(p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.assert_users_manager();
begin
  if p_role is null or p_role not in ('admin', 'manager', 'operator') then
    raise exception 'role_not_assignable' using errcode = '42501';
  end if;
  perform private.assert_manageable_user(v_actor, p_user_id);

  update public.user_roles
  set role_code = p_role, granted_by = v_actor, granted_at = now()
  where user_id = p_user_id and role_code is distinct from p_role;
  if not found and not exists (select 1 from public.user_roles where user_id = p_user_id) then
    insert into public.user_roles (user_id, role_code, granted_by) values (p_user_id, p_role, v_actor);
  end if;
end;
$$;

create or replace function public.admin_set_user_active(p_user_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.assert_users_manager();
begin
  if p_active is null then
    raise exception 'invalid_value' using errcode = '22023';
  end if;
  perform private.assert_manageable_user(v_actor, p_user_id);

  update public.admin_users set is_active = p_active where id = p_user_id and is_active is distinct from p_active;

  if not p_active then
    -- R6: fuera del portal de inmediato (has_permission ya lo niega) y sin
    -- sesiones abiertas ni enlaces pendientes.
    perform private.close_user_sessions(p_user_id);
    update public.access_links
    set revoked_at = now(), revoked_by = v_actor
    where user_id = p_user_id and used_at is null and revoked_at is null;
  end if;
end;
$$;

create or replace function public.admin_set_admin_permission(p_permission text, p_granted boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_users_manager();
  if p_granted is null or not exists (select 1 from public.permissions where code = p_permission) then
    raise exception 'invalid_value' using errcode = '22023';
  end if;
  if p_permission = 'users.manage' then
    raise exception 'permission_reserved' using errcode = '42501';
  end if;
  if p_permission = 'catalog.read' then
    raise exception 'permission_required' using errcode = '42501';
  end if;

  if p_granted then
    insert into public.role_permissions (role_code, permission_code)
    values ('admin', p_permission)
    on conflict do nothing;
  else
    delete from public.role_permissions where role_code = 'admin' and permission_code = p_permission;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Funciones del servidor para aceptar un enlace (solo service_role)
-- ---------------------------------------------------------------------------

-- Fila vigente del enlace o error genérico (no revela si venció, se usó o no existe).
create or replace function private.valid_access_link(p_token text, p_lock boolean)
returns public.access_links
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.access_links;
  v_hash text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'link_invalid' using errcode = '22023';
  end if;
  v_hash := encode(extensions.digest(p_token, 'sha256'), 'hex');

  if p_lock then
    select * into v_link from public.access_links where token_hash = v_hash for update;
  else
    select * into v_link from public.access_links where token_hash = v_hash;
  end if;

  if v_link.id is null
     or v_link.used_at is not null
     or v_link.revoked_at is not null
     or v_link.expires_at <= now()
     -- Quien lo emitió debe seguir siendo Owner activo.
     or not private.is_active_owner(v_link.created_by)
     -- Un restablecimiento solo sirve para una cuenta activa que no es Owner.
     or (v_link.kind = 'reset' and (
           not exists (select 1 from public.admin_users where id = v_link.user_id and is_active)
           or exists (select 1 from public.user_roles where user_id = v_link.user_id and role_code = 'owner')))
  then
    raise exception 'link_invalid' using errcode = '22023';
  end if;
  return v_link;
end;
$$;

create or replace function public.store_access_link_lookup(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.access_links := private.valid_access_link(p_token, false);
begin
  return jsonb_build_object(
    'kind', v_link.kind,
    'email', v_link.email,
    'full_name', v_link.full_name,
    'role_code', v_link.role_code,
    'user_id', v_link.user_id,
    'expires_at', v_link.expires_at
  );
end;
$$;

-- Paso 1 (R9): marca el enlace como usado, una sola vez, y devuelve sus datos.
--   invitation: el servidor crea después la cuenta en Auth y llama a attach.
--   reset:      aquí mismo se borran sus factores MFA y se cierran sus sesiones;
--               el servidor cambia después la contraseña.
create or replace function public.store_access_link_claim(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.access_links;
begin
  perform private.set_actor_source('system');
  v_link := private.valid_access_link(p_token, true);

  update public.access_links set used_at = now() where id = v_link.id;

  if v_link.kind = 'reset' then
    delete from auth.mfa_factors where user_id = v_link.user_id;
    perform private.close_user_sessions(v_link.user_id);
  end if;

  return jsonb_build_object(
    'link_id', v_link.id,
    'kind', v_link.kind,
    'email', v_link.email,
    'full_name', v_link.full_name,
    'role_code', v_link.role_code,
    'user_id', v_link.user_id
  );
end;
$$;

-- Paso 2 (R9), solo invitaciones: asocia la cuenta recién creada en Auth
-- (mismo correo) y le da el rol de la invitación. Repetirlo con la misma
-- cuenta no hace nada; con otra cuenta, o una hora después, se rechaza.
create or replace function public.store_access_link_attach(p_link_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.access_links;
begin
  perform private.set_actor_source('system');
  select * into v_link from public.access_links where id = p_link_id for update;

  if v_link.id is null or v_link.kind <> 'invitation' or v_link.used_at is null or v_link.revoked_at is not null then
    raise exception 'link_invalid' using errcode = '22023';
  end if;
  if v_link.accepted_user_id is not null then
    if v_link.accepted_user_id = p_user_id then
      return jsonb_build_object('kind', v_link.kind, 'user_id', p_user_id);
    end if;
    raise exception 'link_invalid' using errcode = '22023';
  end if;
  if v_link.used_at < now() - interval '1 hour'
     or p_user_id is null
     or not exists (select 1 from auth.users where id = p_user_id and lower(email) = lower(v_link.email::text))
     or exists (select 1 from public.admin_users where id = p_user_id) then
    raise exception 'link_invalid' using errcode = '22023';
  end if;

  insert into public.admin_users (id, full_name, email) values (p_user_id, v_link.full_name, v_link.email);
  insert into public.user_roles (user_id, role_code, granted_by) values (p_user_id, v_link.role_code, v_link.created_by);
  update public.access_links set accepted_user_id = p_user_id where id = v_link.id;
  return jsonb_build_object('kind', v_link.kind, 'user_id', p_user_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Permisos de ejecución
-- ---------------------------------------------------------------------------

revoke all on function private.request_from_api() from public, anon, authenticated;
revoke all on function private.guard_user_roles_rules() from public, anon, authenticated;
revoke all on function private.guard_admin_users_rules() from public, anon, authenticated;
revoke all on function private.guard_role_permissions_rules() from public, anon, authenticated;
revoke all on function private.audit_access_links() from public, anon, authenticated;
revoke all on function private.guard_access_links_delete() from public, anon, authenticated;
revoke all on function private.assert_users_manager() from public, anon, authenticated;
revoke all on function private.assert_manageable_user(uuid, uuid) from public, anon, authenticated;
revoke all on function private.new_access_token() from public, anon, authenticated;
revoke all on function private.close_user_sessions(uuid) from public, anon, authenticated, service_role;
revoke all on function private.valid_access_link(text, boolean) from public, anon, authenticated;
revoke all on function private.assert_link_rate(uuid) from public, anon, authenticated;

revoke all on function public.admin_invite_user(text, text, text) from public, anon;
revoke all on function public.admin_reset_user_access(uuid) from public, anon;
revoke all on function public.admin_revoke_access_link(uuid) from public, anon;
revoke all on function public.admin_set_user_role(uuid, text) from public, anon;
revoke all on function public.admin_set_user_active(uuid, boolean) from public, anon;
revoke all on function public.admin_set_admin_permission(text, boolean) from public, anon;
revoke all on function public.admin_record_link_email(uuid, boolean, text) from public, anon;
grant execute on function public.admin_invite_user(text, text, text) to authenticated;
grant execute on function public.admin_reset_user_access(uuid) to authenticated;
grant execute on function public.admin_revoke_access_link(uuid) to authenticated;
grant execute on function public.admin_set_user_role(uuid, text) to authenticated;
grant execute on function public.admin_set_user_active(uuid, boolean) to authenticated;
grant execute on function public.admin_set_admin_permission(text, boolean) to authenticated;
grant execute on function public.admin_record_link_email(uuid, boolean, text) to authenticated;

revoke all on function public.store_access_link_lookup(text) from public, anon, authenticated;
revoke all on function public.store_access_link_claim(text) from public, anon, authenticated;
revoke all on function public.store_access_link_attach(uuid, uuid) from public, anon, authenticated;
grant execute on function public.store_access_link_lookup(text) to service_role;
grant execute on function public.store_access_link_claim(text) to service_role;
grant execute on function public.store_access_link_attach(uuid, uuid) to service_role;

commit;
