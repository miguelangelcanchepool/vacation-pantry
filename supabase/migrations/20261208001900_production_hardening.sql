-- ===========================================================================
-- Vacation Pantry · Preparación para producción.
-- PENDIENTE DE AUTORIZACIÓN: no se ha ejecutado.
--
-- 1. MFA (aal2) obligatorio en la base para todo permiso administrativo
--    (V2 10.3 / 17). Solo la lectura del propio perfil, rol y permisos se
--    permite con aal1, para que el portal pueda pedir el segundo factor.
-- 2. Auditoría con el origen correcto: las funciones del servidor declaran
--    si actúa el cliente (enlace del pedido), el sistema (tareas) o la
--    pasarela (webhook). Antes todo lo hecho con la llave secreta quedaba
--    como "system".
-- 3. Tareas programadas (V2 7.5) tolerantes a errores: un pedido que falla
--    no detiene a los demás, dos ejecuciones simultáneas no procesan el
--    mismo registro y el resultado queda en la auditoría.
-- 4. Notificaciones de pago: reintento seguro de las que fallaron y lista
--    para la conciliación; un pago aprobado nunca retrocede por una
--    notificación atrasada.
-- ===========================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. MFA en la base
-- ---------------------------------------------------------------------------

-- Lógica original de has_permission, sin exigir MFA. Solo para leer lo propio.
create or replace function private.holds_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.role_permissions rp on rp.role_code = ur.role_code
    join public.admin_users au on au.id = ur.user_id
    where ur.user_id = (select auth.uid())
      and au.is_active
      and rp.permission_code = p_permission
  );
$$;

create or replace function private.session_is_aal2()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2';
$$;

-- Todas las políticas, funciones del panel y Storage usan has_permission:
-- desde aquí exigen una sesión con MFA verificado.
create or replace function private.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.session_is_aal2() and private.holds_permission(p_permission);
$$;

revoke all on function private.holds_permission(text) from public, anon;
revoke all on function private.session_is_aal2() from public, anon;
grant execute on function private.holds_permission(text) to authenticated;
grant execute on function private.session_is_aal2() to authenticated;

-- Lectura de lo propio con aal1 (pantalla de MFA). Mismo alcance que antes.
drop policy if exists admin_users_read_self on public.admin_users;
create policy admin_users_read_self
on public.admin_users
for select
to authenticated
using (
  id = (select auth.uid())
  and (select private.holds_permission('catalog.read'))
);

drop policy if exists user_roles_read_self_or_manager on public.user_roles;
create policy user_roles_read_self_or_manager
on public.user_roles
for select
to authenticated
using (
  (select private.has_permission('users.manage'))
  or (
    user_id = (select auth.uid())
    and (select private.holds_permission('catalog.read'))
  )
);

drop policy if exists role_permissions_read_admins on public.role_permissions;
create policy role_permissions_read_admins
on public.role_permissions
for select
to authenticated
using (
  (select private.has_permission('users.manage'))
  or (
    private.holds_permission(permission_code)
    and exists (
      select 1
      from public.user_roles ur
      where ur.user_id = (select auth.uid())
        and ur.role_code = role_permissions.role_code
    )
  )
);

-- ---------------------------------------------------------------------------
-- 2. Origen de la acción en la auditoría
-- ---------------------------------------------------------------------------

-- Las funciones de servidor fijan app.actor_source solo para su transacción.
create or replace function private.set_actor_source(p_source public.actor_source)
returns void
language sql
set search_path = ''
as $$
  select set_config('app.actor_source', p_source::text, true);
$$;

revoke all on function private.set_actor_source(public.actor_source) from public, anon, authenticated;

create or replace function private.audit_actor_source(p_actor uuid)
returns public.actor_source
language plpgsql
stable
set search_path = ''
as $$
declare
  v_declared text;
  v_role text;
