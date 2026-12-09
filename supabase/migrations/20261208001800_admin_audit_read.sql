-- ===========================================================================
-- Vacation Pantry · Lectura del historial de cambios (V2 11: "lectura por
-- función audit.read"). PENDIENTE DE AUTORIZACIÓN: no se ha ejecutado.
--
-- private.audit_log no está expuesto en la API; esta función devuelve las
-- entradas más recientes solo a quien tiene audit.read.
-- ===========================================================================

begin;

create or replace function public.admin_list_audit(p_limit integer default 200, p_before bigint default null)
returns table (
  id bigint,
  occurred_at timestamptz,
  actor_user_id uuid,
  actor_source public.actor_source,
  action text,
  table_name text,
  record_id text,
  old_data jsonb,
  new_data jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('audit.read') then
    raise exception 'permission_denied: audit.read' using errcode = '42501';
  end if;
  return query
  select a.id, a.occurred_at, a.actor_user_id, a.actor_source, a.action, a.table_name, a.record_id, a.old_data, a.new_data
  from private.audit_log a
  where p_before is null or a.id < p_before
  order by a.id desc
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$$;

revoke all on function public.admin_list_audit(integer, bigint) from public, anon;
grant execute on function public.admin_list_audit(integer, bigint) to authenticated;

commit;
