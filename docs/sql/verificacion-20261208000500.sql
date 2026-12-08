-- Verificación de la migración 20261208000500_public_views_fix.sql
--
-- Ejecutar DESPUÉS de aplicar la migración, en el SQL Editor (rol postgres).
-- Todo corre dentro de una transacción que termina en ROLLBACK: no deja
-- cambios. Cada comprobación lanza un error si el resultado no es el esperado;
-- si el script termina, todas pasaron (los avisos NOTICE muestran el detalle).
--
-- La sección D necesita una cuenta administrativa activa con settings.write
-- (por ejemplo, el primer Owner). Si todavía no existe, la sección se omite.

begin;

-- ---------------------------------------------------------------------------
-- A. Catálogo: qué expone cada vista y qué privilegios tiene
-- ---------------------------------------------------------------------------

do $$
declare
  v_cols text;
begin
  -- A1. Columnas de public_store_settings: exactamente las cuatro previstas.
  select string_agg(attname, ',' order by attnum) into v_cols
  from pg_attribute
  where attrelid = 'public.public_store_settings'::regclass
    and attnum > 0 and not attisdropped;
  if v_cols is distinct from 'timezone,min_lead_hours,delivery_fee_cents,prices_include_tax' then
    raise exception 'A1: columnas inesperadas en public_store_settings: %', v_cols;
  end if;

  -- A2. Columnas de current_exchange_rate.
  select string_agg(attname, ',' order by attnum) into v_cols
  from pg_attribute
  where attrelid = 'public.current_exchange_rate'::regclass
    and attnum > 0 and not attisdropped;
  if v_cols is distinct from 'base_currency,quote_currency,mxn_per_unit,effective_from' then
    raise exception 'A2: columnas inesperadas en current_exchange_rate: %', v_cols;
  end if;

  -- A3. Columnas de store_settings que anon puede leer: id + las cuatro públicas.
  select string_agg(attname, ',' order by attname) into v_cols
  from pg_attribute
  where attrelid = 'public.store_settings'::regclass
    and attnum > 0 and not attisdropped
    and has_column_privilege('anon', attrelid, attnum, 'SELECT');
  if v_cols is distinct from 'delivery_fee_cents,id,min_lead_hours,prices_include_tax,timezone' then
    raise exception 'A3: anon lee columnas inesperadas de store_settings: %', v_cols;
  end if;

  -- A4. anon no tiene ningún privilegio de escritura en store_settings.
  if has_table_privilege('anon', 'public.store_settings', 'INSERT,UPDATE,DELETE,TRUNCATE') then
    raise exception 'A4: anon puede escribir en store_settings';
  end if;

  -- A5. Las vistas solo tienen SELECT para anon y authenticated.
  if has_table_privilege('anon', 'public.public_store_settings', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     or has_table_privilege('authenticated', 'public.public_store_settings', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     or has_table_privilege('anon', 'public.current_exchange_rate', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     or has_table_privilege('authenticated', 'public.current_exchange_rate', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
    raise exception 'A5: alguna vista pública conserva privilegios de escritura';
  end if;
  if not (has_table_privilege('anon', 'public.public_store_settings', 'SELECT')
      and has_table_privilege('authenticated', 'public.public_store_settings', 'SELECT')
      and has_table_privilege('anon', 'public.current_exchange_rate', 'SELECT')
      and has_table_privilege('authenticated', 'public.current_exchange_rate', 'SELECT')) then
    raise exception 'A5: falta SELECT en alguna vista pública';
  end if;

  -- A6. security_invoker y RLS siguen activos.
  if not exists (select 1 from pg_class where oid = 'public.public_store_settings'::regclass
                 and 'security_invoker=true' = any (reloptions))
     or not exists (select 1 from pg_class where oid = 'public.current_exchange_rate'::regclass
                 and 'security_invoker=true' = any (reloptions))
     or not (select relrowsecurity from pg_class where oid = 'public.store_settings'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.exchange_rates'::regclass) then
    raise exception 'A6: falta security_invoker o RLS';
  end if;

  -- A7. authenticated conserva SELECT y UPDATE en store_settings (para settings.write).
  if not has_table_privilege('authenticated', 'public.store_settings', 'SELECT,UPDATE') then
    raise exception 'A7: authenticated perdió SELECT o UPDATE en store_settings';
  end if;

  raise notice 'A: catálogo correcto';
end $$;

-- ---------------------------------------------------------------------------
-- B. Visitante anónimo
-- ---------------------------------------------------------------------------

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

do $$
declare
  v_count int;
begin
  -- B1. Lee la vista pública: una fila.
  select count(*) into v_count from public.public_store_settings;
  if v_count <> 1 then
    raise exception 'B1: public_store_settings devolvió % filas (se esperaba 1)', v_count;
  end if;

  -- B2. Lee el tipo de cambio vigente sin error (0 filas mientras no haya tasas).
  perform * from public.current_exchange_rate;

  -- B3. No puede leer columnas administrativas de store_settings.
  begin
    perform bank_transfer_instructions_es from public.store_settings;
    raise exception 'B3: anon leyó bank_transfer_instructions_es';
  exception when insufficient_privilege then null;
  end;

  begin
    perform transfer_whatsapp_number from public.store_settings;
    raise exception 'B3: anon leyó transfer_whatsapp_number';
  exception when insufficient_privilege then null;
  end;

  -- B4. No puede leer tablas administrativas.
  begin
    perform 1 from public.admin_users;
    raise exception 'B4: anon leyó admin_users';
  exception when insufficient_privilege then null;
  end;

  begin
    perform 1 from public.tax_profiles;
    raise exception 'B4: anon leyó tax_profiles';
  exception when insufficient_privilege then null;
  end;

  -- B5. Escrituras en las vistas: deben fallar.
  begin
    update public.public_store_settings set min_lead_hours = 0;
    raise exception 'B5: anon actualizó public_store_settings';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.public_store_settings (timezone) values ('UTC');
    raise exception 'B5: anon insertó en public_store_settings';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.public_store_settings;
    raise exception 'B5: anon borró de public_store_settings';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.current_exchange_rate;
    raise exception 'B5: anon borró de current_exchange_rate';
  exception when insufficient_privilege or object_not_in_prerequisite_state then null;
  end;

  -- B6. Escrituras directas en las tablas: deben fallar.
  begin
    update public.store_settings set min_lead_hours = 0;
    raise exception 'B6: anon actualizó store_settings';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.exchange_rates (quote_currency, mxn_per_unit, effective_from)
    values ('USD', 1, now());
    raise exception 'B6: anon insertó en exchange_rates';
  exception when insufficient_privilege then null;
  end;

  raise notice 'B: visitante anónimo correcto';
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- C. Usuario autenticado SIN cuenta administrativa
-- ---------------------------------------------------------------------------

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated","aal":"aal2"}', true);

do $$
declare
  v_count int;
begin
  -- C1. RLS no le muestra la configuración completa.
  select count(*) into v_count from public.store_settings;
  if v_count <> 0 then
    raise exception 'C1: un usuario sin cuenta administrativa vio store_settings';
  end if;

  -- C2. Actualizar la tabla no afecta ninguna fila (RLS).
  update public.store_settings set min_lead_hours = 0;
  get diagnostics v_count = row_count;
  if v_count <> 0 then
    raise exception 'C2: un usuario sin cuenta administrativa actualizó store_settings';
  end if;

  -- C3. Escribir a través de la vista falla por privilegios.
  begin
    update public.public_store_settings set min_lead_hours = 0;
    raise exception 'C3: authenticated actualizó public_store_settings';
  exception when insufficient_privilege then null;
  end;

  raise notice 'C: usuario autenticado sin cuenta correcto';
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- D. Administrador activo con settings.write (se omite si no existe)
-- ---------------------------------------------------------------------------

select set_config('test.admin_id', coalesce((
  select au.id::text
  from public.admin_users au
  join public.user_roles ur on ur.user_id = au.id
  join public.role_permissions rp on rp.role_code = ur.role_code
  where au.is_active and rp.permission_code = 'settings.write'
  order by au.created_at
  limit 1
), ''), true);

select set_config('request.jwt.claims', json_build_object(
  'sub', current_setting('test.admin_id', true),
  'role', 'authenticated',
  'aal', 'aal2'
)::text, true)
where current_setting('test.admin_id', true) <> '';

set local role authenticated;

do $$
declare
  v_count int;
begin
  if current_setting('test.admin_id', true) = '' then
    raise notice 'D: omitida (no hay administrador activo con settings.write)';
    return;
  end if;

  -- D1. Lee la fila completa de configuración (incluidos los campos internos).
  perform bank_transfer_instructions_es, transfer_whatsapp_number from public.store_settings;
  select count(*) into v_count from public.store_settings;
  if v_count <> 1 then
    raise exception 'D1: el administrador no ve store_settings';
  end if;

  -- D2. Actualiza store_settings (mismo valor; el ROLLBACK final lo descarta).
  update public.store_settings set min_lead_hours = min_lead_hours where id = 1;
  get diagnostics v_count = row_count;
  if v_count <> 1 then
    raise exception 'D2: el administrador no pudo actualizar store_settings';
  end if;

  -- D3. Registra un tipo de cambio (el ROLLBACK final lo descarta).
  insert into public.exchange_rates (quote_currency, mxn_per_unit, effective_from)
  values ('USD', 17.5, now());

  -- D4. La vista sigue siendo de solo lectura también para él.
  begin
    update public.public_store_settings set min_lead_hours = min_lead_hours;
    raise exception 'D4: el administrador escribió a través de la vista';
  exception when insufficient_privilege then null;
  end;

  raise notice 'D: administrador con settings.write correcto';
end $$;

reset role;

rollback;
