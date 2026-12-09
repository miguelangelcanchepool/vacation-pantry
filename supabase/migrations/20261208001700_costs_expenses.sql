-- ===========================================================================
-- Vacation Pantry · Etapa E · Costos reales y gastos (V2 4.5, migración 14)
-- PENDIENTE DE AUTORIZACIÓN: no se ha ejecutado.
--
-- Datos privados: solo costs.read (lectura) y costs.write (escritura).
-- Las categorías de gasto son las definidas en V2 4.5.
-- ===========================================================================

begin;

create table public.order_item_costs (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.order_items(id) on delete restrict,
  quantity integer not null check (quantity > 0),
  unit_cost_cents bigint not null check (unit_cost_cents >= 0),
  total_cost_cents bigint not null,
  cost_includes_iva boolean not null default true,
  supplier_name text check (char_length(supplier_name) <= 120),
  receipt_path text check (char_length(receipt_path) <= 300),
  purchased_at timestamptz not null default now(),
  recorded_by uuid not null default auth.uid() references public.admin_users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint order_item_costs_total_ck check (total_cost_cents = unit_cost_cents * quantity)
);

create index order_item_costs_item_idx on public.order_item_costs (order_item_id);

create trigger order_item_costs_audit
after insert or update or delete on public.order_item_costs
for each row execute function private.audit_trigger();

create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z_]{2,30}$'),
  name_es text not null,
  is_active boolean not null default true
);

insert into public.expense_categories (code, name_es) values
  ('fuel', 'Gasolina'),
  ('ferry', 'Ferry'),
  ('packaging', 'Empaque'),
  ('staff', 'Personal'),
  ('other', 'Otro');

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.expense_categories(id) on delete restrict,
  order_id uuid references public.orders(id) on delete restrict,
  description text not null check (char_length(btrim(description)) between 1 and 300),
  amount_cents bigint not null check (amount_cents > 0),
  includes_iva boolean not null default true,
  incurred_on date not null,
  receipt_path text check (char_length(receipt_path) <= 300),
  recorded_by uuid not null default auth.uid() references public.admin_users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index expenses_order_idx on public.expenses (order_id);
create index expenses_incurred_idx on public.expenses (incurred_on);
create index expenses_category_idx on public.expenses (category_id, incurred_on);

create trigger expenses_set_updated_at
before update on public.expenses
for each row execute function public.set_updated_at();

create trigger expenses_audit
after insert or update or delete on public.expenses
for each row execute function private.audit_trigger();

alter table public.order_item_costs enable row level security;
alter table public.expense_categories enable row level security;
alter table public.expenses enable row level security;

revoke all on public.order_item_costs from public, anon, authenticated;
revoke all on public.expense_categories from public, anon, authenticated;
revoke all on public.expenses from public, anon, authenticated;

grant select, insert on public.order_item_costs to authenticated;
grant select on public.expense_categories to authenticated;
grant select, insert, update on public.expenses to authenticated;

create policy order_item_costs_read on public.order_item_costs for select to authenticated
using ((select private.has_permission('costs.read')));
create policy order_item_costs_insert on public.order_item_costs for insert to authenticated
with check ((select private.has_permission('costs.write')) and recorded_by = (select auth.uid()));

create policy expense_categories_read on public.expense_categories for select to authenticated
using ((select private.has_permission('costs.read')));

create policy expenses_read on public.expenses for select to authenticated
using ((select private.has_permission('costs.read')));
create policy expenses_insert on public.expenses for insert to authenticated
with check ((select private.has_permission('costs.write')) and recorded_by = (select auth.uid()));
create policy expenses_update on public.expenses for update to authenticated
using ((select private.has_permission('costs.write')))
with check ((select private.has_permission('costs.write')));

commit;
