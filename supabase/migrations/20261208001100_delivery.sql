-- ===========================================================================
-- Vacation Pantry · Etapa B · Horarios de entrega (V2 4.2, migración 8)
-- PENDIENTE DE AUTORIZACIÓN: no se ha ejecutado.
--
-- delivery_slots: horarios (hora local de Cancún), días ISO (1 = lunes) y
--   capacidad opcional por día (D-09: sin límite al lanzamiento).
-- delivery_blackout_dates: días sin entrega.
-- Público: horarios activos y fechas bloqueadas desde hoy. Escritura:
--   settings.write. No se precargan horarios: los define el administrador.
-- ===========================================================================

begin;

create table public.delivery_slots (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[a-z0-9_-]{2,40}$'),
  label_es text not null check (char_length(btrim(label_es)) between 1 and 80),
  label_en text not null check (char_length(btrim(label_en)) between 1 and 80),
  start_time time not null,
  end_time time not null,
  weekdays smallint[] not null default '{1,2,3,4,5,6,7}',
  max_orders integer check (max_orders > 0),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint delivery_slots_time_ck check (end_time > start_time),
  constraint delivery_slots_weekdays_ck check (
    cardinality(weekdays) between 1 and 7
    and weekdays <@ '{1,2,3,4,5,6,7}'::smallint[]
  )
);

create unique index delivery_slots_code_uq on public.delivery_slots (code) where deleted_at is null;
create index delivery_slots_sort_idx on public.delivery_slots (sort_order) where deleted_at is null;

create trigger delivery_slots_set_updated_at
before update on public.delivery_slots
for each row execute function public.set_updated_at();

create trigger delivery_slots_audit
after insert or update or delete on public.delivery_slots
for each row execute function private.audit_trigger();

create table public.delivery_blackout_dates (
  date date primary key,
  reason_es text check (char_length(reason_es) <= 120),
  reason_en text check (char_length(reason_en) <= 120),
  created_by uuid default auth.uid() references public.admin_users(id) on delete set null
);

create trigger delivery_blackout_dates_audit
after insert or update or delete on public.delivery_blackout_dates
for each row execute function private.audit_trigger();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.delivery_slots enable row level security;
alter table public.delivery_blackout_dates enable row level security;
revoke all on public.delivery_slots from public, anon, authenticated;
revoke all on public.delivery_blackout_dates from public, anon, authenticated;

grant select (id, code, label_es, label_en, start_time, end_time, weekdays, is_active, sort_order, deleted_at)
  on public.delivery_slots to anon;
grant select on public.delivery_blackout_dates to anon;
grant select, insert, update on public.delivery_slots to authenticated;
grant select, insert, update, delete on public.delivery_blackout_dates to authenticated;

create policy delivery_slots_public_read
on public.delivery_slots for select to anon
using (is_active and deleted_at is null);

create policy delivery_slots_admin_read
on public.delivery_slots for select to authenticated
using ((select private.has_permission('catalog.read')));

create policy delivery_slots_admin_insert
on public.delivery_slots for insert to authenticated
with check ((select private.has_permission('settings.write')));

create policy delivery_slots_admin_update
on public.delivery_slots for update to authenticated
using ((select private.has_permission('settings.write')))
with check ((select private.has_permission('settings.write')));

-- Fechas desde hoy en la zona del negocio.
create policy delivery_blackout_dates_public_read
on public.delivery_blackout_dates for select to anon
using (date >= (now() at time zone 'America/Cancun')::date);

create policy delivery_blackout_dates_admin_read
on public.delivery_blackout_dates for select to authenticated
using ((select private.has_permission('catalog.read')));

create policy delivery_blackout_dates_admin_insert
on public.delivery_blackout_dates for insert to authenticated
with check ((select private.has_permission('settings.write')));

create policy delivery_blackout_dates_admin_update
on public.delivery_blackout_dates for update to authenticated
using ((select private.has_permission('settings.write')))
with check ((select private.has_permission('settings.write')));

-- Quitar un día bloqueado (la fila no tiene estado que desactivar).
create policy delivery_blackout_dates_admin_delete
on public.delivery_blackout_dates for delete to authenticated
using ((select private.has_permission('settings.write')));

commit;
