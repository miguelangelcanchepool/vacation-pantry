-- ===========================================================================
-- Pedidos: enlace adicional de seguimiento para avisar por WhatsApp
-- ===========================================================================
-- El enlace privado del cliente solo se guarda como huella (SHA-256), así que
-- el portal no puede reconstruirlo. Al confirmar un pago, el personal genera un
-- enlace ADICIONAL para el mensaje de WhatsApp:
--   W1. Se guarda solo su huella, en una tabla privada (no expuesta por la API
--       ni legible desde el portal). El token en claro nunca llega a la base.
--   W2. El enlace original del cliente sigue funcionando; cualquiera de los dos
--       abre el mismo pedido (seguimiento y respuesta a sustituciones).
--   W3. Un pedido tiene a lo sumo un enlace adicional; generar otro reemplaza
--       al anterior.
--   W4. Solo con payments.verify y para pedidos con pago confirmado (ni
--       pendientes de pago ni cancelados). Queda en la auditoría sin la huella.
--   W5. Las dos funciones de lectura se copian tal cual de su última versión
--       (20261209002000 y 20261208001600); solo cambia la comparación del token.
-- No toca pedidos, pagos, importes, impuestos, catálogo ni permisos.
-- ===========================================================================

begin;

create table private.order_share_links (
  order_id uuid primary key references public.orders (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid,
  created_at timestamptz not null default now()
);

revoke all on table private.order_share_links from public, anon, authenticated;

-- ¿El token (huella en hex) abre este pedido? Original o enlace adicional.
create or replace function private.order_token_matches(p_order_id uuid, p_access_token_hash text, p_token_hash text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_access_token_hash = lower(p_token_hash)
    or exists (
      select 1 from private.order_share_links l
      where l.order_id = p_order_id and l.token_hash = lower(p_token_hash)
    );
$$;

revoke all on function private.order_token_matches(uuid, text, text) from public, anon, authenticated;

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
    and private.order_token_matches(o.id, o.access_token_hash, p_token_hash)
    and (o.delivered_at is null or o.delivered_at > now() - interval '30 days');
$$;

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
      and private.order_token_matches(o.id, o.access_token_hash, p_token_hash)
  ) then
    raise exception 'substitution_not_found' using errcode = 'P0002';
  end if;
  return private.respond_substitution(p_request_id, p_approved, 'customer', 'link', null);
end;
$$;

-- Registra (o reemplaza) el enlace adicional de un pedido con pago confirmado
-- y devuelve los datos para el mensaje. Recibe solo la huella del token.
create or replace function private.issue_order_share_link(p_payment_id uuid, p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('admin', 'payments.verify');
  v_order public.orders%rowtype;
  v_existed boolean;
begin
  if p_token_hash is null or lower(p_token_hash) !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_token_hash' using errcode = '22023';
  end if;
  select o.* into v_order
  from public.payments p
  join public.orders o on o.id = p.order_id
  where p.id = p_payment_id
  for update of o;
  if not found then
    raise exception 'payment_not_found' using errcode = 'P0002';
  end if;
  if v_order.status in ('pending_payment', 'cancelled') then
    raise exception 'order_not_confirmed' using errcode = 'check_violation';
  end if;

  select exists (select 1 from private.order_share_links where order_id = v_order.id) into v_existed;
  insert into private.order_share_links (order_id, token_hash, created_by, created_at)
  values (v_order.id, lower(p_token_hash), v_actor, now())
  on conflict (order_id) do update
    set token_hash = excluded.token_hash, created_by = excluded.created_by, created_at = excluded.created_at;

  insert into private.audit_log (actor_user_id, actor_source, action, table_name, record_id, old_data, new_data)
  values (v_actor, private.audit_actor_source(v_actor), case when v_existed then 'update' else 'insert' end,
          'private.order_share_links', v_order.id::text, null,
          jsonb_build_object('order_id', v_order.id, 'purpose', 'whatsapp_payment_confirmed'));

  return jsonb_build_object(
    'order_number', v_order.order_number,
    'customer_name', v_order.customer_name,
    'customer_phone', v_order.customer_phone,
    'locale', v_order.locale
  );
end;
$$;

create or replace function public.admin_issue_order_share_link(p_payment_id uuid, p_token_hash text)
returns jsonb language sql security definer set search_path = ''
as $$ select private.issue_order_share_link(p_payment_id, p_token_hash); $$;

revoke all on function private.issue_order_share_link(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_issue_order_share_link(uuid, text) from public, anon;
grant execute on function public.admin_issue_order_share_link(uuid, text) to authenticated;

commit;
