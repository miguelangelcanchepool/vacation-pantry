-- ===========================================================================
-- Vacation Pantry · Etapa E · Sustituciones (V2 4.5, 6.4, 9; migración 13)
-- PENDIENTE DE AUTORIZACIÓN: no se ha ejecutado.
--
-- Nunca se sustituye sin autorización del cliente. Sustitutos de igual o
-- menor importe. Rechazo o vencimiento → la línea se retira y se reembolsa.
-- El plazo usa store_settings.substitution_response_hours (D-08 pendiente).
-- También: consulta del pedido por enlace privado (V2 11, cliente invitado).
-- ===========================================================================

begin;

create type public.substitution_status as enum ('pending', 'approved', 'rejected', 'expired', 'cancelled');

create table public.substitution_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  order_item_id uuid not null references public.order_items(id) on delete restrict,
  proposed_product_id uuid references public.products(id) on delete set null,
  proposed_name_es text,
  proposed_name_en text,
  proposed_unit_label_es text,
  proposed_unit_label_en text,
  proposed_quantity integer check (proposed_quantity between 1 and 99),
  proposed_unit_price_cents bigint check (proposed_unit_price_cents > 0),
  price_difference_cents bigint not null,
  status public.substitution_status not null default 'pending',
  requested_by uuid not null references public.admin_users(id) on delete restrict,
  requested_at timestamptz not null default now(),
  expires_at timestamptz not null,
  responded_at timestamptz,
  response_channel text check (response_channel in ('link', 'whatsapp', 'email', 'phone')),
  response_recorded_by uuid references public.admin_users(id) on delete set null,
  response_evidence text check (char_length(response_evidence) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint substitution_requests_proposal_ck check (
    (proposed_name_es is null) = (proposed_quantity is null)
    and (proposed_quantity is null) = (proposed_unit_price_cents is null)
  )
);

create index substitution_requests_order_idx on public.substitution_requests (order_id, status);
create unique index substitution_requests_open_uq on public.substitution_requests (order_item_id) where status = 'pending';

create trigger substitution_requests_set_updated_at
before update on public.substitution_requests
for each row execute function public.set_updated_at();

create trigger substitution_requests_audit
after insert or update or delete on public.substitution_requests
for each row execute function private.audit_trigger();

alter table public.refunds
  add constraint refunds_substitution_fk foreign key (substitution_request_id)
  references public.substitution_requests(id) on delete restrict;

alter table public.substitution_requests enable row level security;
revoke all on public.substitution_requests from public, anon, authenticated;
grant select on public.substitution_requests to authenticated;

create policy substitution_requests_admin_read on public.substitution_requests for select to authenticated
using ((select private.has_permission('orders.read')));
-- INSERT/UPDATE solo por funciones (proponer y responder).

-- ---------------------------------------------------------------------------
-- Aplicar el resultado de una sustitución (V2 9, tabla de resultados)
-- ---------------------------------------------------------------------------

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
begin
  select * into v_request from public.substitution_requests where id = p_request_id;
  select * into v_item from public.order_items where id = v_request.order_item_id for update;
  select * into v_order from public.orders where id = v_request.order_id;

  if v_request.status = 'approved' and v_request.proposed_quantity is not null then
    select pr.sku, c.name_es as category_name_es, tp.code, tp.iva_treatment, tp.iva_rate, tp.ieps_rate,
           (select pi.storage_path from public.product_images pi
            where pi.product_id = pr.id order by pi.is_primary desc, pi.sort_order limit 1) as image_path
    into v_product
    from public.products pr
    join public.categories c on c.id = pr.category_id
    join public.tax_profiles tp on tp.id = pr.tax_profile_id
    where pr.id = v_request.proposed_product_id;
    if not found then
      raise exception 'substitute_product_missing' using errcode = 'check_violation';
    end if;

    select * into v_taxes from private.split_included_taxes(
      v_request.proposed_unit_price_cents * v_request.proposed_quantity, v_product.iva_rate, v_product.ieps_rate);

    update public.order_items set status = 'substituted' where id = v_item.id;
    insert into public.order_items (
      order_id, line_number, product_id, product_name_es, product_name_en, unit_label_es, unit_label_en,
      sku, category_name_es, image_path, quantity, unit_price_cents, line_subtotal_cents, line_discount_cents,
      line_total_cents, tax_profile_code, iva_treatment, iva_rate, ieps_rate, line_iva_cents, line_ieps_cents,
      status, substitutes_item_id
    ) values (
      v_item.order_id,
      (select max(line_number) + 1 from public.order_items where order_id = v_item.order_id),
      v_request.proposed_product_id, v_request.proposed_name_es, v_request.proposed_name_en,
      v_request.proposed_unit_label_es, v_request.proposed_unit_label_en, v_product.sku, v_product.category_name_es,
      v_product.image_path, v_request.proposed_quantity, v_request.proposed_unit_price_cents,
      v_request.proposed_unit_price_cents * v_request.proposed_quantity, 0,
      v_request.proposed_unit_price_cents * v_request.proposed_quantity,
      v_product.code, v_product.iva_treatment, v_product.iva_rate, v_product.ieps_rate,
      v_taxes.iva_cents, v_taxes.ieps_cents, 'pending', v_item.id
    );
    v_refund := least(v_item.line_total_cents, greatest(0, -v_request.price_difference_cents));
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

