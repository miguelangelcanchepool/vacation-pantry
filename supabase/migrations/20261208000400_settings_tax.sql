
-- Vacation Pantry | Stage A / 4: store settings, tax profiles, exchange rates
-- D-06: unpaid orders expire after 2 hours.
-- D-08: customer has 2 hours to answer a substitution request.
--
-- Public access is limited to dedicated views and selected columns.
-- Administrative access is controlled by RLS and permissions.
-- Tax rates are not seeded: they must be validated by the accountant.

begin;

-- ---------------------------------------------------------------------------
-- 1. Tax profiles
-- ---------------------------------------------------------------------------

create table public.tax_profiles (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9_]+$'),
  name_es text not null,
  iva_treatment public.tax_treatment not null,
  iva_rate numeric(6,4) not null
    check (iva_rate >= 0 and iva_rate < 1),
  ieps_rate numeric(6,4) not null default 0
    check (ieps_rate >= 0 and ieps_rate < 1),
  ieps_fixed_cents_per_unit bigint
    check (
      ieps_fixed_cents_per_unit is null
      or ieps_fixed_cents_per_unit >= 0
    ),
  sat_product_code text,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint tax_profiles_iva_treatment_ck
    check (iva_treatment = 'taxed' or iva_rate = 0)
);

create trigger tax_profiles_set_updated_at
before update on public.tax_profiles
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Store settings
-- ---------------------------------------------------------------------------

