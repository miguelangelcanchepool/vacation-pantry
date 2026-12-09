-- ===========================================================================
-- Vacation Pantry · Etapa C · Cupones (V2 4.6, migración 10)
-- PENDIENTE DE AUTORIZACIÓN: no se ha ejecutado.
--
-- El público no lee cupones (no se pueden listar ni adivinar); se validan
-- dentro de create_order. Escritura y lectura: coupons.write.
-- No se precarga ningún cupón.
-- ===========================================================================

begin;

create type public.discount_type as enum ('percentage', 'fixed_amount', 'free_delivery');

create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  code extensions.citext not null check (code::text ~ '^[A-Z0-9_-]{3,30}$'),
  description text check (char_length(description) <= 500),
  discount_type public.discount_type not null,
  percent_off numeric(5, 2) check (percent_off > 0 and percent_off <= 100),
  amount_off_cents bigint check (amount_off_cents > 0),
  max_discount_cents bigint check (max_discount_cents > 0),
  min_items_subtotal_cents bigint not null default 0 check (min_items_subtotal_cents >= 0),
  starts_at timestamptz,
  ends_at timestamptz,
  max_redemptions integer check (max_redemptions > 0),
  max_redemptions_per_email integer check (max_redemptions_per_email > 0),
  applies_to text not null default 'order' check (applies_to in ('order', 'categories', 'products')),
  is_active boolean not null default true,
  created_by uuid default auth.uid() references public.admin_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint coupons_dates_ck check (ends_at is null or starts_at is null or ends_at > starts_at),
  constraint coupons_percentage_ck check (
    (discount_type = 'percentage') = (percent_off is not null)
  ),
  constraint coupons_fixed_ck check (
    (discount_type = 'fixed_amount') = (amount_off_cents is not null)
  ),
  constraint coupons_cap_ck check (max_discount_cents is null or discount_type = 'percentage')
);

create unique index coupons_code_uq on public.coupons (code) where deleted_at is null;

create trigger coupons_set_updated_at
before update on public.coupons
for each row execute function public.set_updated_at();

create trigger coupons_audit
after insert or update or delete on public.coupons
for each row execute function private.audit_trigger();

-- Objetivos (solo si applies_to <> 'order'). V2 pide PK compuesta, pero una
-- de las dos columnas siempre es nula; se usan dos índices únicos parciales.
create table public.coupon_targets (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.coupons(id) on delete cascade,
  category_id uuid references public.categories(id) on delete cascade,
  product_id uuid references public.products(id) on delete cascade,
  constraint coupon_targets_one_ck check (num_nonnulls(category_id, product_id) = 1)
);

create unique index coupon_targets_category_uq on public.coupon_targets (coupon_id, category_id) where category_id is not null;
create unique index coupon_targets_product_uq on public.coupon_targets (coupon_id, product_id) where product_id is not null;

create trigger coupon_targets_audit
after insert or update or delete on public.coupon_targets
for each row execute function private.audit_trigger();

create table public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.coupons(id) on delete restrict,
  order_id uuid not null unique references public.orders(id) on delete restrict,
  customer_email extensions.citext not null,
  discount_cents bigint not null check (discount_cents >= 0),
  status text not null default 'reserved' check (status in ('reserved', 'confirmed', 'released')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index coupon_redemptions_status_idx on public.coupon_redemptions (coupon_id, status);
create index coupon_redemptions_email_idx on public.coupon_redemptions (coupon_id, customer_email);

create trigger coupon_redemptions_set_updated_at
before update on public.coupon_redemptions
for each row execute function public.set_updated_at();

create trigger coupon_redemptions_audit
after insert or update or delete on public.coupon_redemptions
for each row execute function private.audit_trigger();

alter table public.orders
  add constraint orders_coupon_fk foreign key (coupon_id) references public.coupons(id) on delete restrict;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.coupons enable row level security;
alter table public.coupon_targets enable row level security;
alter table public.coupon_redemptions enable row level security;

revoke all on public.coupons from public, anon, authenticated;
revoke all on public.coupon_targets from public, anon, authenticated;
revoke all on public.coupon_redemptions from public, anon, authenticated;

grant select, insert, update on public.coupons to authenticated;
grant select, insert, delete on public.coupon_targets to authenticated;
grant select on public.coupon_redemptions to authenticated;

create policy coupons_admin_read on public.coupons for select to authenticated
using ((select private.has_permission('coupons.write')));
create policy coupons_admin_insert on public.coupons for insert to authenticated
with check ((select private.has_permission('coupons.write')));
create policy coupons_admin_update on public.coupons for update to authenticated
using ((select private.has_permission('coupons.write')))
with check ((select private.has_permission('coupons.write')));

create policy coupon_targets_admin_read on public.coupon_targets for select to authenticated
using ((select private.has_permission('coupons.write')));
create policy coupon_targets_admin_insert on public.coupon_targets for insert to authenticated
with check ((select private.has_permission('coupons.write')));
create policy coupon_targets_admin_delete on public.coupon_targets for delete to authenticated
using ((select private.has_permission('coupons.write')));

create policy coupon_redemptions_admin_read on public.coupon_redemptions for select to authenticated
using ((select private.has_permission('coupons.write')) or (select private.has_permission('orders.read')));

commit;
