-- Vacation Pantry · 2000 · Módulo fiscal
--
-- Modelo comercial: Vacation Pantry compra a proveedores y revende al cliente
-- (es el vendedor). Precios al público con impuestos incluidos.
--
--   1. Vigencia de tasas: tax_profile_rates (versiones con "vigente desde").
--      Las columnas de tasa de tax_profiles quedan como referencia histórica;
--      el cálculo usa SIEMPRE la versión vigente en la fecha de la compra.
--   2. IEPS ad valorem y por cuota específica (por unidad o por litro).
--   3. Datos para CFDI 4.0 (clave de producto/servicio, unidad, objeto de
--      impuesto). NO existe facturación electrónica: solo se conservan los datos.
--   4. Perfiles base de la LIVA: tasa general 16 %, tasa 0 % y exento.
--      Perfil predeterminado para productos nuevos: IVA 16 %.
--   5. Revisión fiscal por producto (pendiente / validado).
--   6. Fotografía fiscal completa en el pedido (líneas y entrega).
--   7. La base de datos impide vender con perfiles DEMO, inactivos o sin tasa
--      vigente, también en la tarifa de entrega.
--
-- No asigna perfiles a productos existentes ni a la tarifa de entrega: esa
-- clasificación la valida el contador (docs/FISCAL.md).

begin;

-- ---------------------------------------------------------------------------
-- 0. Fecha de operación de la tienda (zona horaria de store_settings)
-- ---------------------------------------------------------------------------

create or replace function private.store_today()
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (now() at time zone coalesce(
    (select s.timezone from public.store_settings s where s.id = 1), 'America/Cancun'))::date;
$$;

revoke all on function private.store_today() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Perfiles fiscales: datos CFDI, validación y predeterminado
-- ---------------------------------------------------------------------------

alter table public.tax_profiles
  add column sat_tax_object text
    check (sat_tax_object is null or sat_tax_object in ('01', '02', '03', '04')),
  add column is_default_for_new_products boolean not null default false,
  add column validated_at timestamptz,
  add column validated_by uuid references public.admin_users(id) on delete set null,
  add column validation_notes text check (char_length(validation_notes) <= 2000);

comment on column public.tax_profiles.sat_tax_object is
  'CFDI 4.0 ObjetoImp: 01 no objeto, 02 sí objeto, 03 sí objeto sin desglose, 04 sí objeto sin causar.';
comment on column public.tax_profiles.iva_rate is
  'Histórico (anterior a 2000). El cálculo usa public.tax_profile_rates.';

create unique index tax_profiles_single_default_uq
  on public.tax_profiles (is_default_for_new_products)
  where is_default_for_new_products;

-- ---------------------------------------------------------------------------
-- 2. Versiones de tasas con vigencia
-- ---------------------------------------------------------------------------

create type public.ieps_quota_measure as enum ('unit', 'liter');

create table public.tax_profile_rates (
  id uuid primary key default gen_random_uuid(),
  tax_profile_id uuid not null references public.tax_profiles(id) on delete restrict,
  -- Vigente desde este día (zona horaria de la tienda) hasta la siguiente versión.
  valid_from date not null,
  iva_treatment public.tax_treatment not null,
  iva_rate numeric(6, 4) not null check (iva_rate >= 0 and iva_rate < 1),
  ieps_rate numeric(6, 4) not null default 0 check (ieps_rate >= 0 and ieps_rate < 1),
  -- Cuota específica en centavos por medida (admite fracciones de centavo).
  ieps_quota_cents numeric(12, 4) not null default 0 check (ieps_quota_cents >= 0),
  ieps_quota_measure public.ieps_quota_measure,
  legal_basis text check (char_length(legal_basis) <= 500),
  created_by uuid references public.admin_users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),

  constraint tax_profile_rates_version_uq unique (tax_profile_id, valid_from),
  constraint tax_profile_rates_treatment_ck check (
    (iva_treatment = 'taxed' and iva_rate > 0) or (iva_treatment <> 'taxed' and iva_rate = 0)
  ),
  constraint tax_profile_rates_quota_ck check ((ieps_quota_cents = 0) = (ieps_quota_measure is null))
);

create index tax_profile_rates_lookup_idx on public.tax_profile_rates (tax_profile_id, valid_from desc);

-- Versiones existentes: una por perfil con sus tasas actuales.
insert into public.tax_profile_rates (
  tax_profile_id, valid_from, iva_treatment, iva_rate, ieps_rate, ieps_quota_cents, ieps_quota_measure, legal_basis, created_by
)
select tp.id, least(tp.created_at::date, private.store_today()), tp.iva_treatment, tp.iva_rate, tp.ieps_rate,
       coalesce(tp.ieps_fixed_cents_per_unit, 0),
       case when coalesce(tp.ieps_fixed_cents_per_unit, 0) > 0 then 'unit'::public.ieps_quota_measure end,
       'Tasas registradas antes del módulo de vigencias.', null
from public.tax_profiles tp
where (tp.iva_treatment = 'taxed' and tp.iva_rate > 0) or (tp.iva_treatment <> 'taxed' and tp.iva_rate = 0);

-- Perfiles base (tasas de la Ley del IVA). La asignación a productos la
-- valida el contador; ningún producto existente cambia de perfil aquí.
insert into public.tax_profiles (code, name_es, iva_treatment, iva_rate, ieps_rate, sat_tax_object, notes)
values
  ('IVA16', 'IVA tasa general 16 %', 'taxed', 0.16, 0, '02',
   'LIVA art. 1. Predeterminado para productos nuevos.'),
  ('IVA0', 'IVA tasa 0 %', 'zero_rated', 0, 0, '02',
   'LIVA art. 2-A (p. ej. alimentos no preparados). Validar cada producto.'),
  ('IVA_EXENTO', 'Exento de IVA', 'exempt', 0, 0, '02',
   'LIVA art. 9 y 15. Validar cada producto.'),
  ('ENTREGA_IVA16', 'Servicio de entrega · IVA 16 %', 'taxed', 0.16, 0, '02',
   'Perfil propio para la tarifa de entrega. Asignar desde Configuración de la tienda tras validarlo.')
on conflict (code) do nothing;

insert into public.tax_profile_rates (tax_profile_id, valid_from, iva_treatment, iva_rate, legal_basis, created_by)
select tp.id, private.store_today(), tp.iva_treatment, tp.iva_rate,
       case tp.code when 'IVA16' then 'LIVA art. 1, tasa general.' when 'IVA0' then 'LIVA art. 2-A.'
                    when 'IVA_EXENTO' then 'LIVA art. 9 y 15.' else 'LIVA art. 1 (prestación de servicios).' end,
       null
from public.tax_profiles tp
where tp.code in ('IVA16', 'IVA0', 'IVA_EXENTO', 'ENTREGA_IVA16')
  and not exists (select 1 from public.tax_profile_rates r where r.tax_profile_id = tp.id);

update public.tax_profiles set is_default_for_new_products = true
where code = 'IVA16'
  and not exists (select 1 from public.tax_profiles where is_default_for_new_products);