-- ---------------------------------------------------------------------------
-- Proponer (orders.operate). Producto nulo = proponer solo retirar el artículo.
-- ---------------------------------------------------------------------------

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
    if v_product.price_cents * p_quantity > v_item.line_subtotal_cents then
      raise exception 'substituteMoreExpensive' using errcode = 'check_violation';
    end if;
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
    case when v_product.id is not null then v_product.price_cents * p_quantity - v_item.line_subtotal_cents
         else -v_item.line_subtotal_cents end,
    v_actor, now() + make_interval(hours => v_hours)
  ) returning id into v_id;

  update public.order_items set status = 'unavailable' where id = p_item_id and status = 'pending';

  if v_order.status = 'preparing' then
    perform private.transition_order_status(v_order.id, 'awaiting_substitution_approval', 'system', null);
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Responder: cliente por enlace (source customer) o admin que registra la
-- respuesta recibida por WhatsApp, correo o teléfono (con evidencia).
-- ---------------------------------------------------------------------------

create or replace function private.respond_substitution(
  p_request_id uuid, p_approved boolean, p_source public.actor_source,
  p_channel text, p_evidence text
)
returns public.substitution_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_request public.substitution_requests%rowtype;
  v_status public.substitution_status := case when p_approved then 'approved' else 'rejected' end;
begin
  if p_source = 'admin' then
    v_actor := private.require_permission('admin', 'orders.operate');
    if p_channel not in ('whatsapp', 'email', 'phone') or nullif(btrim(coalesce(p_evidence, '')), '') is null then
      raise exception 'response_evidence_required' using errcode = '22023';
    end if;
  elsif p_source = 'customer' then
    p_channel := 'link';
  else
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  select * into v_request from public.substitution_requests where id = p_request_id;
  if not found then
    raise exception 'substitution_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.orders where id = v_request.order_id for update;
  if (select status from public.orders where id = v_request.order_id)
     not in ('preparing', 'awaiting_substitution_approval') then
    raise exception 'order_not_in_preparation' using errcode = 'check_violation';
  end if;
  select * into v_request from public.substitution_requests where id = p_request_id for update;

  if v_request.status <> 'pending' then
    raise exception 'substitutionNotPending' using errcode = 'check_violation';
  end if;
  if v_request.expires_at <= now() then
    raise exception 'substitutionExpired' using errcode = 'check_violation';
  end if;

  update public.substitution_requests set
    status = v_status,
    responded_at = now(),
    response_channel = p_channel,
    response_recorded_by = v_actor,
    response_evidence = nullif(btrim(coalesce(p_evidence, '')), '')
  where id = p_request_id;

  perform private.apply_substitution_outcome(p_request_id, p_source);
  return v_status;
end;
$$;

