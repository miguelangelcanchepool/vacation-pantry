-- ===========================================================================
-- Vacation Pantry · Etapa D · Pagos (V2 4.7, migración 12)
-- PENDIENTE DE AUTORIZACIÓN: no se ha ejecutado.
--
-- payment_providers (sin secretos; se siembran DESACTIVADOS), payments,
-- payment_status_history, refunds y private.payment_events.
-- Escrituras de estado solo por funciones (20261208001500).
-- ===========================================================================

begin;

create type public.refund_status as enum ('pending', 'processing', 'succeeded', 'failed');

create table public.payment_providers (
  code text primary key check (code ~ '^[a-z_]{2,30}$'),
  name text not null,
  kind text not null check (kind in ('gateway', 'offline')),
  is_enabled boolean not null default false,
  environment text check (environment in ('sandbox', 'production')),
  public_config jsonb not null default '{}'::jsonb check (jsonb_typeof(public_config) = 'object'),
  sort_order integer not null default 0,
  updated_at timestamptz not null default now()
);

create trigger payment_providers_set_updated_at
before update on public.payment_providers
for each row execute function public.set_updated_at();

create trigger payment_providers_audit
after insert or update or delete on public.payment_providers
for each row execute function private.audit_trigger();

-- Catálogo de proveedores (no son datos comerciales): todos desactivados.
insert into public.payment_providers (code, name, kind, is_enabled, environment, sort_order) values
  ('mercadopago', 'Mercado Pago', 'gateway', false, 'sandbox', 10),
  ('bank_transfer', 'Transferencia bancaria', 'offline', false, null, 20),
  ('manual', 'Registro manual', 'offline', false, null, 30);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  provider_code text not null references public.payment_providers(code) on delete restrict,
  method text check (char_length(method) <= 40),
  status public.payment_status not null default 'pending',
  amount_cents bigint not null check (amount_cents > 0),
  currency char(3) not null default 'MXN' check (currency = 'MXN'),
  captured_amount_cents bigint check (captured_amount_cents >= 0),
  refunded_amount_cents bigint not null default 0 check (refunded_amount_cents >= 0),
  fee_cents bigint check (fee_cents >= 0),
  net_received_cents bigint,
  provider_payment_id text,
  provider_checkout_id text,
  provider_status text,
  provider_status_detail text,
  idempotency_key uuid not null unique default gen_random_uuid(),
  payer_email extensions.citext,
  transfer_reference text check (char_length(transfer_reference) <= 120),
  -- V2 lo marca NN; solo aplica a transferencias (ver nota en el reporte).
  proof_channel text check (proof_channel in ('whatsapp', 'email')),
  verified_by uuid references public.admin_users(id) on delete restrict,
  verified_at timestamptz,
  approved_at timestamptz,
  notes text check (char_length(notes) <= 1000),
  raw_last_response jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payments_refunded_ck check (refunded_amount_cents <= coalesce(captured_amount_cents, 0)),
  constraint payments_transfer_channel_ck check (provider_code <> 'bank_transfer' or proof_channel is not null),
  constraint payments_transfer_verified_ck check (
    provider_code <> 'bank_transfer' or status not in ('approved', 'partially_refunded', 'refunded')
    or (verified_by is not null and verified_at is not null)
  )
);

create unique index payments_provider_payment_uq on public.payments (provider_code, provider_payment_id)
  where provider_payment_id is not null;
create unique index payments_one_approved_uq on public.payments (order_id) where status = 'approved';
create index payments_order_idx on public.payments (order_id, created_at);
create index payments_status_idx on public.payments (status);
create index payments_checkout_idx on public.payments (provider_checkout_id) where provider_checkout_id is not null;

create trigger payments_set_updated_at
before update on public.payments
for each row execute function public.set_updated_at();

create trigger payments_audit
after insert or update or delete on public.payments
for each row execute function private.audit_trigger();

create table private.payment_events (
  id bigint generated always as identity primary key,
  provider_code text not null,
  provider_event_id text not null,
  topic text,
  resource_id text,
  signature_valid boolean not null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  processing_error text,
  constraint payment_events_uq unique (provider_code, provider_event_id)
);

revoke all on private.payment_events from public, anon, authenticated;

create table public.payment_status_history (
  id bigint generated always as identity primary key,
  payment_id uuid not null references public.payments(id) on delete restrict,
  from_status public.payment_status,
  to_status public.payment_status not null,
  provider_status text,
  source text not null check (source in ('webhook', 'admin', 'system', 'reconciliation')),
  changed_by uuid references public.admin_users(id) on delete set null,
  payment_event_id bigint references private.payment_events(id) on delete set null,
  created_at timestamptz not null default now()
);

create index payment_status_history_payment_idx on public.payment_status_history (payment_id, created_at);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments(id) on delete restrict,
  order_id uuid not null references public.orders(id) on delete restrict,
  amount_cents bigint not null check (amount_cents > 0),
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  -- FK a substitution_requests se agrega en 20261208001600.
  substitution_request_id uuid,
  status public.refund_status not null default 'pending',
  provider_refund_id text,
  idempotency_key uuid not null unique default gen_random_uuid(),
  requested_by uuid references public.admin_users(id) on delete restrict,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint refunds_provider_uq unique (payment_id, provider_refund_id)
);

create index refunds_order_idx on public.refunds (order_id);
create index refunds_status_idx on public.refunds (status);

create trigger refunds_set_updated_at
before update on public.refunds
for each row execute function public.set_updated_at();

create trigger refunds_audit
after insert or update or delete on public.refunds
for each row execute function private.audit_trigger();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.payment_providers enable row level security;
alter table public.payments enable row level security;
alter table public.payment_status_history enable row level security;
alter table public.refunds enable row level security;

revoke all on public.payment_providers from public, anon, authenticated;
revoke all on public.payments from public, anon, authenticated;
revoke all on public.payment_status_history from public, anon, authenticated;
revoke all on public.refunds from public, anon, authenticated;

grant select on public.payment_providers, public.payments, public.payment_status_history, public.refunds to authenticated;
grant update (is_enabled, environment, public_config, sort_order) on public.payment_providers to authenticated;

create policy payment_providers_admin_read on public.payment_providers for select to authenticated
using ((select private.has_permission('payments.read')));
create policy payment_providers_admin_update on public.payment_providers for update to authenticated
using ((select private.has_permission('settings.write')))
with check ((select private.has_permission('settings.write')));

create policy payments_admin_read on public.payments for select to authenticated
using ((select private.has_permission('payments.read')));
create policy payment_status_history_admin_read on public.payment_status_history for select to authenticated
using ((select private.has_permission('payments.read')));
create policy refunds_admin_read on public.refunds for select to authenticated
using ((select private.has_permission('payments.read')));

commit;
