-- ===========================================================================
-- Vacation Pantry · Etapa C · Pedidos (V2 4.4, migración 9)
-- PENDIENTE DE AUTORIZACIÓN: no se ha ejecutado.
--
-- customers, número de pedido, orders, order_items (copia histórica inmutable),
-- order_status_history y deliveries. Datos personales: el público (anon) no
-- tiene ningún acceso; los pedidos se crean y consultan desde el servidor
-- (funciones de 20261208001500_order_functions).
--
-- Las funciones de transición, creación y pagos están en 001500 porque
-- dependen de cupones y pagos (001300 y 001400).
-- ===========================================================================

begin;

create type public.order_source as enum ('online', 'admin');

create type public.order_item_status as enum (
  'pending',
  'purchased',
  'unavailable',
  'substituted',
  'removed'
);

-- V2 4.4 order_status_history.source incluye 'customer' (respuesta por enlace).
alter type public.actor_source add value if not exists 'customer';

-- ---------------------------------------------------------------------------
-- customers
-- ---------------------------------------------------------------------------

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  email extensions.citext not null unique
    check (char_length(email::text) between 3 and 254 and email::text ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  full_name text not null check (char_length(btrim(full_name)) between 1 and 120),
  phone text not null check (char_length(btrim(phone)) between 7 and 25),
  preferred_locale text check (preferred_locale in ('es', 'en')),
  marketing_opt_in boolean not null default false,
  anonymized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger customers_set_updated_at
before update on public.customers
for each row execute function public.set_updated_at();

create trigger customers_audit
after insert or update or delete on public.customers
for each row execute function private.audit_trigger();

-- ---------------------------------------------------------------------------
-- Número de pedido: prefijo + lpad(nextval, 6) → VP-000123
-- ---------------------------------------------------------------------------

create sequence private.order_number_seq as bigint start 1 minvalue 1;
revoke all on sequence private.order_number_seq from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- orders
-- ---------------------------------------------------------------------------

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  source public.order_source not null,
  created_by uuid references public.admin_users(id) on delete restrict,
  idempotency_key uuid not null unique,
  access_token_hash text not null unique check (access_token_hash ~ '^[0-9a-f]{64}$'),
  customer_id uuid not null references public.customers(id) on delete restrict,
  status public.order_status not null default 'pending_payment',
  payment_status public.payment_status not null default 'pending',
  locale text not null check (locale in ('es', 'en')),

  customer_name text not null check (char_length(btrim(customer_name)) between 1 and 120),
  customer_email text not null check (char_length(customer_email) between 3 and 254),
  customer_phone text not null check (char_length(btrim(customer_phone)) between 7 and 25),

  property_name text not null check (char_length(btrim(property_name)) between 1 and 160),
  delivery_address text not null check (char_length(btrim(delivery_address)) between 1 and 300),
  arrival_date date not null,
  arrival_time time,
  departure_date date not null,
  guests smallint check (guests between 1 and 30),
  delivery_instructions text check (char_length(delivery_instructions) <= 1000),

  delivery_date date not null,
  delivery_slot_id uuid not null references public.delivery_slots(id) on delete restrict,
  delivery_slot_label_es text not null,
  delivery_slot_label_en text not null,
  delivery_window_start timestamptz not null,
  delivery_window_end timestamptz not null,

  items_subtotal_cents bigint not null check (items_subtotal_cents >= 0),
  discount_cents bigint not null default 0 check (discount_cents >= 0),
  delivery_fee_cents bigint not null check (delivery_fee_cents >= 0),
  total_cents bigint not null,
  tax_iva_cents bigint not null check (tax_iva_cents >= 0),
  tax_ieps_cents bigint not null default 0 check (tax_ieps_cents >= 0),
  currency char(3) not null default 'MXN' check (currency = 'MXN'),
  display_currency char(3) check (display_currency in ('MXN', 'USD')),
  exchange_rate_snapshot numeric(12, 6) check (exchange_rate_snapshot > 0),

  -- La llave foránea a coupons se agrega en 20261208001300_coupons.
  coupon_id uuid,
  coupon_code_snapshot text,

  placed_at timestamptz not null default now(),
  payment_due_at timestamptz,
  paid_at timestamptz,
  delivered_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  internal_notes text check (char_length(internal_notes) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint orders_admin_creator_ck check (source <> 'admin' or created_by is not null),
  constraint orders_stay_ck check (departure_date >= arrival_date),
  constraint orders_window_ck check (delivery_window_end > delivery_window_start),
  constraint orders_total_ck check (total_cents = items_subtotal_cents - discount_cents + delivery_fee_cents),
  constraint orders_discount_ck check (discount_cents <= items_subtotal_cents),
  constraint orders_cancel_reason_ck check (
    status <> 'cancelled' or char_length(btrim(coalesce(cancellation_reason, ''))) > 0
  )
);

create index orders_status_delivery_idx on public.orders (status, delivery_date);
create index orders_delivery_slot_idx on public.orders (delivery_date, delivery_slot_id);
create index orders_customer_idx on public.orders (customer_id, placed_at desc);
create index orders_payment_status_idx on public.orders (payment_status);
create index orders_placed_idx on public.orders (placed_at desc);
create index orders_coupon_idx on public.orders (coupon_id) where coupon_id is not null;

create trigger orders_set_updated_at
before update on public.orders
for each row execute function public.set_updated_at();

create trigger orders_audit
after insert or update or delete on public.orders
for each row execute function private.audit_trigger();

-- ---------------------------------------------------------------------------
-- order_items (copia histórica)
-- ---------------------------------------------------------------------------

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  line_number smallint not null check (line_number > 0),
  product_id uuid references public.products(id) on delete set null,

  product_name_es text not null,
  product_name_en text not null,
  unit_label_es text,
  unit_label_en text,
  sku text,
  category_name_es text,
  image_path text,

  quantity integer not null check (quantity between 1 and 99),
  unit_price_cents bigint not null check (unit_price_cents > 0),
  line_subtotal_cents bigint not null,
  line_discount_cents bigint not null default 0 check (line_discount_cents >= 0),
  line_total_cents bigint not null,

  tax_profile_code text not null,
  iva_treatment public.tax_treatment not null,
  iva_rate numeric(6, 4) not null check (iva_rate >= 0 and iva_rate < 1),
  ieps_rate numeric(6, 4) not null check (ieps_rate >= 0 and ieps_rate < 1),
  line_iva_cents bigint not null check (line_iva_cents >= 0),
  line_ieps_cents bigint not null check (line_ieps_cents >= 0),

  status public.order_item_status not null default 'pending',
  substitutes_item_id uuid references public.order_items(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint order_items_line_uq unique (order_id, line_number),
  constraint order_items_subtotal_ck check (line_subtotal_cents = unit_price_cents * quantity),
  constraint order_items_total_ck check (line_total_cents = line_subtotal_cents - line_discount_cents),
  constraint order_items_discount_ck check (line_discount_cents <= line_subtotal_cents)
);

create index order_items_order_idx on public.order_items (order_id);
create index order_items_product_idx on public.order_items (product_id);
create index order_items_status_idx on public.order_items (status);

create trigger order_items_set_updated_at
before update on public.order_items
for each row execute function public.set_updated_at();

create trigger order_items_audit
after insert or update or delete on public.order_items
for each row execute function private.audit_trigger();

-- La copia histórica nunca cambia: solo status y relaciones operativas.
create or replace function private.guard_order_item_snapshot()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (to_jsonb(new) - array['status', 'substitutes_item_id', 'updated_at', 'product_id'])
     is distinct from
     (to_jsonb(old) - array['status', 'substitutes_item_id', 'updated_at', 'product_id']) then
    raise exception 'order_items es una copia histórica: solo cambia status'
      using errcode = 'check_violation';
  end if;
  -- product_id solo puede quedar nulo (on delete set null), nunca cambiar.
  if new.product_id is distinct from old.product_id and new.product_id is not null then
    raise exception 'order_items.product_id no se puede reasignar'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger order_items_guard_snapshot
before update on public.order_items
for each row execute function private.guard_order_item_snapshot();

-- ---------------------------------------------------------------------------
-- order_status_history
-- ---------------------------------------------------------------------------

create table public.order_status_history (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete restrict,
  from_status public.order_status,
  to_status public.order_status not null,
  changed_by uuid references public.admin_users(id) on delete set null,
  source public.actor_source not null,
  reason text check (char_length(reason) <= 1000),
  created_at timestamptz not null default now()
);

create index order_status_history_order_idx on public.order_status_history (order_id, created_at);

-- ---------------------------------------------------------------------------
-- deliveries (1:1 con el pedido)
-- ---------------------------------------------------------------------------

create table public.deliveries (
  order_id uuid primary key references public.orders(id) on delete restrict,
  assigned_to uuid references public.admin_users(id) on delete set null,
  dispatched_at timestamptz,
  delivered_at timestamptz,
  received_by_name text check (char_length(received_by_name) <= 120),
  delivery_proof_reference text check (char_length(delivery_proof_reference) <= 300),
  notes text check (char_length(notes) <= 2000),
  updated_at timestamptz not null default now()
);

create trigger deliveries_set_updated_at
before update on public.deliveries
for each row execute function public.set_updated_at();

create trigger deliveries_audit
after insert or update or delete on public.deliveries
for each row execute function private.audit_trigger();

-- ---------------------------------------------------------------------------
-- RLS: anon sin acceso. Escrituras de estado solo por funciones.
-- ---------------------------------------------------------------------------

alter table public.customers enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_status_history enable row level security;
alter table public.deliveries enable row level security;

revoke all on public.customers from public, anon, authenticated;
revoke all on public.orders from public, anon, authenticated;
revoke all on public.order_items from public, anon, authenticated;
revoke all on public.order_status_history from public, anon, authenticated;
revoke all on public.deliveries from public, anon, authenticated;

grant select on public.customers, public.orders, public.order_items,
  public.order_status_history, public.deliveries to authenticated;
grant update (full_name, phone, preferred_locale, marketing_opt_in) on public.customers to authenticated;
grant update (internal_notes) on public.orders to authenticated;
grant update (assigned_to, received_by_name, delivery_proof_reference, notes) on public.deliveries to authenticated;

create policy customers_admin_read on public.customers for select to authenticated
using ((select private.has_permission('orders.read')));
create policy customers_admin_update on public.customers for update to authenticated
using ((select private.has_permission('orders.operate')))
with check ((select private.has_permission('orders.operate')));

create policy orders_admin_read on public.orders for select to authenticated
using ((select private.has_permission('orders.read')));
-- Solo notas internas (column grant); el estado cambia por funciones.
create policy orders_admin_notes on public.orders for update to authenticated
using ((select private.has_permission('orders.operate')))
with check ((select private.has_permission('orders.operate')));

create policy order_items_admin_read on public.order_items for select to authenticated
using ((select private.has_permission('orders.read')));

create policy order_status_history_admin_read on public.order_status_history for select to authenticated
using ((select private.has_permission('orders.read')));

create policy deliveries_admin_read on public.deliveries for select to authenticated
using ((select private.has_permission('orders.read')));
create policy deliveries_admin_update on public.deliveries for update to authenticated
using ((select private.has_permission('orders.deliver')))
with check ((select private.has_permission('orders.deliver')));

commit;