create table public.store_settings (
  id smallint primary key default 1 check (id = 1),
  timezone text not null default 'America/Cancun',
  base_currency char(3) not null default 'MXN'
    check (base_currency = 'MXN'),
  min_lead_hours integer not null default 24
    check (min_lead_hours >= 0),
  delivery_fee_cents bigint not null default 0
    check (delivery_fee_cents >= 0),
  delivery_fee_tax_profile_id uuid
    references public.tax_profiles(id) on delete restrict,
  prices_include_tax boolean not null default true,
  unpaid_order_expiry_hours integer not null default 2
    check (unpaid_order_expiry_hours between 1 and 168),
  substitution_response_hours integer not null default 2
    check (substitution_response_hours between 1 and 168),
  transfer_whatsapp_number text,
  bank_transfer_instructions_es text,
  bank_transfer_instructions_en text,
  order_number_prefix text not null default 'VP-'
    check (char_length(order_number_prefix) between 1 and 12),
  updated_by uuid
    references public.admin_users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create trigger store_settings_set_updated_at
before update on public.store_settings
for each row execute function public.set_updated_at();

-- Singleton: one global configuration row.
insert into public.store_settings (id)
values (1)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 3. Exchange rates
-- ---------------------------------------------------------------------------

create table public.exchange_rates (
  id uuid primary key default gen_random_uuid(),
  base_currency char(3) not null default 'MXN'
    check (base_currency = 'MXN'),
  quote_currency char(3) not null default 'USD'
    check (quote_currency = 'USD'),
  -- MXN required for one unit of USD.
  mxn_per_unit numeric(12,6) not null
    check (mxn_per_unit > 0),
  effective_from timestamptz not null default now(),
  source text not null default 'manual',
  set_by uuid
    references public.admin_users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index exchange_rates_current_idx
  on public.exchange_rates (quote_currency, effective_from desc);

-- ---------------------------------------------------------------------------
-- 4. Enable RLS
-- ---------------------------------------------------------------------------

alter table public.tax_profiles enable row level security;
alter table public.store_settings enable row level security;
alter table public.exchange_rates enable row level security;

-- Start with no direct access.
revoke all on public.tax_profiles
  from public, anon, authenticated;

revoke all on public.store_settings
  from public, anon, authenticated;

revoke all on public.exchange_rates
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Tax profile permissions
-- ---------------------------------------------------------------------------

-- Admins with catalog.read can read tax profiles.
grant select on public.tax_profiles to authenticated;

create policy tax_profiles_admin_read
on public.tax_profiles
for select
to authenticated
using (
  (select private.has_permission('catalog.read'))
);

-- Only users with tax.write can create or modify tax profiles.
grant insert, update on public.tax_profiles to authenticated;

create policy tax_profiles_admin_insert
on public.tax_profiles
for insert
to authenticated
with check (
  (select private.has_permission('tax.write'))
);

create policy tax_profiles_admin_update
on public.tax_profiles
for update
to authenticated
using (
  (select private.has_permission('tax.write'))
)
with check (
  (select private.has_permission('tax.write'))
);

-- No direct DELETE: deactivate a profile using is_active = false.

-- ---------------------------------------------------------------------------
-- 6. Store settings permissions
-- ---------------------------------------------------------------------------

-- Any active administrative account can read the complete settings row
-- (V2, section 11). catalog.read is the active-account check: Owner and
-- Admin both hold it, and private.has_permission() requires is_active.
-- Updates still require settings.write.
grant select, update on public.store_settings to authenticated;

create policy store_settings_admin_read
on public.store_settings
for select
to authenticated
using (
  (select private.has_permission('catalog.read'))
);

create policy store_settings_admin_update
on public.store_settings
for update
to authenticated
using (
  (select private.has_permission('settings.write'))
)
with check (
  (select private.has_permission('settings.write'))
);

-- The public receives only the columns required by the storefront.
grant select (
  timezone,
  min_lead_hours,
  delivery_fee_cents,
  prices_include_tax
)
on public.store_settings to anon;

-- ---------------------------------------------------------------------------
-- 7. Exchange rate permissions
-- ---------------------------------------------------------------------------

-- Any active administrative account can read the exchange-rate history
-- (V2, section 11). catalog.read is the active-account check.
-- Inserting a new rate still requires settings.write.
grant select, insert on public.exchange_rates to authenticated;

create policy exchange_rates_admin_read
on public.exchange_rates
for select
to authenticated
using (
  (select private.has_permission('catalog.read'))
);

create policy exchange_rates_admin_insert
on public.exchange_rates
for insert
to authenticated
with check (
  (select private.has_permission('settings.write'))
);

-- No UPDATE or DELETE: exchange rates are historical records.
-- A new rate is inserted instead of modifying an existing one.

-- The public can only read the fields exposed by the current-rate view.
grant select (
  base_currency,
  quote_currency,
  mxn_per_unit,
  effective_from
)
on public.exchange_rates to anon;

-- ---------------------------------------------------------------------------
-- 8. Public views
-- ---------------------------------------------------------------------------

-- Public storefront configuration.
-- Does not expose bank instructions, WhatsApp number, or admin metadata.

create or replace view public.public_store_settings
with (security_invoker = true)
as
select
  timezone,
  min_lead_hours,
  delivery_fee_cents,
  prices_include_tax
from public.store_settings
where id = 1;

-- Current MXN/USD exchange rate.
-- Does not expose who registered the rate or its internal source.

create or replace view public.current_exchange_rate
with (security_invoker = true)
as
select
  base_currency,
  quote_currency,
  mxn_per_unit,
  effective_from
from public.exchange_rates
where quote_currency = 'USD'
  and effective_from <= now()
order by effective_from desc
limit 1;

grant select on public.public_store_settings
  to anon, authenticated;

grant select on public.current_exchange_rate
  to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 9. Public source policies
-- ---------------------------------------------------------------------------

-- Anonymous visitors can read only the singleton settings row through
-- the public view and the four columns granted above.

create policy store_settings_public_view_source
on public.store_settings
for select
to anon
using (id = 1);

-- Anonymous visitors can read only exchange rates that are already effective.

create policy exchange_rates_public_view_source
on public.exchange_rates
for select
to anon
using (
  quote_currency = 'USD'
  and effective_from <= now()
);

-- ---------------------------------------------------------------------------
-- 10. Audit triggers
-- ---------------------------------------------------------------------------

create trigger audit_tax_profiles
after insert or update or delete
on public.tax_profiles
for each row execute function private.audit_trigger();

create trigger audit_store_settings
after insert or update or delete
on public.store_settings
for each row execute function private.audit_trigger();

create trigger audit_exchange_rates
after insert or update or delete
on public.exchange_rates
for each row execute function private.audit_trigger();

commit;