-- Las versiones vigentes o pasadas no cambian (los pedidos ya las usaron).
-- Las sesiones de administrador solo programan versiones desde hoy en adelante.
create or replace function private.guard_tax_profile_rates()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := private.store_today();
begin
  if tg_op in ('UPDATE', 'DELETE') and old.valid_from <= v_today then
    raise exception 'tax_rate_locked' using errcode = 'check_violation';
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    if (select auth.uid()) is not null and new.valid_from < v_today then
      raise exception 'tax_rate_backdated' using errcode = 'check_violation';
    end if;
    if tg_op = 'UPDATE' and new.tax_profile_id is distinct from old.tax_profile_id then
      raise exception 'tax_rate_locked' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  return old;
end;
$$;

revoke all on function private.guard_tax_profile_rates() from public, anon, authenticated;

create trigger tax_profile_rates_guard
before insert or update or delete on public.tax_profile_rates
for each row execute function private.guard_tax_profile_rates();

create trigger audit_tax_profile_rates
after insert or update or delete on public.tax_profile_rates
for each row execute function private.audit_trigger();

alter table public.tax_profile_rates enable row level security;
revoke all on public.tax_profile_rates from public, anon, authenticated;
grant select, insert, update, delete on public.tax_profile_rates to authenticated;

create policy tax_profile_rates_admin_read on public.tax_profile_rates
for select to authenticated using ((select private.has_permission('catalog.read')));
create policy tax_profile_rates_admin_insert on public.tax_profile_rates
for insert to authenticated with check ((select private.has_permission('tax.write')));
create policy tax_profile_rates_admin_update on public.tax_profile_rates
for update to authenticated
using ((select private.has_permission('tax.write'))) with check ((select private.has_permission('tax.write')));
create policy tax_profile_rates_admin_delete on public.tax_profile_rates
for delete to authenticated using ((select private.has_permission('tax.write')));

-- Tasa vigente hoy y próximo cambio programado, por perfil.
create view public.tax_profile_current_rates
with (security_invoker = true)
as
select tp.id as tax_profile_id,
       r.id as rate_id, r.valid_from, r.iva_treatment, r.iva_rate, r.ieps_rate,
       r.ieps_quota_cents, r.ieps_quota_measure, r.legal_basis,
       (select min(n.valid_from) from public.tax_profile_rates n
        where n.tax_profile_id = tp.id and n.valid_from > private.store_today()) as next_change_on
from public.tax_profiles tp
left join lateral (
  select x.* from public.tax_profile_rates x
  where x.tax_profile_id = tp.id and x.valid_from <= private.store_today()
  order by x.valid_from desc limit 1
) r on true;

revoke all on public.tax_profile_current_rates from public, anon, authenticated;
grant select on public.tax_profile_current_rates to authenticated, service_role;
grant execute on function private.store_today() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Productos: datos fiscales y revisión
-- ---------------------------------------------------------------------------

alter table public.products
  add column ieps_measure_per_unit numeric(10, 4) check (ieps_measure_per_unit > 0),
  add column sat_product_code text check (sat_product_code ~ '^[0-9]{8}$'),
  add column sat_unit_code text check (sat_unit_code ~ '^[A-Z0-9]{1,3}$'),
  add column tax_review_status text not null default 'pending'
    check (tax_review_status in ('pending', 'validated')),
  add column tax_review_notes text check (char_length(tax_review_notes) <= 2000),
  add column tax_reviewed_at timestamptz,
  add column tax_reviewed_by uuid references public.admin_users(id) on delete set null;

comment on column public.products.ieps_measure_per_unit is
  'Litros por unidad vendida, para IEPS por cuota por litro.';

-- Perfil predeterminado para productos nuevos y control de la revisión fiscal.
create or replace function private.products_tax_defaults()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin boolean := (select auth.uid()) is not null;
begin
  if tg_op = 'INSERT' and new.tax_profile_id is null then
    select id into new.tax_profile_id from public.tax_profiles
    where is_default_for_new_products and is_active limit 1;
  end if;

  if tg_op = 'UPDATE' and new.tax_profile_id is distinct from old.tax_profile_id
     and new.tax_review_status is not distinct from old.tax_review_status then
    -- Cambiar el perfil reabre la revisión, salvo que se valide en el mismo cambio.
    new.tax_review_status := 'pending';
  end if;

  if v_admin and (
    (tg_op = 'INSERT' and new.tax_review_status = 'validated')
    or (tg_op = 'UPDATE' and (
      new.tax_review_status = 'validated' and old.tax_review_status <> 'validated'
      or new.sat_product_code is distinct from old.sat_product_code
      or new.sat_unit_code is distinct from old.sat_unit_code
      or new.ieps_measure_per_unit is distinct from old.ieps_measure_per_unit
      or new.tax_review_notes is distinct from old.tax_review_notes))
  ) and not private.has_permission('tax.write') then
    raise exception 'Validar o editar datos fiscales del producto requiere tax.write'
      using errcode = 'insufficient_privilege';
  end if;

  if new.tax_review_status = 'validated'
     and (tg_op = 'INSERT' or old.tax_review_status <> 'validated' or new.tax_profile_id is distinct from old.tax_profile_id) then
    new.tax_reviewed_at := now();
    new.tax_reviewed_by := (select auth.uid());
  elsif new.tax_review_status = 'pending' then
    new.tax_reviewed_at := null;
    new.tax_reviewed_by := null;
  end if;
  return new;
end;
$$;

revoke all on function private.products_tax_defaults() from public, anon, authenticated;

create trigger products_tax_defaults
before insert or update on public.products
for each row execute function private.products_tax_defaults();

-- ---------------------------------------------------------------------------
-- 4. Entrega: datos CFDI del concepto
-- ---------------------------------------------------------------------------

alter table public.store_settings
  add column delivery_sat_product_code text check (delivery_sat_product_code ~ '^[0-9]{8}$'),
  add column delivery_sat_unit_code text check (delivery_sat_unit_code ~ '^[A-Z0-9]{1,3}$');

-- ---------------------------------------------------------------------------
-- 5. Fotografía fiscal del pedido (nulos en pedidos anteriores a 2000)
-- ---------------------------------------------------------------------------

alter table public.order_items
  add column tax_rate_valid_from date,
  add column ieps_quota_cents numeric(12, 4),
  add column ieps_quota_measure public.ieps_quota_measure,
  add column ieps_measure_per_unit numeric(10, 4),
  add column line_tax_base_cents bigint check (line_tax_base_cents >= 0),
  add column sat_product_code text,
  add column sat_unit_code text,
  add column sat_tax_object text;

alter table public.orders
  add column tax_base_cents bigint check (tax_base_cents >= 0),
  add column delivery_tax_profile_code text,
  add column delivery_iva_treatment public.tax_treatment,
  add column delivery_iva_rate numeric(6, 4),
  add column delivery_iva_cents bigint check (delivery_iva_cents >= 0),
  add column delivery_ieps_cents bigint check (delivery_ieps_cents >= 0),
  add column delivery_tax_base_cents bigint check (delivery_tax_base_cents >= 0),
  add column delivery_sat_product_code text,
  add column delivery_sat_unit_code text,
  add column delivery_sat_tax_object text;