-- Cancelar una propuesta abierta antes de que el cliente responda.
create or replace function private.cancel_substitution(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.substitution_requests%rowtype;
begin
  perform private.require_permission('admin', 'orders.operate');
  select * into v_request from public.substitution_requests where id = p_request_id;
  if not found then
    raise exception 'substitution_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.orders where id = v_request.order_id for update;
  update public.substitution_requests set status = 'cancelled'
  where id = p_request_id and status = 'pending';
  if not found then
    raise exception 'substitutionNotPending' using errcode = 'check_violation';
  end if;
  update public.order_items set status = 'pending' where id = v_request.order_item_id and status = 'unavailable';
  if not exists (select 1 from public.substitution_requests where order_id = v_request.order_id and status = 'pending')
     and (select status from public.orders where id = v_request.order_id) = 'awaiting_substitution_approval' then
    perform private.transition_order_status(v_request.order_id, 'preparing', 'system', null);
  end if;
end;
$$;

-- Al cancelar el pedido, las propuestas abiertas quedan canceladas (el
-- reembolso de la cancelación ya cubre el importe pendiente).
create or replace function private.cancel_open_substitutions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.substitution_requests set status = 'cancelled'
  where order_id = new.id and status = 'pending';
  return null;
end;
$$;

revoke all on function private.cancel_open_substitutions() from public, anon, authenticated;

create trigger orders_cancel_open_substitutions
after update of status on public.orders
for each row when (new.status = 'cancelled' and old.status is distinct from new.status)
execute function private.cancel_open_substitutions();

-- Vencimiento (V2 7.5). NO se agenda: D-08 pendiente.
create or replace function private.expire_substitutions()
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
    select id from public.substitution_requests
    where status = 'pending' and expires_at <= now()
      and exists (select 1 from public.orders o
                  where o.id = order_id and o.status in ('preparing', 'awaiting_substitution_approval'))
    order by expires_at limit 200
  loop
    update public.substitution_requests set status = 'expired' where id = v_id and status = 'pending';
    if found then
      perform private.apply_substitution_outcome(v_id, 'system');
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Pedido visto por el cliente (enlace privado). Solo campos necesarios.
-- El enlace deja de funcionar 30 días después de la entrega (V2 11).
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

-- Respuesta del cliente: valida que la propuesta pertenezca a su pedido.
create or replace function private.customer_respond_substitution(
  p_order_number text, p_token_hash text, p_request_id uuid, p_approved boolean
)
returns public.substitution_status
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.substitution_requests s
    join public.orders o on o.id = s.order_id
    where s.id = p_request_id and o.order_number = p_order_number
      and o.access_token_hash = lower(p_token_hash)
  ) then
    raise exception 'substitution_not_found' using errcode = 'P0002';
  end if;
  return private.respond_substitution(p_request_id, p_approved, 'customer', 'link', null);
end;
$$;

revoke all on function private.apply_substitution_outcome(uuid, public.actor_source) from public, anon, authenticated;
revoke all on function private.propose_substitution(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function private.respond_substitution(uuid, boolean, public.actor_source, text, text) from public, anon, authenticated;
revoke all on function private.cancel_substitution(uuid) from public, anon, authenticated;
revoke all on function private.expire_substitutions() from public, anon, authenticated;
revoke all on function private.get_order_for_customer(text, text) from public, anon, authenticated;
revoke all on function private.customer_respond_substitution(text, text, uuid, boolean) from public, anon, authenticated;

-- Servidor (service_role)
create or replace function public.store_get_order(p_order_number text, p_token_hash text)
returns jsonb language sql stable security definer set search_path = ''
as $$ select private.get_order_for_customer(p_order_number, p_token_hash); $$;

create or replace function public.store_respond_substitution(p_order_number text, p_token_hash text, p_request_id uuid, p_approved boolean)
returns public.substitution_status language sql security definer set search_path = ''
as $$ select private.customer_respond_substitution(p_order_number, p_token_hash, p_request_id, p_approved); $$;

create or replace function public.store_expire_substitutions()
returns integer language sql security definer set search_path = ''
as $$ select private.expire_substitutions(); $$;

revoke all on function public.store_get_order(text, text) from public, anon, authenticated;
revoke all on function public.store_respond_substitution(text, text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.store_expire_substitutions() from public, anon, authenticated;
grant execute on function public.store_get_order(text, text) to service_role;
grant execute on function public.store_respond_substitution(text, text, uuid, boolean) to service_role;
grant execute on function public.store_expire_substitutions() to service_role;

-- Panel
create or replace function public.admin_propose_substitution(p_item_id uuid, p_product_id uuid default null, p_quantity integer default null)
returns uuid language sql security definer set search_path = ''
as $$ select private.propose_substitution(p_item_id, p_product_id, p_quantity); $$;

create or replace function public.admin_record_substitution_response(p_request_id uuid, p_approved boolean, p_channel text, p_evidence text)
returns public.substitution_status language sql security definer set search_path = ''
as $$ select private.respond_substitution(p_request_id, p_approved, 'admin', p_channel, p_evidence); $$;

create or replace function public.admin_cancel_substitution(p_request_id uuid)
returns void language sql security definer set search_path = ''
as $$ select private.cancel_substitution(p_request_id); $$;

revoke all on function public.admin_propose_substitution(uuid, uuid, integer) from public, anon;
revoke all on function public.admin_record_substitution_response(uuid, boolean, text, text) from public, anon;
revoke all on function public.admin_cancel_substitution(uuid) from public, anon;
grant execute on function public.admin_propose_substitution(uuid, uuid, integer) to authenticated;
grant execute on function public.admin_record_substitution_response(uuid, boolean, text, text) to authenticated;
grant execute on function public.admin_cancel_substitution(uuid) to authenticated;

commit;
