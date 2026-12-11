-- Reversa de 20261210002300_order_share_link (transaccional).
-- Restaura las dos funciones de lectura tal como estaban y elimina el enlace
-- adicional. Los enlaces adicionales enviados por WhatsApp dejan de funcionar;
-- el enlace original de cada cliente sigue intacto.
begin;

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

drop function if exists public.admin_issue_order_share_link(uuid, text);
drop function if exists private.issue_order_share_link(uuid, text);
drop function if exists private.order_token_matches(uuid, text, text);
drop table if exists private.order_share_links;

delete from supabase_migrations.schema_migrations where version = '20261210002300';

commit;