-- ---------------------------------------------------------------------------
-- 6. Desglose de impuestos incluidos en un importe
--
--   importe = (base + IEPS) × (1 + IVA);  IEPS = cuota + base × tasa IEPS
--   IVA  = importe × t / (1 + t)          (el IEPS forma parte de la base del IVA)
--   IEPS ad valorem = (importe sin IVA − cuota) × r / (1 + r)
--   base = importe − IVA − cuota − IEPS ad valorem
--
-- Redondeo a centavo, mitad hacia arriba. Espejo: src/lib/business-rules/taxes.ts
-- ---------------------------------------------------------------------------

create or replace function private.split_line_taxes(
  p_amount_cents bigint,
  p_iva_rate numeric,
  p_ieps_rate numeric,
  p_quota_cents numeric,
  out iva_cents bigint,
  out ieps_cents bigint,
  out base_cents bigint
)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_quota bigint := round(coalesce(p_quota_cents, 0))::bigint;
  v_pre_iva bigint;
  v_ad_valorem bigint;
begin
  iva_cents := round(p_amount_cents * p_iva_rate / (1 + p_iva_rate))::bigint;
  v_pre_iva := p_amount_cents - iva_cents;
  v_ad_valorem := round((v_pre_iva - v_quota) * p_ieps_rate / (1 + p_ieps_rate))::bigint;
  ieps_cents := v_quota + v_ad_valorem;
  base_cents := v_pre_iva - ieps_cents;
  if base_cents < 0 then
    raise exception 'tax_quota_exceeds_price' using errcode = 'check_violation';
  end if;
end;
$$;

revoke all on function private.split_line_taxes(bigint, numeric, numeric, numeric) from public, anon, authenticated;

-- Cuota total de una línea según la medida del perfil.
create or replace function private.line_ieps_quota(
  p_quota_cents numeric, p_measure public.ieps_quota_measure, p_measure_per_unit numeric, p_quantity integer
)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case p_measure
    when 'unit' then p_quota_cents * p_quantity
    when 'liter' then p_quota_cents * p_measure_per_unit * p_quantity
    else 0 end;
$$;

revoke all on function private.line_ieps_quota(numeric, public.ieps_quota_measure, numeric, integer) from public, anon, authenticated;

-- ¿El producto se puede vender hoy? Perfil activo, no DEMO, con tasa vigente y,
-- si la cuota es por litro, con el contenido del producto capturado.
create or replace function private.product_tax_ready(p_product_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select tp.is_active and tp.code !~* '^DEMO[_-]' and r.valid_from is not null
           and (r.ieps_quota_measure is distinct from 'liter' or pr.ieps_measure_per_unit is not null)
    from public.products pr
    join public.tax_profiles tp on tp.id = pr.tax_profile_id
    left join lateral (
      select x.* from public.tax_profile_rates x
      where x.tax_profile_id = tp.id and x.valid_from <= private.store_today()
      order by x.valid_from desc limit 1
    ) r on true
    where pr.id = p_product_id), false);
$$;

