
-- Vacation Pantry | Stage A / 3: append-only audit log
-- Revision: 2026-12-07
--
-- Registro histórico de cambios administrativos.
-- Las actualizaciones guardan únicamente las columnas modificadas.
-- El historial no permite UPDATE ni DELETE a los roles de la aplicación.

begin;

-- ---------------------------------------------------------------------------
-- 1. Tabla de auditoría
-- ---------------------------------------------------------------------------

create table private.audit_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_user_id uuid,
  actor_source public.actor_source not null,
  action text not null check (action in (
    'insert', 'update', 'delete', 'soft_delete',
    'status_change', 'login', 'export'
  )),
  table_name text not null,
  record_id text not null,
  old_data jsonb,
  new_data jsonb,
  request_id text
);

-- ---------------------------------------------------------------------------
-- 2. Índices
-- ---------------------------------------------------------------------------

create index audit_log_record_idx
  on private.audit_log (table_name, record_id, occurred_at desc);

create index audit_log_actor_idx
  on private.audit_log (actor_user_id, occurred_at desc);

create index audit_log_occurred_brin
  on private.audit_log using brin (occurred_at);

-- ---------------------------------------------------------------------------
-- 3. Protección del historial
-- ---------------------------------------------------------------------------

alter table private.audit_log enable row level security;

revoke all on private.audit_log
  from public, anon, authenticated, service_role;

grant select, insert on private.audit_log to service_role;

grant usage, select
  on sequence private.audit_log_id_seq
  to service_role;

-- ---------------------------------------------------------------------------
-- 4. Función genérica de auditoría
-- ---------------------------------------------------------------------------

create or replace function private.audit_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_old_changed jsonb;
  v_new_changed jsonb;
  v_record_id text;
  v_action text;
  v_actor uuid;
  v_source public.actor_source;
  v_request_id text;
  v_headers jsonb;
begin
  v_actor := auth.uid();

  -- Identificar el origen de la operación.
  v_source := case
    when v_actor is not null
      then 'admin'::public.actor_source
    when current_setting('request.jwt.claim.role', true) = 'service_role'
      then 'system'::public.actor_source
    else 'webhook'::public.actor_source
  end;

  -- Leer el identificador de petición sin interrumpir la operación
  -- si la cabecera está ausente o tiene un formato inesperado.
  begin
    v_headers := nullif(
      current_setting('request.headers', true), ''
    )::jsonb;

    v_request_id := v_headers ->> 'x-request-id';
  exception
    when others then
      v_request_id := null;
  end;

  -- -------------------------------------------------------------------------
  -- INSERT
  -- -------------------------------------------------------------------------

  if tg_op = 'INSERT' then
    v_new := to_jsonb(new);

    v_record_id := coalesce(
      v_new ->> 'id',
      v_new ->> 'code',
      v_new ->> 'user_id',
      case
        when tg_table_name = 'role_permissions'
          then (v_new ->> 'role_code') || ':' ||
               (v_new ->> 'permission_code')
      end,
      'unknown'
    );

    v_action := 'insert';

    insert into private.audit_log (
      actor_user_id,
      actor_source,
      action,
      table_name,
      record_id,
      new_data,
      request_id
    )
    values (
      v_actor,
      v_source,
      v_action,
      tg_table_schema || '.' || tg_table_name,
      v_record_id,
      v_new,
      v_request_id
    );

    return new;

  -- -------------------------------------------------------------------------
  -- UPDATE
  -- -------------------------------------------------------------------------

  elsif tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);

    v_record_id := coalesce(
      v_new ->> 'id',
      v_new ->> 'code',
      v_new ->> 'user_id',
      case
        when tg_table_name = 'role_permissions'
          then (v_new ->> 'role_code') || ':' ||
               (v_new ->> 'permission_code')
      end,
      'unknown'
    );

    -- Guardar solamente las columnas que cambiaron.
    select
      coalesce(jsonb_object_agg(n.key, n.value), '{}'::jsonb),
      coalesce(jsonb_object_agg(o.key, o.value), '{}'::jsonb)
    into v_new_changed, v_old_changed
    from jsonb_each(v_new) as n
    join jsonb_each(v_old) as o
      on o.key = n.key
    where n.value is distinct from o.value;

    -- No registrar actualizaciones que no modificaron ningún valor.
    if v_new_changed = '{}'::jsonb then
      return new;
    end if;

    v_action := case
      when (v_old ->> 'deleted_at') is null
        and (v_new ->> 'deleted_at') is not null
      then 'soft_delete'
      else 'update'
    end;

    insert into private.audit_log (
      actor_user_id,
      actor_source,
      action,
      table_name,
      record_id,
      old_data,
      new_data,
      request_id
    )
    values (
      v_actor,
      v_source,
      v_action,
      tg_table_schema || '.' || tg_table_name,
      v_record_id,
      v_old_changed,
      v_new_changed,
      v_request_id
    );

    return new;

  -- -------------------------------------------------------------------------
  -- DELETE
  -- -------------------------------------------------------------------------

  elsif tg_op = 'DELETE' then
    v_old := to_jsonb(old);

    v_record_id := coalesce(
      v_old ->> 'id',
      v_old ->> 'code',
      v_old ->> 'user_id',
      case
        when tg_table_name = 'role_permissions'
          then (v_old ->> 'role_code') || ':' ||
               (v_old ->> 'permission_code')
      end,
      'unknown'
    );

    insert into private.audit_log (
      actor_user_id,
      actor_source,
      action,
      table_name,
      record_id,
      old_data,
      request_id
    )
    values (
      v_actor,
      v_source,
      'delete',
      tg_table_schema || '.' || tg_table_name,
      v_record_id,
      v_old,
      v_request_id
    );

    return old;
  end if;

  return null;
end;
$$;

-- La función se ejecuta mediante triggers, no como función pública.
revoke all on function private.audit_trigger()
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Triggers de auditoría
-- ---------------------------------------------------------------------------

create trigger audit_admin_users
after insert or update or delete
on public.admin_users
for each row execute function private.audit_trigger();

create trigger audit_roles
after insert or update or delete
on public.roles
for each row execute function private.audit_trigger();

create trigger audit_permissions
after insert or update or delete
on public.permissions
for each row execute function private.audit_trigger();

create trigger audit_role_permissions
after insert or update or delete
on public.role_permissions
for each row execute function private.audit_trigger();

create trigger audit_user_roles
after insert or update or delete
on public.user_roles
for each row execute function private.audit_trigger();

commit;
