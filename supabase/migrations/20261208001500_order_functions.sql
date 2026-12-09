-- ===========================================================================
-- Vacation Pantry · Etapas C y D · Funciones de pedidos y pagos
-- (V2 7.2, 7.3, 7.5, 8.1–8.6; migraciones 11 y 12)
-- PENDIENTE DE AUTORIZACIÓN: no se ha ejecutado.
--
-- Toda la lógica vive en el esquema private (no expuesto). Se exponen dos
-- familias de envoltorios en public:
--   public.store_*  → solo service_role (servidor con SUPABASE_SECRET_KEY).
--   public.admin_*  → authenticated; cada función privada valida el permiso
--                     con private.has_permission (security definer).
-- La tarea programada de vencimiento queda lista pero NO se agenda (D-06).
-- ===========================================================================

begin;

-- ---------------------------------------------------------------------------
-- Utilidades
-- ---------------------------------------------------------------------------

-- Desglose de impuestos desde un importe con impuestos incluidos (V2 16.1).
create or replace function private.split_included_taxes(
  p_amount_cents bigint,
  p_iva_rate numeric,
  p_ieps_rate numeric,
  out iva_cents bigint,
  out ieps_cents bigint
)
language sql
immutable
set search_path = ''
as $$
  select
    round(p_amount_cents * p_iva_rate / (1 + p_iva_rate))::bigint,
    round(p_amount_cents / (1 + p_iva_rate) * p_ieps_rate / (1 + p_ieps_rate))::bigint;
$$;

