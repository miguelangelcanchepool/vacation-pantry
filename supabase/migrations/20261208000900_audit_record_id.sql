-- ===========================================================================
-- Vacation Pantry · Etapa B (corrección) · Auditoría: identificador del registro
-- V2 4.8 (private.audit_log). PENDIENTE DE AUTORIZACIÓN: no se ha ejecutado.
--
-- 1. record_id: las tablas sin columna id/code/user_id quedaban con 'unknown'.
--    Ahora se usa la llave real de cada tabla:
--      product_cost_estimates, deliveries ......... product_id / order_id
--      product_highlights ......................... product_id:highlight
--      role_permissions ........................... role_code:permission_code
--      delivery_blackout_dates .................... date
--      coupon_targets ............................. coupon_id:category_id|product_id
-- 2. actor_source: las llaves secretas nuevas (sb_secret_…) y PostgREST 12 ya
--    no llenan request.jwt.claim.role; el rol se lee también de
--    request.jwt.claims y del rol activo de la sesión. Antes, una operación del
--    servidor con la llave secreta quedaba registrada como 'webhook'.
--
-- No cambia la tabla ni los triggers existentes: solo reemplaza la función.
-- ===========================================================================

begin;

create or replace function private.audit_record_id(p_table text, p_row jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    p_row ->> 'id',
    p_row ->> 'code',
    p_row ->> 'user_id',
    case p_table
      when 'role_permissions'
        then (p_row ->> 'role_code') || ':' || (p_row ->> 'permission_code')
      when 'product_highlights'
        then (p_row ->> 'product_id') || ':' || (p_row ->> 'highlight')
      when 'coupon_targets'
        then (p_row ->> 'coupon_id') || ':' ||
             coalesce(p_row ->> 'category_id', p_row ->> 'product_id')
    end,
    p_row ->> 'product_id',
    p_row ->> 'order_id',
    p_row ->> 'date',
    'unknown'
  );
$$;

revoke all on function private.audit_record_id(text, jsonb) from public, anon, authenticated;

create or replace function private.audit_actor_source(p_actor uuid)
returns public.actor_source
language plpgsql
stable
set search_path = ''
as $$
declare
  v_role text;
begin
  if p_actor is not null then
    return 'admin'::public.actor_source;
  end if;

  v_role := nullif(current_setting('request.jwt.claim.role', true), '');
  if v_role is null then
    begin
      v_role := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
    exception
      when others then
        v_role := null;
    end;
  end if;
  if v_role is null then
    v_role := nullif(current_setting('role', true), 'none');
  end if;

  if v_role = 'service_role' then
    return 'system'::public.actor_source;
  end if;
  return 'webhook'::public.actor_source;
end;
$$;

revoke all on function private.audit_actor_source(uuid) from public, anon, authenticated;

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
  v_action text;
  v_actor uuid;
  v_source public.actor_source;
  v_request_id text;
  v_headers jsonb;
begin
  v_actor := auth.uid();
  v_source := private.audit_actor_source(v_actor);

  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
    v_request_id := v_headers ->> 'x-request-id';
  exception
    when others then
      v_request_id := null;
  end;

  if tg_op = 'INSERT' then
    v_new := to_jsonb(new);
    insert into private.audit_log (
      actor_user_id, actor_source, action, table_name, record_id, new_data, request_id
    ) values (
      v_actor, v_source, 'insert', tg_table_schema || '.' || tg_table_name,
      private.audit_record_id(tg_table_name, v_new), v_new, v_request_id
    );
    return new;

  elsif tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);

    select
      coalesce(jsonb_object_agg(n.key, n.value), '{}'::jsonb),
      coalesce(jsonb_object_agg(o.key, o.value), '{}'::jsonb)
    into v_new_changed, v_old_changed
    from jsonb_each(v_new) as n
    join jsonb_each(v_old) as o on o.key = n.key
    where n.value is distinct from o.value;

    if v_new_changed = '{}'::jsonb then
      return new;
    end if;

    v_action := case
      when (v_old ->> 'deleted_at') is null and (v_new ->> 'deleted_at') is not null
        then 'soft_delete'
      else 'update'
    end;

    insert into private.audit_log (
      actor_user_id, actor_source, action, table_name, record_id, old_data, new_data, request_id
    ) values (
      v_actor, v_source, v_action, tg_table_schema || '.' || tg_table_name,
      private.audit_record_id(tg_table_name, v_new), v_old_changed, v_new_changed, v_request_id
    );
    return new;

  elsif tg_op = 'DELETE' then
    v_old := to_jsonb(old);
    insert into private.audit_log (
      actor_user_id, actor_source, action, table_name, record_id, old_data, request_id
    ) values (
      v_actor, v_source, 'delete', tg_table_schema || '.' || tg_table_name,
      private.audit_record_id(tg_table_name, v_old), v_old, v_request_id
    );
    return old;
  end if;

  return null;
end;
$$;

revoke all on function private.audit_trigger() from public, anon, authenticated;

-- Verificación
do $$
begin
  if private.audit_record_id('product_highlights', '{"product_id":"p","highlight":"popular"}') <> 'p:popular' then
    raise exception 'audit_record_id: product_highlights';
  end if;
  if private.audit_record_id('product_cost_estimates', '{"product_id":"p"}') <> 'p' then
    raise exception 'audit_record_id: product_cost_estimates';
  end if;
  if private.audit_record_id('delivery_blackout_dates', '{"date":"2026-12-25"}') <> '2026-12-25' then
    raise exception 'audit_record_id: delivery_blackout_dates';
  end if;
  if private.audit_record_id('categories', '{"id":"c"}') <> 'c' then
    raise exception 'audit_record_id: id';
  end if;
end $$;

commit;