begin
  if p_actor is not null then
    return 'admin'::public.actor_source;
  end if;

  v_declared := nullif(current_setting('app.actor_source', true), '');
  if v_declared in ('customer', 'system', 'webhook') then
    return v_declared::public.actor_source;
  end if;

  v_role := nullif(current_setting('request.jwt.claim.role', true), '');
  if v_role is null then
    begin
      v_role := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
    exception
      when others then
        v_role := null;
    end;
  end if;
  if v_role is null then
    v_role := nullif(current_setting('role', true), 'none');
  end if;

  if v_role = 'service_role' then
    return 'system'::public.actor_source;
  end if;
  return 'webhook'::public.actor_source;
end;
$$;

revoke all on function private.audit_actor_source(uuid) from public, anon, authenticated;

-- Envoltorios del servidor con su origen (mismas firmas y permisos).
create or replace function public.store_create_order(p jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  perform private.set_actor_source('customer');
  return private.create_order(p - 'source' - 'override_lead_time_reason');
end;
$$;

create or replace function public.store_start_payment(p_order_id uuid, p_provider_code text, p_proof_channel text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  perform private.set_actor_source('customer');
  return private.start_payment(p_order_id, p_provider_code, p_proof_channel);
end;
$$;

create or replace function public.store_respond_substitution(p_order_number text, p_token_hash text, p_request_id uuid, p_approved boolean)
returns public.substitution_status language plpgsql security definer set search_path = ''
as $$
begin
  perform private.set_actor_source('customer');
  return private.customer_respond_substitution(p_order_number, p_token_hash, p_request_id, p_approved);
end;
$$;

-- `source` = 'webhook' (notificación) o 'system' (conciliación).
create or replace function public.store_record_gateway_payment(p jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  perform private.set_actor_source(case when p ->> 'source' = 'system' then 'system' else 'webhook' end::public.actor_source);
  return private.record_gateway_payment(p);
end;
$$;

create or replace function public.store_complete_refund(p_refund_id uuid, p_status public.refund_status, p_provider_refund_id text)
returns public.refund_status language plpgsql security definer set search_path = ''
as $$
begin
  perform private.set_actor_source('system');
  return private.complete_refund(p_refund_id, p_status, p_provider_refund_id, 'system');
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Tareas programadas
-- ---------------------------------------------------------------------------

-- Resultado de una tarea en private.audit_log (acción 'update' sobre la
-- pseudo-tabla scheduled_jobs; record_id = nombre de la tarea). Solo se
-- registra cuando hubo cambios o errores, para no llenar el historial.
create or replace function private.log_job_run(p_job text, p_result jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.audit_log (actor_user_id, actor_source, action, table_name, record_id, new_data)
  values (null, 'system', 'update', 'scheduled_jobs', left(p_job, 80), p_result);
$$;

revoke all on function private.log_job_run(text, jsonb) from public, anon, authenticated;

create or replace function private.expire_unpaid_orders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_number text;
  v_count integer := 0;
  v_expired jsonb := '[]'::jsonb;
  v_failed jsonb := '[]'::jsonb;
begin
  perform private.set_actor_source('system');
  for v_id, v_number in
    select o.id, o.order_number from public.orders o
    where o.status = 'pending_payment'
      and o.payment_due_at < now()
      and not exists (select 1 from public.payments p where p.order_id = o.id and p.status in ('in_process', 'approved'))
    order by o.payment_due_at
    limit 200
    for update of o skip locked
  loop
    begin
      perform private.transition_order_status(v_id, 'cancelled', 'system', 'Pago no recibido dentro del plazo.');
      v_count := v_count + 1;
      v_expired := v_expired || to_jsonb(v_number);
    exception
      when others then
        v_failed := v_failed || jsonb_build_object('order_number', v_number, 'error', left(sqlerrm, 200));
    end;
  end loop;
  if v_count > 0 or jsonb_array_length(v_failed) > 0 then
    perform private.log_job_run('expire_unpaid_orders',
      jsonb_build_object('expired', v_count, 'orders', v_expired, 'failed', v_failed));
  end if;
  return v_count;
end;
$$;

create or replace function private.expire_substitutions()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_count integer := 0;
  v_failed jsonb := '[]'::jsonb;
begin
  perform private.set_actor_source('system');
  for v_id in
    select s.id from public.substitution_requests s
    where s.status = 'pending' and s.expires_at <= now()
      and exists (select 1 from public.orders o
                  where o.id = s.order_id and o.status in ('preparing', 'awaiting_substitution_approval'))
    order by s.expires_at limit 200
    for update of s skip locked
  loop
    begin
      update public.substitution_requests set status = 'expired' where id = v_id and status = 'pending';
      if found then
        perform private.apply_substitution_outcome(v_id, 'system');
        v_count := v_count + 1;
      end if;
    exception
      when others then
        v_failed := v_failed || jsonb_build_object('request_id', v_id, 'error', left(sqlerrm, 200));
    end;
  end loop;
  if v_count > 0 or jsonb_array_length(v_failed) > 0 then
    perform private.log_job_run('expire_substitutions', jsonb_build_object('expired', v_count, 'failed', v_failed));
  end if;
  return v_count;
end;
$$;

-- Resultado de la conciliación con la pasarela (se ejecuta en el servidor).
create or replace function public.store_log_job_run(p_job text, p_result jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_job !~ '^[a-z_]{3,60}$' then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  perform private.log_job_run(p_job, coalesce(p_result, '{}'::jsonb));
end;
$$;

revoke all on function public.store_log_job_run(text, jsonb) from public, anon, authenticated;
grant execute on function public.store_log_job_run(text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Notificaciones de pago
-- ---------------------------------------------------------------------------

-- Si la misma notificación llega de nuevo y su procesamiento anterior falló
-- (no por una alerta de negocio), se devuelve su id para reprocesarla.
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

  if v_id is null and p_signature_valid then
    update private.payment_events
    set processed_at = null, processing_error = null
    where provider_code = p_provider_code and provider_event_id = p_event_id
      and signature_valid
      and processed_at is not null
      and processing_error is not null
      and processing_error not like 'alert:%'
      and processing_error not like 'ignored:%'
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

-- Notificaciones válidas pendientes o fallidas de los últimos 3 días, para la
-- conciliación. Se marcan como tomadas (processed_at) para que dos
-- ejecuciones simultáneas no las procesen a la vez.
create or replace function public.store_claim_payment_events_for_retry(p_limit integer default 50)
returns table (id bigint, provider_code text, topic text, resource_id text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with picked as (
    select e.id from private.payment_events e
    where e.signature_valid
      and e.received_at > now() - interval '3 days'
      and (
        (e.processed_at is null and e.received_at < now() - interval '10 minutes')
        or (e.processing_error is not null and e.processing_error not like 'alert:%' and e.processing_error not like 'ignored:%'
            and e.processed_at < now() - interval '10 minutes')
      )
    order by e.received_at
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
    for update skip locked
  )
  update private.payment_events e
  set processed_at = now(), processing_error = 'retrying'
  from picked
  where e.id = picked.id
  returning e.id, e.provider_code, e.topic, e.resource_id;
end;
$$;

revoke all on function public.store_claim_payment_events_for_retry(integer) from public, anon, authenticated;
grant execute on function public.store_claim_payment_events_for_retry(integer) to service_role;


-- Copia de 20261208001500 con la protección contra notificaciones atrasadas.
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

  -- Las notificaciones pueden llegar en desorden: un pago aprobado o
  -- reembolsado nunca retrocede a pendiente, en proceso, rechazado o
  -- cancelado, y un reembolso total no vuelve a parcial.
  if (v_from in ('approved', 'partially_refunded', 'refunded')
      and v_status in ('pending', 'in_process', 'rejected', 'cancelled'))
     or (v_from = 'refunded' and v_status = 'partially_refunded') then
    v_status := v_from;
  end if;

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

commit;