revoke all on function private.product_tax_ready(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. Pedidos: tasa vigente, cuota de IEPS y fotografía fiscal (copia de 1500 con cambios)
-- ---------------------------------------------------------------------------

create or replace function private.create_order(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.orders%rowtype;
  v_settings public.store_settings%rowtype;
  v_slot public.delivery_slots%rowtype;
  v_source public.order_source := coalesce((p ->> 'source')::public.order_source, 'online');
  v_actor uuid := auth.uid();
  v_key uuid := (p ->> 'idempotency_key')::uuid;
  v_hash text := lower(p ->> 'access_token_hash');
  v_locale text := coalesce(p ->> 'locale', 'es');
  v_email text := lower(btrim(p #>> '{customer,email}'));
  v_name text := btrim(p #>> '{customer,name}');
  v_phone text := btrim(p #>> '{customer,phone}');
  v_delivery_date date := (p ->> 'delivery_date')::date;
  v_arrival date := (p #>> '{stay,arrival_date}')::date;
  v_departure date := (p #>> '{stay,departure_date}')::date;
  v_method text := p ->> 'payment_method';
  v_proof_channel text := nullif(p ->> 'proof_channel', '');
  v_override_reason text := nullif(btrim(coalesce(p ->> 'override_lead_time_reason', '')), '');
  v_coupon_code text := nullif(upper(btrim(coalesce(p ->> 'coupon_code', ''))), '');
  v_window_start timestamptz;
  v_window_end timestamptz;
  v_item jsonb;
  v_items jsonb := coalesce(p -> 'items', '[]'::jsonb);
  v_lines jsonb := '[]'::jsonb;
  v_line jsonb;
  v_product record;
  v_quantity integer;
  v_subtotal bigint := 0;
  v_eligible_subtotal bigint := 0;
  v_coupon public.coupons%rowtype;
  v_used integer;
  v_items_discount bigint := 0;
  v_delivery_fee bigint;
  v_coupon_value bigint := 0;
  v_largest integer;
  v_assigned bigint := 0;
  v_share bigint;
  v_customer_id uuid;
  v_order_id uuid := gen_random_uuid();
  v_order_number text;
  v_tax_iva bigint := 0;
  v_tax_ieps bigint := 0;
  v_taxes record;
  v_today date;
  v_tax_base bigint := 0;
  v_fee record;
  v_fee_code text;
  v_fee_treatment public.tax_treatment;
  v_fee_rate numeric;
  v_fee_iva bigint;
  v_fee_ieps bigint;
  v_fee_base bigint;
  v_fee_object text;
  v_rate numeric;
  v_payment_id uuid;
  v_payment_key uuid;
  v_provider public.payment_providers%rowtype;
  v_index integer := 0;
begin
  -- a. Idempotencia
  if v_key is null or v_hash is null or v_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  -- Doble envío simultáneo con la misma llave: el segundo espera al primero y
  -- recibe el mismo pedido (en lugar de un error por la llave única).
  perform pg_advisory_xact_lock(hashtextextended('create_order:' || v_key::text, 0));
  select * into v_existing from public.orders where idempotency_key = v_key;
  if found then
    if v_existing.access_token_hash <> v_hash then
      raise exception 'idempotency_conflict' using errcode = '23505';
    end if;
    select id, idempotency_key into v_payment_id, v_payment_key
    from public.payments where order_id = v_existing.id order by created_at desc limit 1;
    return jsonb_build_object(
      'order_id', v_existing.id, 'order_number', v_existing.order_number,
      'total_cents', v_existing.total_cents, 'payment_id', v_payment_id,
      'payment_idempotency_key', v_payment_key, 'payment_due_at', v_existing.payment_due_at,
      'created', false);
  end if;

  if v_source = 'admin' then
    perform private.require_permission('admin', 'orders.create');
  end if;

  -- Validaciones de formato
  if v_locale not in ('es', 'en') or v_email is null or v_name is null or v_phone is null
     or v_delivery_date is null or v_arrival is null or v_departure is null
     or jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) not between 1 and 60 then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if v_method not in ('mercadopago', 'bank_transfer') then
    raise exception 'payment_method_invalid' using errcode = '22023';
  end if;
  if v_method = 'bank_transfer' and coalesce(v_proof_channel, '') not in ('whatsapp', 'email') then
    raise exception 'proof_channel_required' using errcode = '22023';
  end if;

  select * into v_provider from public.payment_providers where code = v_method;
  if not found or not v_provider.is_enabled then
    raise exception 'payment_method_unavailable' using errcode = 'check_violation';
  end if;

  select * into v_settings from public.store_settings where id = 1;
  if not found then
    raise exception 'store_not_configured' using errcode = 'check_violation';
  end if;
  v_today := private.store_today();

  -- c. Estancia, horario, anticipación, días bloqueados y capacidad
  if v_departure < v_arrival then
    raise exception 'stay_invalid' using errcode = 'check_violation';
  end if;
  if v_delivery_date < v_arrival - 1 or v_delivery_date > v_departure then
    raise exception 'delivery_date_outside_stay' using errcode = 'check_violation';
  end if;

  select * into v_slot from public.delivery_slots
  where id = (p ->> 'delivery_slot_id')::uuid
  for update;
  if not found or not v_slot.is_active or v_slot.deleted_at is not null
     or not (extract(isodow from v_delivery_date)::smallint = any (v_slot.weekdays)) then
    raise exception 'delivery_slot_unavailable' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.delivery_blackout_dates b where b.date = v_delivery_date) then
    raise exception 'delivery_date_blocked' using errcode = 'check_violation';
  end if;

  v_window_start := (v_delivery_date + v_slot.start_time) at time zone v_settings.timezone;
  v_window_end := (v_delivery_date + v_slot.end_time) at time zone v_settings.timezone;

  if v_window_start < now() + make_interval(hours => v_settings.min_lead_hours) then
    if v_source = 'admin' and v_override_reason is not null then
      perform private.require_permission('admin', 'orders.override_lead_time');
    else
      raise exception 'lead_time_not_met' using errcode = 'check_violation';
    end if;
  end if;

  if v_slot.max_orders is not null and (
    select count(*) from public.orders o
    where o.delivery_date = v_delivery_date and o.delivery_slot_id = v_slot.id and o.status <> 'cancelled'
  ) >= v_slot.max_orders then
    raise exception 'delivery_slot_full' using errcode = 'check_violation';
  end if;

  -- b/d. Productos: precio, disponibilidad e impuestos actuales
  for v_item in select value from jsonb_array_elements(v_items) loop
    v_quantity := (v_item ->> 'quantity')::integer;
    if v_quantity is null or v_quantity not between 1 and 99 then
      raise exception 'quantity_invalid' using errcode = 'check_violation';
    end if;
    if (select count(*) from jsonb_array_elements(v_items) e where e.value ->> 'product_id' = v_item ->> 'product_id') > 1 then
      raise exception 'duplicate_product' using errcode = 'check_violation';
    end if;

    select pr.*, c.name_es as category_name_es, c.parent_id as category_parent_id,
           tp.code as tax_code, tp.is_active as tax_active, tp.sat_tax_object,
           r.valid_from as tax_valid_from, r.iva_treatment, r.iva_rate, r.ieps_rate,
           r.ieps_quota_cents, r.ieps_quota_measure,
           (select pi.storage_path from public.product_images pi
            where pi.product_id = pr.id order by pi.is_primary desc, pi.sort_order limit 1) as image_path
    into v_product
    from public.products pr
    join public.categories c on c.id = pr.category_id
    join public.tax_profiles tp on tp.id = pr.tax_profile_id
    left join lateral (
      select x.* from public.tax_profile_rates x
      where x.tax_profile_id = tp.id and x.valid_from <= v_today
      order by x.valid_from desc limit 1
    ) r on true
    where pr.id = (v_item ->> 'product_id')::uuid;

    if not found or not v_product.is_active or v_product.deleted_at is not null
       or v_product.availability <> 'available' or not private.category_is_visible(v_product.category_id) then
      raise exception 'product_unavailable: %', v_item ->> 'product_id' using errcode = 'check_violation';
    end if;
    if v_product.max_per_order is not null and v_quantity > v_product.max_per_order then
      raise exception 'quantity_above_limit: %', v_item ->> 'product_id' using errcode = 'check_violation';
    end if;
    -- Perfil activo, no DEMO y con tasa vigente; la cuota por litro exige el contenido.
    if not v_product.tax_active or v_product.tax_valid_from is null or v_product.tax_code ~* '^DEMO[_-]'
       or (v_product.ieps_quota_measure = 'liter' and v_product.ieps_measure_per_unit is null) then
      raise exception 'tax_profile_not_ready: %', v_item ->> 'product_id' using errcode = 'check_violation';
    end if;

    v_lines := v_lines || jsonb_build_object(
      'product_id', v_product.id,
      'category_id', v_product.category_id,
      'category_parent_id', v_product.category_parent_id,
      'name_es', v_product.name_es, 'name_en', v_product.name_en,
      'unit_es', v_product.unit_label_es, 'unit_en', v_product.unit_label_en,
      'sku', v_product.sku, 'category_name_es', v_product.category_name_es,
      'image_path', v_product.image_path,
      'quantity', v_quantity, 'unit_price', v_product.price_cents,
      'subtotal', v_product.price_cents * v_quantity,
      'tax_code', v_product.tax_code, 'iva_treatment', v_product.iva_treatment,
      'iva_rate', v_product.iva_rate, 'ieps_rate', v_product.ieps_rate,
      'tax_valid_from', v_product.tax_valid_from,
      'ieps_quota_cents', v_product.ieps_quota_cents, 'ieps_quota_measure', v_product.ieps_quota_measure,
      'ieps_measure_per_unit', v_product.ieps_measure_per_unit,
      'ieps_quota_total', private.line_ieps_quota(v_product.ieps_quota_cents, v_product.ieps_quota_measure,
                                                  v_product.ieps_measure_per_unit, v_quantity),
      'sat_product_code', v_product.sat_product_code, 'sat_unit_code', v_product.sat_unit_code,
      'sat_tax_object', v_product.sat_tax_object,
      'eligible', true, 'discount', 0);
    v_subtotal := v_subtotal + v_product.price_cents * v_quantity;
  end loop;

  v_delivery_fee := v_settings.delivery_fee_cents;

  -- d. Cupón (bloqueo de la fila; conteo dentro de la transacción)
  if v_coupon_code is not null then
    select * into v_coupon from public.coupons
    where code = v_coupon_code::extensions.citext and deleted_at is null
    for update;

    if not found or not v_coupon.is_active
       or (v_coupon.starts_at is not null and now() < v_coupon.starts_at)
       or (v_coupon.ends_at is not null and now() >= v_coupon.ends_at) then
      raise exception 'coupon_invalid' using errcode = 'check_violation';
    end if;

    if v_coupon.applies_to <> 'order' then
      select coalesce(jsonb_agg(
        l.value || jsonb_build_object('eligible', exists (
          select 1 from public.coupon_targets t
          where t.coupon_id = v_coupon.id and (
            (v_coupon.applies_to = 'products' and t.product_id = (l.value ->> 'product_id')::uuid)
            or (v_coupon.applies_to = 'categories' and t.category_id in (
              (l.value ->> 'category_id')::uuid, (l.value ->> 'category_parent_id')::uuid))
          )))
        order by l.ordinality), '[]'::jsonb)
      into v_lines
      from jsonb_array_elements(v_lines) with ordinality l;
    end if;

    select coalesce(sum((l ->> 'subtotal')::bigint), 0) into v_eligible_subtotal
    from jsonb_array_elements(v_lines) l where (l ->> 'eligible')::boolean;

    if v_eligible_subtotal = 0 or v_subtotal < v_coupon.min_items_subtotal_cents then
      raise exception 'coupon_invalid' using errcode = 'check_violation';
    end if;

    if v_coupon.max_redemptions is not null then
      select count(*) into v_used from public.coupon_redemptions
      where coupon_id = v_coupon.id and status in ('reserved', 'confirmed');
      if v_used >= v_coupon.max_redemptions then
        raise exception 'coupon_invalid' using errcode = 'check_violation';
      end if;
    end if;
    if v_coupon.max_redemptions_per_email is not null then
      select count(*) into v_used from public.coupon_redemptions
      where coupon_id = v_coupon.id and customer_email = v_email::extensions.citext
        and status in ('reserved', 'confirmed');
      if v_used >= v_coupon.max_redemptions_per_email then
        raise exception 'coupon_invalid' using errcode = 'check_violation';
      end if;
    end if;

    if v_coupon.discount_type = 'percentage' then
      v_items_discount := round(v_eligible_subtotal * v_coupon.percent_off / 100)::bigint;
      if v_coupon.max_discount_cents is not null then
        v_items_discount := least(v_items_discount, v_coupon.max_discount_cents);
      end if;
      v_items_discount := least(v_items_discount, v_eligible_subtotal);
      v_coupon_value := v_items_discount;
    elsif v_coupon.discount_type = 'fixed_amount' then
      v_items_discount := least(v_coupon.amount_off_cents, v_eligible_subtotal);
      v_coupon_value := v_items_discount;
    else
      v_coupon_value := v_delivery_fee;
      v_delivery_fee := 0;
    end if;

    -- Reparto proporcional; el sobrante va a la línea elegible de mayor importe.
    if v_items_discount > 0 then
      select l.ordinality::integer into v_largest
      from jsonb_array_elements(v_lines) with ordinality l
      where (l.value ->> 'eligible')::boolean
      order by (l.value ->> 'subtotal')::bigint desc, l.ordinality
      limit 1;

      for v_index in 0 .. jsonb_array_length(v_lines) - 1 loop
        v_line := v_lines -> v_index;
        if (v_line ->> 'eligible')::boolean then
          v_share := floor(v_items_discount * (v_line ->> 'subtotal')::numeric / v_eligible_subtotal)::bigint;
          v_lines := jsonb_set(v_lines, array[v_index::text, 'discount'], to_jsonb(v_share));
          v_assigned := v_assigned + v_share;
        end if;
      end loop;
      v_lines := jsonb_set(v_lines, array[(v_largest - 1)::text, 'discount'],
        to_jsonb((v_lines -> (v_largest - 1) ->> 'discount')::bigint + v_items_discount - v_assigned));
    end if;
  end if;

  -- e. Cliente por correo
  insert into public.customers (email, full_name, phone, preferred_locale, marketing_opt_in)
  values (v_email, v_name, v_phone, v_locale, coalesce((p ->> 'marketing_opt_in')::boolean, false))
  on conflict (email) do update set
    full_name = excluded.full_name,
    phone = excluded.phone,
    preferred_locale = excluded.preferred_locale,
    marketing_opt_in = public.customers.marketing_opt_in or excluded.marketing_opt_in,
    anonymized_at = null
  returning id into v_customer_id;

  -- f/g. Pedido
  v_order_number := v_settings.order_number_prefix || lpad(nextval('private.order_number_seq')::text, 6, '0');

  -- Tarifa de entrega: perfil propio obligatorio, activo, no DEMO y con tasa vigente.
  if v_delivery_fee > 0 then
    select tp.code, tp.is_active, tp.sat_tax_object, r.valid_from, r.iva_treatment, r.iva_rate, r.ieps_rate
    into v_fee
    from public.tax_profiles tp
    left join lateral (
      select x.* from public.tax_profile_rates x
      where x.tax_profile_id = tp.id and x.valid_from <= v_today
      order by x.valid_from desc limit 1
    ) r on true
    where tp.id = v_settings.delivery_fee_tax_profile_id;
    if not found or not v_fee.is_active or v_fee.valid_from is null or v_fee.code ~* '^DEMO[_-]' then
      raise exception 'tax_profile_not_ready: delivery' using errcode = 'check_violation';
    end if;
    select * into v_taxes from private.split_line_taxes(v_delivery_fee, v_fee.iva_rate, v_fee.ieps_rate, 0);
    v_fee_code := v_fee.code;
    v_fee_treatment := v_fee.iva_treatment;
    v_fee_rate := v_fee.iva_rate;
    v_fee_object := v_fee.sat_tax_object;
    v_fee_iva := v_taxes.iva_cents;
    v_fee_ieps := v_taxes.ieps_cents;
    v_fee_base := v_taxes.base_cents;
    v_tax_iva := v_taxes.iva_cents;
    v_tax_ieps := v_taxes.ieps_cents;
    v_tax_base := v_taxes.base_cents;
  end if;

  if p ->> 'display_currency' = 'USD' then
    select r.mxn_per_unit into v_rate from public.exchange_rates r
    where r.quote_currency = 'USD' and r.effective_from <= now()
    order by r.effective_from desc limit 1;
  end if;

  insert into public.orders (
    id, order_number, source, created_by, idempotency_key, access_token_hash, customer_id, locale,
    customer_name, customer_email, customer_phone,
    property_name, delivery_address, arrival_date, arrival_time, departure_date, guests, delivery_instructions,
    delivery_date, delivery_slot_id, delivery_slot_label_es, delivery_slot_label_en,
    delivery_window_start, delivery_window_end,
    items_subtotal_cents, discount_cents, delivery_fee_cents, total_cents, tax_iva_cents, tax_ieps_cents,
    display_currency, exchange_rate_snapshot, coupon_id, coupon_code_snapshot, payment_due_at, internal_notes
  ) values (
    v_order_id, v_order_number, v_source, case when v_source = 'admin' then v_actor end, v_key, v_hash,
    v_customer_id, v_locale,
    v_name, v_email, v_phone,
    btrim(p #>> '{stay,property_name}'), btrim(p #>> '{stay,delivery_address}'), v_arrival,
    nullif(p #>> '{stay,arrival_time}', '')::time, v_departure,
    nullif(p #>> '{stay,guests}', '')::smallint, nullif(btrim(coalesce(p #>> '{stay,instructions}', '')), ''),
    v_delivery_date, v_slot.id, v_slot.label_es, v_slot.label_en, v_window_start, v_window_end,
    v_subtotal, v_items_discount, v_delivery_fee, v_subtotal - v_items_discount + v_delivery_fee, 0, 0,
    case when p ->> 'display_currency' in ('MXN', 'USD') then p ->> 'display_currency' end, v_rate,
    v_coupon.id, case when v_coupon.id is not null then v_coupon.code::text end,
    now() + make_interval(hours => v_settings.unpaid_order_expiry_hours),
    case when v_override_reason is not null then 'Excepción de anticipación: ' || v_override_reason end
  );

  for v_index in 0 .. jsonb_array_length(v_lines) - 1 loop
    v_line := v_lines -> v_index;
    select * into v_taxes from private.split_line_taxes(
      (v_line ->> 'subtotal')::bigint - (v_line ->> 'discount')::bigint,
      (v_line ->> 'iva_rate')::numeric, (v_line ->> 'ieps_rate')::numeric,
      (v_line ->> 'ieps_quota_total')::numeric);

    insert into public.order_items (
      order_id, line_number, product_id, product_name_es, product_name_en, unit_label_es, unit_label_en,
      sku, category_name_es, image_path, quantity, unit_price_cents, line_subtotal_cents,
      line_discount_cents, line_total_cents, tax_profile_code, iva_treatment, iva_rate, ieps_rate,
      line_iva_cents, line_ieps_cents, tax_rate_valid_from, ieps_quota_cents, ieps_quota_measure,
      ieps_measure_per_unit, line_tax_base_cents, sat_product_code, sat_unit_code, sat_tax_object
    ) values (
      v_order_id, v_index + 1, (v_line ->> 'product_id')::uuid, v_line ->> 'name_es', v_line ->> 'name_en',
      v_line ->> 'unit_es', v_line ->> 'unit_en', v_line ->> 'sku', v_line ->> 'category_name_es',
      v_line ->> 'image_path', (v_line ->> 'quantity')::integer, (v_line ->> 'unit_price')::bigint,
      (v_line ->> 'subtotal')::bigint, (v_line ->> 'discount')::bigint,
      (v_line ->> 'subtotal')::bigint - (v_line ->> 'discount')::bigint,
      v_line ->> 'tax_code', (v_line ->> 'iva_treatment')::public.tax_treatment,
      (v_line ->> 'iva_rate')::numeric, (v_line ->> 'ieps_rate')::numeric,
      v_taxes.iva_cents, v_taxes.ieps_cents,
      (v_line ->> 'tax_valid_from')::date,
      case when (v_line ->> 'ieps_quota_measure') is not null then (v_line ->> 'ieps_quota_cents')::numeric end,
      (v_line ->> 'ieps_quota_measure')::public.ieps_quota_measure,
      (v_line ->> 'ieps_measure_per_unit')::numeric,
      v_taxes.base_cents, v_line ->> 'sat_product_code', v_line ->> 'sat_unit_code', v_line ->> 'sat_tax_object'
    );
    v_tax_iva := v_tax_iva + v_taxes.iva_cents;
    v_tax_ieps := v_tax_ieps + v_taxes.ieps_cents;
    v_tax_base := v_tax_base + v_taxes.base_cents;
  end loop;

  update public.orders set
    tax_iva_cents = v_tax_iva, tax_ieps_cents = v_tax_ieps, tax_base_cents = v_tax_base,
    delivery_tax_profile_code = v_fee_code, delivery_iva_treatment = v_fee_treatment,
    delivery_iva_rate = v_fee_rate, delivery_iva_cents = v_fee_iva, delivery_ieps_cents = v_fee_ieps,
    delivery_tax_base_cents = v_fee_base,
    delivery_sat_product_code = case when v_fee_code is not null then v_settings.delivery_sat_product_code end,
    delivery_sat_unit_code = case when v_fee_code is not null then v_settings.delivery_sat_unit_code end,
    delivery_sat_tax_object = v_fee_object
  where id = v_order_id;

  insert into public.deliveries (order_id) values (v_order_id);

  if v_coupon.id is not null then
    insert into public.coupon_redemptions (coupon_id, order_id, customer_email, discount_cents)
    values (v_coupon.id, v_order_id, v_email, v_coupon_value);
  end if;

  insert into public.order_status_history (order_id, from_status, to_status, changed_by, source, reason)
  values (v_order_id, null, 'pending_payment',
          case when v_source = 'admin' then v_actor end,
          case when v_source = 'admin' then 'admin'::public.actor_source else 'customer'::public.actor_source end,
          null);

  insert into public.payments (order_id, provider_code, method, amount_cents, proof_channel)
  values (v_order_id, v_method,
          case when v_method = 'mercadopago' then 'checkout_pro' else 'bank_transfer' end,
          v_subtotal - v_items_discount + v_delivery_fee,
          case when v_method = 'bank_transfer' then v_proof_channel end)
  returning id, idempotency_key into v_payment_id, v_payment_key;

  return jsonb_build_object(
    'order_id', v_order_id, 'order_number', v_order_number,
    'total_cents', v_subtotal - v_items_discount + v_delivery_fee,
    'payment_id', v_payment_id, 'payment_idempotency_key', v_payment_key,
    'payment_due_at', now() + make_interval(hours => v_settings.unpaid_order_expiry_hours),
    'created', true);
end;
$$;


revoke all on function private.create_order(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8. Sustituciones: el sustituto debe poder venderse (copia de 1600 con cambios)
-- ---------------------------------------------------------------------------

-- Importe de una línea sustituta: conserva el descuento proporcional de la
-- línea original (cupón), para que la suma de líneas iguale lo cobrado.
create or replace function private.substitute_line_total(p_new_subtotal bigint, p_old_subtotal bigint, p_old_discount bigint)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select p_new_subtotal - least(p_new_subtotal, case when p_old_subtotal > 0
    then round(p_new_subtotal::numeric * p_old_discount / p_old_subtotal)::bigint else 0 end);
$$;

revoke all on function private.substitute_line_total(bigint, bigint, bigint) from public, anon, authenticated;

create or replace function private.propose_substitution(
  p_item_id uuid, p_product_id uuid, p_quantity integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('admin', 'orders.operate');
  v_item public.order_items%rowtype;
  v_order public.orders%rowtype;
  v_product public.products%rowtype;
  v_hours integer;
  v_id uuid;
  v_new_total bigint;
begin
  select * into v_item from public.order_items where id = p_item_id;
  if not found then
    raise exception 'item_not_found' using errcode = 'P0002';
  end if;
  select * into v_order from public.orders where id = v_item.order_id for update;
  select * into v_item from public.order_items where id = p_item_id for update;

  if v_order.status not in ('preparing', 'awaiting_substitution_approval') then
    raise exception 'order_not_in_preparation' using errcode = 'check_violation';
  end if;
  if v_item.status not in ('pending', 'unavailable') then
    raise exception 'itemNotSubstitutable' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.substitution_requests where order_item_id = p_item_id and status = 'pending') then
    raise exception 'substitutionAlreadyOpen' using errcode = 'check_violation';
  end if;

  if p_product_id is not null then
    select * into v_product from public.products where id = p_product_id;
    if not found or not v_product.is_active or v_product.deleted_at is not null or v_product.availability <> 'available' then
      raise exception 'product_unavailable' using errcode = 'check_violation';
    end if;
    if p_quantity is null or p_quantity not between 1 and 99 then
      raise exception 'invalidQuantity' using errcode = 'check_violation';
    end if;
    if not private.product_tax_ready(v_product.id) then
      raise exception 'tax_profile_not_ready' using errcode = 'check_violation';
    end if;
    if v_product.price_cents * p_quantity > v_item.line_subtotal_cents then
      raise exception 'substituteMoreExpensive' using errcode = 'check_violation';
    end if;
    v_new_total := private.substitute_line_total(v_product.price_cents * p_quantity, v_item.line_subtotal_cents, v_item.line_discount_cents);
  end if;

  select substitution_response_hours into v_hours from public.store_settings where id = 1;

  insert into public.substitution_requests (
    order_id, order_item_id, proposed_product_id, proposed_name_es, proposed_name_en,
    proposed_unit_label_es, proposed_unit_label_en, proposed_quantity, proposed_unit_price_cents,
    price_difference_cents, requested_by, expires_at
  ) values (
    v_order.id, p_item_id, v_product.id, v_product.name_es, v_product.name_en,
    v_product.unit_label_es, v_product.unit_label_en,
    case when v_product.id is not null then p_quantity end, v_product.price_cents,
    -- Contra lo pagado en la línea (con su descuento), para que reembolso y desglose cuadren.
    case when v_product.id is not null then v_new_total - v_item.line_total_cents
         else -v_item.line_total_cents end,
    v_actor, now() + make_interval(hours => v_hours)
  ) returning id into v_id;

  update public.order_items set status = 'unavailable' where id = p_item_id and status = 'pending';

  if v_order.status = 'preparing' then
    perform private.transition_order_status(v_order.id, 'awaiting_substitution_approval', 'system', null);
  end if;
  return v_id;
end;
$$;


create or replace function private.apply_substitution_outcome(p_request_id uuid, p_source public.actor_source)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.substitution_requests%rowtype;
  v_item public.order_items%rowtype;
  v_product record;
  v_taxes record;
  v_refund bigint;
  v_order public.orders%rowtype;
  v_new_subtotal bigint;
  v_new_total bigint;
begin
  select * into v_request from public.substitution_requests where id = p_request_id;
  select * into v_item from public.order_items where id = v_request.order_item_id for update;
  select * into v_order from public.orders where id = v_request.order_id;

  if v_request.status = 'approved' and v_request.proposed_quantity is not null then
    select pr.sku, c.name_es as category_name_es, tp.code, tp.sat_tax_object,
           r.valid_from as tax_valid_from, r.iva_treatment, r.iva_rate, r.ieps_rate,
           r.ieps_quota_cents, r.ieps_quota_measure, pr.ieps_measure_per_unit,
           pr.sat_product_code, pr.sat_unit_code,
           (select pi.storage_path from public.product_images pi
            where pi.product_id = pr.id order by pi.is_primary desc, pi.sort_order limit 1) as image_path
    into v_product
    from public.products pr
    join public.categories c on c.id = pr.category_id
    join public.tax_profiles tp on tp.id = pr.tax_profile_id
    left join lateral (
      select x.* from public.tax_profile_rates x
      where x.tax_profile_id = tp.id and x.valid_from <= private.store_today()
      order by x.valid_from desc limit 1
    ) r on true
    where pr.id = v_request.proposed_product_id;
    if not found then
      raise exception 'substitute_product_missing' using errcode = 'check_violation';
    end if;
    if not private.product_tax_ready(v_request.proposed_product_id) then
      raise exception 'tax_profile_not_ready' using errcode = 'check_violation';
    end if;

    v_new_subtotal := v_request.proposed_unit_price_cents * v_request.proposed_quantity;
    v_new_total := private.substitute_line_total(v_new_subtotal, v_item.line_subtotal_cents, v_item.line_discount_cents);
    select * into v_taxes from private.split_line_taxes(
      v_new_total, v_product.iva_rate, v_product.ieps_rate,
      private.line_ieps_quota(v_product.ieps_quota_cents, v_product.ieps_quota_measure,
                              v_product.ieps_measure_per_unit, v_request.proposed_quantity));

    update public.order_items set status = 'substituted' where id = v_item.id;
    insert into public.order_items (
      order_id, line_number, product_id, product_name_es, product_name_en, unit_label_es, unit_label_en,
      sku, category_name_es, image_path, quantity, unit_price_cents, line_subtotal_cents, line_discount_cents,
      line_total_cents, tax_profile_code, iva_treatment, iva_rate, ieps_rate, line_iva_cents, line_ieps_cents,
      status, substitutes_item_id, tax_rate_valid_from, ieps_quota_cents, ieps_quota_measure,
      ieps_measure_per_unit, line_tax_base_cents, sat_product_code, sat_unit_code, sat_tax_object
    ) values (
      v_item.order_id,
      (select max(line_number) + 1 from public.order_items where order_id = v_item.order_id),
      v_request.proposed_product_id, v_request.proposed_name_es, v_request.proposed_name_en,
      v_request.proposed_unit_label_es, v_request.proposed_unit_label_en, v_product.sku, v_product.category_name_es,
      v_product.image_path, v_request.proposed_quantity, v_request.proposed_unit_price_cents,
      v_new_subtotal, v_new_subtotal - v_new_total, v_new_total,
      v_product.code, v_product.iva_treatment, v_product.iva_rate, v_product.ieps_rate,
      v_taxes.iva_cents, v_taxes.ieps_cents, 'pending', v_item.id,
      v_product.tax_valid_from,
      case when v_product.ieps_quota_measure is not null then v_product.ieps_quota_cents end,
      v_product.ieps_quota_measure, v_product.ieps_measure_per_unit, v_taxes.base_cents,
      v_product.sat_product_code, v_product.sat_unit_code, v_product.sat_tax_object
    );
    v_refund := least(v_item.line_total_cents, greatest(0, v_item.line_total_cents - v_new_total));
  else
    update public.order_items set status = 'removed' where id = v_item.id;
    v_refund := v_item.line_total_cents;
  end if;

  if v_refund > 0 and exists (
    select 1 from public.payments p
    where p.order_id = v_item.order_id and p.status in ('approved', 'partially_refunded')
  ) then
    perform private.request_refund(
      v_item.order_id, v_refund,
      case when v_request.status = 'approved' then 'Sustitución de menor importe: ' else 'Artículo retirado: ' end
        || v_item.product_name_es,
      v_request.id,
      case when p_source = 'admin' then 'admin'::public.actor_source else 'system'::public.actor_source end);
  end if;

  if v_order.status = 'awaiting_substitution_approval' and not exists (
    select 1 from public.substitution_requests r where r.order_id = v_order.id and r.status = 'pending'
  ) then
    perform private.transition_order_status(v_order.id, 'preparing', 'system', null);
  end if;
end;
$$;


revoke all on function private.propose_substitution(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function private.apply_substitution_outcome(uuid, public.actor_source) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 9. Conceptos fiscales por pedido (base para un futuro CFDI)
--
-- Solo lectura con los permisos de quien consulta (orders.read). Incluye las
-- líneas vigentes (no retiradas ni sustituidas) y la entrega. No emite CFDI.
-- ---------------------------------------------------------------------------

create view public.order_tax_lines
with (security_invoker = true)
as
select o.id as order_id, o.order_number, o.status as order_status,
       'item'::text as line_kind, oi.line_number,
       oi.product_name_es as description, oi.sku,
       oi.quantity, oi.unit_price_cents, oi.line_discount_cents as discount_cents,
       oi.line_total_cents as amount_cents, oi.line_tax_base_cents as tax_base_cents,
       oi.iva_treatment, oi.iva_rate, oi.line_iva_cents as iva_cents,
       oi.ieps_rate, oi.ieps_quota_cents, oi.ieps_quota_measure, oi.line_ieps_cents as ieps_cents,
       oi.tax_profile_code, oi.tax_rate_valid_from, oi.sat_product_code, oi.sat_unit_code, oi.sat_tax_object
from public.orders o
join public.order_items oi on oi.order_id = o.id
where oi.status in ('pending', 'purchased')
union all
select o.id, o.order_number, o.status,
       'delivery', null,
       'Servicio de entrega', null,
       1, o.delivery_fee_cents, 0,
       o.delivery_fee_cents, o.delivery_tax_base_cents,
       o.delivery_iva_treatment, o.delivery_iva_rate, o.delivery_iva_cents,
       null, null, null, o.delivery_ieps_cents,
       o.delivery_tax_profile_code, null, o.delivery_sat_product_code, o.delivery_sat_unit_code, o.delivery_sat_tax_object
from public.orders o
where o.delivery_fee_cents > 0;

revoke all on public.order_tax_lines from public, anon, authenticated;
grant select on public.order_tax_lines to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Catálogo público: solo productos que se pueden vender. Un producto con perfil
-- DEMO, inactivo, sin tasa vigente o sin litros (cuota por litro) no se muestra:
-- de lo contrario el cliente lo agrega y el pedido falla en el checkout.
-- product_tax_ready solo devuelve un booleano (security definer, search_path fijo).
-- ---------------------------------------------------------------------------

grant execute on function private.product_tax_ready(uuid) to anon, authenticated;

create or replace view public.public_catalog_products
with (security_invoker = true)
as
select
  p.id,
  p.category_id,
  p.slug,
  p.sku,
  p.name_es,
  p.name_en,
  p.description_es,
  p.description_en,
  p.brand,
  p.unit_label_es,
  p.unit_label_en,
  p.price_cents,
  p.compare_at_price_cents,
  p.availability,
  p.max_per_order,
  p.sort_order,
  p.search_text,
  img.storage_path as primary_image_path,
  img.alt_es as primary_image_alt_es,
  img.alt_en as primary_image_alt_en,
  img.width as primary_image_width,
  img.height as primary_image_height
from public.products p
left join public.product_images img
  on img.product_id = p.id
  and img.is_primary
where p.deleted_at is null
  and p.is_active
  and p.availability <> 'discontinued'
  and private.category_is_visible(p.category_id)
  and private.product_tax_ready(p.id);

revoke all on public.public_catalog_products from public, anon, authenticated;
grant select on public.public_catalog_products to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Pedido para el cliente: agrega el IEPS incluido (copia de 1600 + tax_ieps_cents)
-- ---------------------------------------------------------------------------

create or replace function private.get_order_for_customer(p_order_number text, p_token_hash text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'order_id', o.id,
    'order_number', o.order_number,
    'status', o.status,
    'payment_status', o.payment_status,
    'locale', o.locale,
    'customer_name', o.customer_name,
    'property_name', o.property_name,
    'delivery_date', o.delivery_date,
    'delivery_slot_label_es', o.delivery_slot_label_es,
    'delivery_slot_label_en', o.delivery_slot_label_en,
    'delivery_window_start', o.delivery_window_start,
    'delivery_window_end', o.delivery_window_end,
    'items_subtotal_cents', o.items_subtotal_cents,
    'discount_cents', o.discount_cents,
    'delivery_fee_cents', o.delivery_fee_cents,
    'total_cents', o.total_cents,
    'tax_iva_cents', o.tax_iva_cents,
    'tax_ieps_cents', o.tax_ieps_cents,
    'coupon_code', o.coupon_code_snapshot,
    'placed_at', o.placed_at,
    'payment_due_at', o.payment_due_at,
    'paid_at', o.paid_at,
    'delivered_at', o.delivered_at,
    'cancelled_at', o.cancelled_at,
    'payment', (
      select jsonb_build_object('provider_code', p.provider_code, 'status', p.status, 'proof_channel', p.proof_channel)
      from public.payments p where p.order_id = o.id order by p.created_at desc limit 1),
    'refunded_cents', (
      select coalesce(sum(r.amount_cents), 0) from public.refunds r where r.order_id = o.id and r.status = 'succeeded'),
    'items', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', i.id, 'line_number', i.line_number,
        'name_es', i.product_name_es, 'name_en', i.product_name_en,
        'unit_es', i.unit_label_es, 'unit_en', i.unit_label_en,
        'image_path', i.image_path, 'quantity', i.quantity,
        'unit_price_cents', i.unit_price_cents, 'line_total_cents', i.line_total_cents,
        'status', i.status, 'substitutes_item_id', i.substitutes_item_id
      ) order by i.line_number), '[]'::jsonb)
      from public.order_items i where i.order_id = o.id),
    'substitutions', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'order_item_id', s.order_item_id, 'status', s.status,
        'proposed_name_es', s.proposed_name_es, 'proposed_name_en', s.proposed_name_en,
        'proposed_unit_es', s.proposed_unit_label_es, 'proposed_unit_en', s.proposed_unit_label_en,
        'proposed_quantity', s.proposed_quantity, 'proposed_unit_price_cents', s.proposed_unit_price_cents,
        'price_difference_cents', s.price_difference_cents, 'expires_at', s.expires_at
      ) order by s.requested_at), '[]'::jsonb)
      from public.substitution_requests s where s.order_id = o.id),
    'history', (
      select coalesce(jsonb_agg(jsonb_build_object('status', h.to_status, 'at', h.created_at) order by h.created_at), '[]'::jsonb)
      from public.order_status_history h where h.order_id = o.id)
  )
  from public.orders o
  where o.order_number = p_order_number
    and o.access_token_hash = lower(p_token_hash)
    and (o.delivered_at is null or o.delivered_at > now() - interval '30 days');
$$;

commit;