-- Exige un permiso cuando la acción la hace un administrador.
create or replace function private.require_permission(p_source public.actor_source, p_permission text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if p_source = 'admin' then
    if v_actor is null or not private.has_permission(p_permission) then
      raise exception 'permission_denied: %', p_permission using errcode = '42501';
    end if;
  end if;
  return v_actor;
end;
$$;

-- Resumen del estado de pago del pedido (V2 8.1).
create or replace function private.sync_order_payment_status(p_order_id uuid)
returns public.payment_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.payment_status;
begin
  select p.status into v_status
  from public.payments p
  where p.order_id = p_order_id
    and p.status in ('approved', 'partially_refunded', 'refunded')
  order by p.approved_at desc nulls last
  limit 1;

  if v_status is null then
    select p.status into v_status
    from public.payments p
    where p.order_id = p_order_id
    order by p.created_at desc
    limit 1;
  end if;

  v_status := coalesce(v_status, 'pending');
  update public.orders set payment_status = v_status
  where id = p_order_id and payment_status is distinct from v_status;
  return v_status;
end;
$$;

-- ---------------------------------------------------------------------------
-- Transiciones del pedido (V2 7.1 y 7.3)
-- ---------------------------------------------------------------------------

create or replace function private.transition_order_status(
  p_order_id uuid,
  p_to public.order_status,
  p_source public.actor_source,
  p_reason text default null
)
returns public.order_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_actor uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_permission text;
  v_refundable bigint;
  v_payment public.payments%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;

  if v_order.status = p_to then
    return v_order.status;
  end if;
  if v_order.status in ('delivered', 'cancelled') then
    raise exception 'order_final_state' using errcode = 'check_violation';
  end if;

  -- Tabla de transiciones permitidas y permiso requerido (V2 7.1).
  v_permission := case
    when p_to = 'cancelled' then 'orders.cancel'
    when v_order.status = 'pending_payment' and p_to = 'payment_confirmed' then 'payments.verify'
    when v_order.status = 'payment_confirmed' and p_to = 'preparing' then 'orders.operate'
    when v_order.status = 'preparing' and p_to = 'awaiting_substitution_approval' then 'orders.operate'
    when v_order.status = 'awaiting_substitution_approval' and p_to = 'preparing' then 'orders.operate'
    when v_order.status = 'preparing' and p_to = 'ready_for_delivery' then 'orders.operate'
    when v_order.status = 'ready_for_delivery' and p_to = 'out_for_delivery' then 'orders.deliver'
    when v_order.status = 'out_for_delivery' and p_to in ('delivered', 'ready_for_delivery') then 'orders.deliver'
    else null
  end;
  if v_permission is null then
    raise exception 'transition_not_allowed: % -> %', v_order.status, p_to using errcode = 'check_violation';
  end if;

  -- Los cambios automáticos de sustituciones solo los hace el sistema.
  if p_source = 'admin' and (
    (v_order.status = 'preparing' and p_to = 'awaiting_substitution_approval')
    or (v_order.status = 'awaiting_substitution_approval' and p_to = 'preparing')
  ) then
    raise exception 'transition_system_only' using errcode = 'check_violation';
  end if;
  -- El cliente nunca cambia el estado directamente.
  if p_source = 'customer' then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  perform private.require_permission(p_source, v_permission);

  if p_to = 'payment_confirmed' and not exists (
    select 1 from public.payments p
    where p.order_id = p_order_id
      and p.status = 'approved'
      and p.currency = 'MXN'
      and p.captured_amount_cents = v_order.total_cents
  ) then
    raise exception 'payment_not_approved_for_total' using errcode = 'check_violation';
  end if;

  if v_order.status = 'preparing' and p_to = 'ready_for_delivery' and exists (
    select 1 from public.order_items i
    where i.order_id = p_order_id and i.status not in ('purchased', 'substituted', 'removed')
  ) then
    raise exception 'items_not_ready' using errcode = 'check_violation';
  end if;

  if p_to = 'cancelled' and v_reason is null then
    raise exception 'reason_required' using errcode = 'check_violation';
  end if;
  if v_order.status = 'out_for_delivery' and p_to = 'ready_for_delivery' and v_reason is null then
    raise exception 'reason_required' using errcode = 'check_violation';
  end if;

  update public.orders set
    status = p_to,
    paid_at = case when p_to = 'payment_confirmed' then coalesce(paid_at, now()) else paid_at end,
    delivered_at = case when p_to = 'delivered' then now() else delivered_at end,
    cancelled_at = case when p_to = 'cancelled' then now() else cancelled_at end,
    cancellation_reason = case when p_to = 'cancelled' then v_reason else cancellation_reason end
  where id = p_order_id;

  insert into public.order_status_history (order_id, from_status, to_status, changed_by, source, reason)
  values (p_order_id, v_order.status, p_to, case when p_source = 'admin' then v_actor end, p_source, v_reason);

  if p_to = 'payment_confirmed' then
    update public.coupon_redemptions set status = 'confirmed'
    where order_id = p_order_id and status = 'reserved';
  elsif p_to = 'out_for_delivery' then
    update public.deliveries set dispatched_at = now() where order_id = p_order_id;
  elsif p_to = 'delivered' then
    update public.deliveries set delivered_at = now() where order_id = p_order_id;
  elsif p_to = 'cancelled' then
    -- Sin pago aprobado: se libera el cupón (V2 4.6). Con pago: reembolso pendiente.
    select * into v_payment from public.payments p
    where p.order_id = p_order_id and p.status in ('approved', 'partially_refunded')
    order by p.approved_at desc nulls last
    limit 1
    for update;

    if not found then
      update public.coupon_redemptions set status = 'released'
      where order_id = p_order_id and status = 'reserved';
      update public.payments set status = 'cancelled'
      where order_id = p_order_id and status = 'pending';
    else
      select v_payment.captured_amount_cents - coalesce(sum(r.amount_cents), 0)
      into v_refundable
      from public.refunds r
      where r.payment_id = v_payment.id and r.status in ('pending', 'processing', 'succeeded');

      if v_refundable > 0 then
        insert into public.refunds (payment_id, order_id, amount_cents, reason, requested_by)
        values (v_payment.id, p_order_id, v_refundable, 'Cancelación: ' || v_reason,
                case when p_source = 'admin' then v_actor end);
      end if;
    end if;
    perform private.sync_order_payment_status(p_order_id);
  end if;

  return p_to;
end;
$$;

-- ---------------------------------------------------------------------------
-- Creación del pedido (V2 7.2). Devuelve el pedido existente si se repite
-- idempotency_key con el mismo hash de token.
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
  v_fee_profile public.tax_profiles%rowtype;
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
           tp.code as tax_code, tp.iva_treatment, tp.iva_rate, tp.ieps_rate,
           tp.ieps_fixed_cents_per_unit, tp.is_active as tax_active,
           (select pi.storage_path from public.product_images pi
            where pi.product_id = pr.id order by pi.is_primary desc, pi.sort_order limit 1) as image_path
    into v_product
    from public.products pr
    join public.categories c on c.id = pr.category_id
    join public.tax_profiles tp on tp.id = pr.tax_profile_id
    where pr.id = (v_item ->> 'product_id')::uuid;

    if not found or not v_product.is_active or v_product.deleted_at is not null
       or v_product.availability <> 'available' or not private.category_is_visible(v_product.category_id) then
      raise exception 'product_unavailable: %', v_item ->> 'product_id' using errcode = 'check_violation';
    end if;
    if v_product.max_per_order is not null and v_quantity > v_product.max_per_order then
      raise exception 'quantity_above_limit: %', v_item ->> 'product_id' using errcode = 'check_violation';
    end if;
    -- IEPS de cuota fija: pendiente de validación contable (D-15).
    if not v_product.tax_active or coalesce(v_product.ieps_fixed_cents_per_unit, 0) > 0 then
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

  if v_settings.delivery_fee_tax_profile_id is not null and v_delivery_fee > 0 then
    select * into v_fee_profile from public.tax_profiles where id = v_settings.delivery_fee_tax_profile_id;
    select * into v_taxes from private.split_included_taxes(v_delivery_fee, v_fee_profile.iva_rate, v_fee_profile.ieps_rate);
    v_tax_iva := v_taxes.iva_cents;
    v_tax_ieps := v_taxes.ieps_cents;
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
    select * into v_taxes from private.split_included_taxes(
      (v_line ->> 'subtotal')::bigint - (v_line ->> 'discount')::bigint,
      (v_line ->> 'iva_rate')::numeric, (v_line ->> 'ieps_rate')::numeric);

    insert into public.order_items (
      order_id, line_number, product_id, product_name_es, product_name_en, unit_label_es, unit_label_en,
      sku, category_name_es, image_path, quantity, unit_price_cents, line_subtotal_cents,
      line_discount_cents, line_total_cents, tax_profile_code, iva_treatment, iva_rate, ieps_rate,
      line_iva_cents, line_ieps_cents
    ) values (
      v_order_id, v_index + 1, (v_line ->> 'product_id')::uuid, v_line ->> 'name_es', v_line ->> 'name_en',
      v_line ->> 'unit_es', v_line ->> 'unit_en', v_line ->> 'sku', v_line ->> 'category_name_es',
      v_line ->> 'image_path', (v_line ->> 'quantity')::integer, (v_line ->> 'unit_price')::bigint,
      (v_line ->> 'subtotal')::bigint, (v_line ->> 'discount')::bigint,
      (v_line ->> 'subtotal')::bigint - (v_line ->> 'discount')::bigint,
      v_line ->> 'tax_code', (v_line ->> 'iva_treatment')::public.tax_treatment,
      (v_line ->> 'iva_rate')::numeric, (v_line ->> 'ieps_rate')::numeric,
      v_taxes.iva_cents, v_taxes.ieps_cents
    );
    v_tax_iva := v_tax_iva + v_taxes.iva_cents;
    v_tax_ieps := v_tax_ieps + v_taxes.ieps_cents;
  end loop;

  update public.orders set tax_iva_cents = v_tax_iva, tax_ieps_cents = v_tax_ieps where id = v_order_id;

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

-- ---------------------------------------------------------------------------
-- Pagos de pasarela (V2 8.3, 13.3). El servidor ya consultó la API.
-- ---------------------------------------------------------------------------

-- Registra la notificación recibida; devuelve null si ya existía (idempotencia).
create or replace function private.record_payment_event(
  p_provider_code text, p_event_id text, p_topic text, p_resource_id text,
  p_signature_valid boolean, p_payload jsonb
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  insert into private.payment_events (provider_code, provider_event_id, topic, resource_id, signature_valid, payload)
  values (p_provider_code, p_event_id, p_topic, p_resource_id, p_signature_valid, coalesce(p_payload, '{}'::jsonb))
  on conflict (provider_code, provider_event_id) do nothing
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function private.finish_payment_event(p_event_id bigint, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.payment_events
  set processed_at = now(), processing_error = left(p_error, 1000)
  where id = p_event_id;
$$;

create or replace function private.set_payment_checkout(p_payment_id uuid, p_checkout_id text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.payments set provider_checkout_id = p_checkout_id
  where id = p_payment_id and provider_code = 'mercadopago';
$$;

-- Nuevo intento de pago para un pedido pendiente (un intento rechazado no
-- cancela el pedido, V2 8.1).
create or replace function private.start_payment(p_order_id uuid, p_provider_code text, p_proof_channel text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.status <> 'pending_payment' then
    raise exception 'order_not_payable' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.payment_providers where code = p_provider_code and is_enabled) then
    raise exception 'payment_method_unavailable' using errcode = 'check_violation';
  end if;

  -- Reutiliza el intento pendiente del mismo proveedor (evita duplicados).
  select * into v_payment from public.payments
  where order_id = p_order_id and provider_code = p_provider_code and status = 'pending'
  order by created_at desc limit 1;

  if not found then
    insert into public.payments (order_id, provider_code, method, amount_cents, proof_channel)
    values (p_order_id, p_provider_code,
            case when p_provider_code = 'mercadopago' then 'checkout_pro' else 'bank_transfer' end,
            v_order.total_cents,
            case when p_provider_code = 'bank_transfer' then coalesce(p_proof_channel, 'whatsapp') end)
    returning * into v_payment;
  end if;

  return jsonb_build_object('payment_id', v_payment.id, 'idempotency_key', v_payment.idempotency_key,
                            'amount_cents', v_payment.amount_cents, 'checkout_id', v_payment.provider_checkout_id);
end;
$$;

create or replace function private.record_gateway_payment(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_provider text := p ->> 'provider_code';
  v_provider_payment_id text := p ->> 'provider_payment_id';
  v_status public.payment_status := (p ->> 'status')::public.payment_status;
  v_amount bigint := (p ->> 'amount_cents')::bigint;
  v_currency text := upper(coalesce(p ->> 'currency', ''));
  v_captured bigint := nullif(p ->> 'captured_amount_cents', '')::bigint;
  v_refunded bigint := coalesce(nullif(p ->> 'refunded_amount_cents', '')::bigint, 0);
  v_note text;
  v_from public.payment_status;
  v_alert text;
begin
  select * into v_order from public.orders where id = (p ->> 'order_id')::uuid for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;

  -- Verificación de monto y moneda (V2 13.3.5): no se aprueba si no coincide.
  if v_status in ('approved', 'partially_refunded', 'refunded')
     and (v_currency <> 'MXN' or v_amount <> v_order.total_cents) then
    v_alert := 'amount_mismatch';
    v_note := 'Monto o moneda no coinciden con el pedido; requiere revisión.';
    v_status := 'in_process';
  end if;

  select * into v_payment from public.payments
  where provider_code = v_provider and provider_payment_id = v_provider_payment_id
  for update;

  if not found then
    select * into v_payment from public.payments
    where order_id = v_order.id and provider_code = v_provider and provider_payment_id is null
    order by created_at desc limit 1
    for update;
  end if;

  -- Segundo cobro aprobado para el mismo pedido: se marca para reembolso (V2 8.6).
  if v_status = 'approved' and exists (
    select 1 from public.payments x
    where x.order_id = v_order.id and x.status = 'approved' and x.id is distinct from v_payment.id
  ) then
    v_alert := 'duplicate_payment';
    v_note := 'Cobro duplicado aprobado por la pasarela; requiere reembolso.';
    v_status := 'in_process';
  end if;

  if v_payment.id is null then
    insert into public.payments (order_id, provider_code, method, amount_cents, status)
    values (v_order.id, v_provider, coalesce(p ->> 'method', 'checkout_pro'), greatest(coalesce(v_amount, 0), 1), 'pending')
    returning * into v_payment;
  end if;
  v_from := v_payment.status;

  update public.payments set
    status = v_status,
    provider_payment_id = v_provider_payment_id,
    provider_checkout_id = coalesce(p ->> 'provider_checkout_id', provider_checkout_id),
    provider_status = p ->> 'provider_status',
    provider_status_detail = p ->> 'provider_status_detail',
    captured_amount_cents = case when v_status in ('approved', 'partially_refunded', 'refunded')
                                 then coalesce(v_captured, v_amount) else captured_amount_cents end,
    refunded_amount_cents = case when v_status in ('partially_refunded', 'refunded')
                                 then greatest(refunded_amount_cents, v_refunded) else refunded_amount_cents end,
    fee_cents = coalesce(nullif(p ->> 'fee_cents', '')::bigint, fee_cents),
    net_received_cents = coalesce(nullif(p ->> 'net_received_cents', '')::bigint, net_received_cents),
    payer_email = coalesce(nullif(p ->> 'payer_email', '')::extensions.citext, payer_email),
    approved_at = case when v_status = 'approved' then coalesce(approved_at, now()) else approved_at end,
    notes = coalesce(v_note, notes),
    raw_last_response = p -> 'raw'
  where id = v_payment.id;

  if v_from is distinct from v_status then
    insert into public.payment_status_history (payment_id, from_status, to_status, provider_status, source, payment_event_id)
    values (v_payment.id, v_from, v_status, p ->> 'provider_status',
            coalesce(p ->> 'source', 'webhook'), nullif(p ->> 'payment_event_id', '')::bigint);
  end if;

  perform private.sync_order_payment_status(v_order.id);

  if v_status = 'approved' then
    if v_order.status = 'pending_payment' then
      perform private.transition_order_status(v_order.id, 'payment_confirmed', 'webhook', null);
    elsif v_order.status = 'cancelled' then
      v_alert := 'paid_after_cancellation';
    end if;
  end if;

  return jsonb_build_object('payment_id', v_payment.id, 'status', v_status, 'alert', v_alert,
                            'order_number', v_order.order_number);
end;
$$;

-- ---------------------------------------------------------------------------
-- Transferencias (V2 8.4): solo payments.verify.
-- ---------------------------------------------------------------------------

create or replace function private.verify_transfer(
  p_payment_id uuid, p_received_cents bigint, p_reference text, p_note text
)
returns public.payment_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('admin', 'payments.verify');
  v_payment public.payments%rowtype;
  v_order public.orders%rowtype;
  v_status public.payment_status;
begin
  select * into v_payment from public.payments where id = p_payment_id;
  if not found or v_payment.provider_code <> 'bank_transfer' then
    raise exception 'payment_not_found' using errcode = 'P0002';
  end if;
  select * into v_order from public.orders where id = v_payment.order_id for update;
  select * into v_payment from public.payments where id = p_payment_id for update;

  if v_payment.status not in ('pending', 'in_process') or v_order.status <> 'pending_payment' then
    raise exception 'payment_not_verifiable' using errcode = 'check_violation';
  end if;
  if p_received_cents is null or p_received_cents <= 0 or nullif(btrim(coalesce(p_reference, '')), '') is null then
    raise exception 'transfer_data_required' using errcode = '22023';
  end if;

  v_status := case when p_received_cents = v_order.total_cents then 'approved' else 'in_process' end;

  update public.payments set
    status = v_status,
    captured_amount_cents = case when v_status = 'approved' then p_received_cents else captured_amount_cents end,
    net_received_cents = case when v_status = 'approved' then p_received_cents else net_received_cents end,
    transfer_reference = btrim(p_reference),
    verified_by = case when v_status = 'approved' then v_actor else verified_by end,
    verified_at = case when v_status = 'approved' then now() else verified_at end,
    approved_at = case when v_status = 'approved' then now() else approved_at end,
    notes = coalesce(nullif(btrim(coalesce(p_note, '')), ''),
                     case when v_status = 'in_process'
                          then 'Monto recibido ' || p_received_cents || ' distinto del total ' || v_order.total_cents end,
                     notes)
  where id = p_payment_id;

  insert into public.payment_status_history (payment_id, from_status, to_status, source, changed_by)
  values (p_payment_id, v_payment.status, v_status, 'admin', v_actor);

  perform private.sync_order_payment_status(v_order.id);
  if v_status = 'approved' then
    perform private.transition_order_status(v_order.id, 'payment_confirmed', 'admin', null);
  end if;
  return v_status;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reembolsos (V2 8.5)
-- ---------------------------------------------------------------------------

create or replace function private.request_refund(
  p_order_id uuid, p_amount_cents bigint, p_reason text,
  p_substitution_request_id uuid, p_source public.actor_source
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission(p_source, 'refunds.create');
  v_payment public.payments%rowtype;
  v_committed bigint;
  v_id uuid;
begin
  if p_amount_cents is null or p_amount_cents <= 0 or nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'refund_data_required' using errcode = '22023';
  end if;

  perform 1 from public.orders where id = p_order_id for update;
  select * into v_payment from public.payments
  where order_id = p_order_id and status in ('approved', 'partially_refunded')
  order by approved_at desc nulls last limit 1
  for update;
  if not found then
    raise exception 'no_refundable_payment' using errcode = 'check_violation';
  end if;

  select coalesce(sum(amount_cents), 0) into v_committed
  from public.refunds where payment_id = v_payment.id and status in ('pending', 'processing', 'succeeded');
  if v_committed + p_amount_cents > coalesce(v_payment.captured_amount_cents, 0) then
    raise exception 'refund_exceeds_captured' using errcode = 'check_violation';
  end if;

  insert into public.refunds (payment_id, order_id, amount_cents, reason, substitution_request_id, requested_by)
  values (v_payment.id, p_order_id, p_amount_cents, btrim(p_reason), p_substitution_request_id,
          case when p_source = 'admin' then v_actor end)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function private.complete_refund(
  p_refund_id uuid, p_status public.refund_status, p_provider_refund_id text, p_source public.actor_source
)
returns public.refund_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission(p_source, 'refunds.create');
  v_refund public.refunds%rowtype;
  v_payment public.payments%rowtype;
  v_new_status public.payment_status;
begin
  select * into v_refund from public.refunds where id = p_refund_id;
  if not found then
    raise exception 'refund_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.orders where id = v_refund.order_id for update;
  select * into v_refund from public.refunds where id = p_refund_id for update;

  if v_refund.status in ('succeeded', 'failed') then
    return v_refund.status;
  end if;
  if p_status = 'pending' then
    raise exception 'refund_status_invalid' using errcode = '22023';
  end if;
  -- Transferencia: el administrador registra la referencia de su banco.
  if p_status = 'succeeded' and nullif(btrim(coalesce(p_provider_refund_id, '')), '') is null then
    raise exception 'refund_reference_required' using errcode = '22023';
  end if;

  update public.refunds set
    status = p_status,
    provider_refund_id = coalesce(nullif(btrim(coalesce(p_provider_refund_id, '')), ''), provider_refund_id),
    processed_at = case when p_status in ('succeeded', 'failed') then now() else processed_at end
  where id = p_refund_id;

  if p_status = 'succeeded' then
    select * into v_payment from public.payments where id = v_refund.payment_id for update;
    v_new_status := case
      when v_payment.refunded_amount_cents + v_refund.amount_cents >= v_payment.captured_amount_cents then 'refunded'
      else 'partially_refunded' end;
    update public.payments set
      refunded_amount_cents = refunded_amount_cents + v_refund.amount_cents,
      status = v_new_status
    where id = v_payment.id;
    insert into public.payment_status_history (payment_id, from_status, to_status, source, changed_by)
    values (v_payment.id, v_payment.status, v_new_status,
            case when p_source = 'admin' then 'admin' else 'system' end,
            case when p_source = 'admin' then v_actor end);
    perform private.sync_order_payment_status(v_refund.order_id);
  end if;
  return p_status;
end;
$$;

-- ---------------------------------------------------------------------------
-- Estado de una línea durante la compra (V2 11: UPDATE de status orders.operate)
-- substituted y removed solo los asignan las funciones de sustitución.
-- ---------------------------------------------------------------------------

create or replace function private.set_order_item_status(p_item_id uuid, p_status public.order_item_status)
returns public.order_item_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.order_items%rowtype;
  v_order_status public.order_status;
begin
  perform private.require_permission('admin', 'orders.operate');
  select * into v_item from public.order_items where id = p_item_id;
  if not found then
    raise exception 'item_not_found' using errcode = 'P0002';
  end if;
  select status into v_order_status from public.orders where id = v_item.order_id for update;
  select * into v_item from public.order_items where id = p_item_id for update;

  if v_order_status not in ('preparing', 'awaiting_substitution_approval') then
    raise exception 'order_not_in_preparation' using errcode = 'check_violation';
  end if;
  if p_status not in ('pending', 'purchased', 'unavailable')
     or v_item.status not in ('pending', 'purchased', 'unavailable') then
    raise exception 'item_status_not_allowed' using errcode = 'check_violation';
  end if;

  update public.order_items set status = p_status where id = p_item_id;
  return p_status;
end;
$$;

-- ---------------------------------------------------------------------------
-- Vencimiento de pedidos sin pago (V2 7.5). NO se agenda: D-06 pendiente.
-- ---------------------------------------------------------------------------

create or replace function private.expire_unpaid_orders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_count integer := 0;
begin
  for v_id in
    select o.id from public.orders o
    where o.status = 'pending_payment'
      and o.payment_due_at < now()
      and not exists (select 1 from public.payments p where p.order_id = o.id and p.status in ('in_process', 'approved'))
    order by o.payment_due_at
    limit 200
  loop
    perform private.transition_order_status(v_id, 'cancelled', 'system', 'Pago no recibido dentro del plazo.');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Permisos de ejecución: nada privado para anon/authenticated.
-- ---------------------------------------------------------------------------

revoke all on function private.split_included_taxes(bigint, numeric, numeric) from public, anon, authenticated;
revoke all on function private.require_permission(public.actor_source, text) from public, anon, authenticated;
revoke all on function private.sync_order_payment_status(uuid) from public, anon, authenticated;
revoke all on function private.transition_order_status(uuid, public.order_status, public.actor_source, text) from public, anon, authenticated;
revoke all on function private.create_order(jsonb) from public, anon, authenticated;
revoke all on function private.record_payment_event(text, text, text, text, boolean, jsonb) from public, anon, authenticated;
revoke all on function private.finish_payment_event(bigint, text) from public, anon, authenticated;
revoke all on function private.set_payment_checkout(uuid, text) from public, anon, authenticated;
revoke all on function private.start_payment(uuid, text, text) from public, anon, authenticated;
revoke all on function private.record_gateway_payment(jsonb) from public, anon, authenticated;
revoke all on function private.verify_transfer(uuid, bigint, text, text) from public, anon, authenticated;
revoke all on function private.request_refund(uuid, bigint, text, uuid, public.actor_source) from public, anon, authenticated;
revoke all on function private.complete_refund(uuid, public.refund_status, text, public.actor_source) from public, anon, authenticated;
revoke all on function private.set_order_item_status(uuid, public.order_item_status) from public, anon, authenticated;
revoke all on function private.expire_unpaid_orders() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Envoltorios del servidor (service_role). La API solo expone public.
-- ---------------------------------------------------------------------------

create or replace function public.store_create_order(p jsonb)
returns jsonb language sql security definer set search_path = ''
as $$ select private.create_order(p - 'source' - 'override_lead_time_reason'); $$;

create or replace function public.store_start_payment(p_order_id uuid, p_provider_code text, p_proof_channel text default null)
returns jsonb language sql security definer set search_path = ''
as $$ select private.start_payment(p_order_id, p_provider_code, p_proof_channel); $$;

create or replace function public.store_set_payment_checkout(p_payment_id uuid, p_checkout_id text)
returns void language sql security definer set search_path = ''
as $$ select private.set_payment_checkout(p_payment_id, p_checkout_id); $$;

create or replace function public.store_record_payment_event(
  p_provider_code text, p_event_id text, p_topic text, p_resource_id text, p_signature_valid boolean, p_payload jsonb)
returns bigint language sql security definer set search_path = ''
as $$ select private.record_payment_event(p_provider_code, p_event_id, p_topic, p_resource_id, p_signature_valid, p_payload); $$;

create or replace function public.store_finish_payment_event(p_event_id bigint, p_error text default null)
returns void language sql security definer set search_path = ''
as $$ select private.finish_payment_event(p_event_id, p_error); $$;

create or replace function public.store_record_gateway_payment(p jsonb)
returns jsonb language sql security definer set search_path = ''
as $$ select private.record_gateway_payment(p); $$;

create or replace function public.store_complete_refund(p_refund_id uuid, p_status public.refund_status, p_provider_refund_id text)
returns public.refund_status language sql security definer set search_path = ''
as $$ select private.complete_refund(p_refund_id, p_status, p_provider_refund_id, 'system'); $$;

create or replace function public.store_expire_unpaid_orders()
returns integer language sql security definer set search_path = ''
as $$ select private.expire_unpaid_orders(); $$;

revoke all on function public.store_create_order(jsonb) from public, anon, authenticated;
revoke all on function public.store_start_payment(uuid, text, text) from public, anon, authenticated;
revoke all on function public.store_set_payment_checkout(uuid, text) from public, anon, authenticated;
revoke all on function public.store_record_payment_event(text, text, text, text, boolean, jsonb) from public, anon, authenticated;
revoke all on function public.store_finish_payment_event(bigint, text) from public, anon, authenticated;
revoke all on function public.store_record_gateway_payment(jsonb) from public, anon, authenticated;
revoke all on function public.store_complete_refund(uuid, public.refund_status, text) from public, anon, authenticated;
revoke all on function public.store_expire_unpaid_orders() from public, anon, authenticated;

grant execute on function public.store_create_order(jsonb) to service_role;
grant execute on function public.store_start_payment(uuid, text, text) to service_role;
grant execute on function public.store_set_payment_checkout(uuid, text) to service_role;
grant execute on function public.store_record_payment_event(text, text, text, text, boolean, jsonb) to service_role;
grant execute on function public.store_finish_payment_event(bigint, text) to service_role;
grant execute on function public.store_record_gateway_payment(jsonb) to service_role;
grant execute on function public.store_complete_refund(uuid, public.refund_status, text) to service_role;
grant execute on function public.store_expire_unpaid_orders() to service_role;

-- ---------------------------------------------------------------------------
-- Envoltorios del panel (authenticated; el permiso se valida adentro).
-- ---------------------------------------------------------------------------

create or replace function public.admin_transition_order(p_order_id uuid, p_to public.order_status, p_reason text default null)
returns public.order_status language sql security definer set search_path = ''
as $$ select private.transition_order_status(p_order_id, p_to, 'admin', p_reason); $$;

create or replace function public.admin_verify_transfer(p_payment_id uuid, p_received_cents bigint, p_reference text, p_note text default null)
returns public.payment_status language sql security definer set search_path = ''
as $$ select private.verify_transfer(p_payment_id, p_received_cents, p_reference, p_note); $$;

create or replace function public.admin_request_refund(p_order_id uuid, p_amount_cents bigint, p_reason text)
returns uuid language sql security definer set search_path = ''
as $$ select private.request_refund(p_order_id, p_amount_cents, p_reason, null, 'admin'); $$;

create or replace function public.admin_complete_refund(p_refund_id uuid, p_status public.refund_status, p_provider_refund_id text default null)
returns public.refund_status language sql security definer set search_path = ''
as $$ select private.complete_refund(p_refund_id, p_status, p_provider_refund_id, 'admin'); $$;

create or replace function public.admin_set_order_item_status(p_item_id uuid, p_status public.order_item_status)
returns public.order_item_status language sql security definer set search_path = ''
as $$ select private.set_order_item_status(p_item_id, p_status); $$;

revoke all on function public.admin_transition_order(uuid, public.order_status, text) from public, anon;
revoke all on function public.admin_verify_transfer(uuid, bigint, text, text) from public, anon;
revoke all on function public.admin_request_refund(uuid, bigint, text) from public, anon;
revoke all on function public.admin_complete_refund(uuid, public.refund_status, text) from public, anon;
revoke all on function public.admin_set_order_item_status(uuid, public.order_item_status) from public, anon;

grant execute on function public.admin_transition_order(uuid, public.order_status, text) to authenticated;
grant execute on function public.admin_verify_transfer(uuid, bigint, text, text) to authenticated;
grant execute on function public.admin_request_refund(uuid, bigint, text) to authenticated;
grant execute on function public.admin_complete_refund(uuid, public.refund_status, text) to authenticated;
grant execute on function public.admin_set_order_item_status(uuid, public.order_item_status) to authenticated;

commit;
