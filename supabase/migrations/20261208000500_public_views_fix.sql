-- Vacation Pantry | Stage A / 5: corrección de las vistas públicas
--
-- Corrige dos defectos detectados al verificar la Etapa A en desarrollo:
--
-- 1. public_store_settings filtra con "where id = 1", pero anon no tenía
--    permiso de lectura sobre la columna id de store_settings. Con
--    security_invoker la vista se evalúa con los permisos de quien consulta,
--    así que la lectura anónima fallaba con "permission denied".
-- 2. Ambas vistas públicas recibieron INSERT, UPDATE y DELETE (y otros
--    privilegios) para anon y authenticated por los privilegios por defecto
--    del proyecto. Solo deben permitir SELECT.
--
-- No modifica tablas, políticas, roles, permisos, usuarios ni datos.

begin;

-- ---------------------------------------------------------------------------
-- 1. Comprobaciones previas: el modelo de seguridad sigue intacto
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_class
    where oid = 'public.public_store_settings'::regclass
      and 'security_invoker=true' = any (reloptions)
  ) then
    raise exception 'public_store_settings no tiene security_invoker=true';
  end if;

  if not exists (
    select 1 from pg_class
    where oid = 'public.current_exchange_rate'::regclass
      and 'security_invoker=true' = any (reloptions)
  ) then
    raise exception 'current_exchange_rate no tiene security_invoker=true';
  end if;

  if not (select relrowsecurity from pg_class
          where oid = 'public.store_settings'::regclass) then
    raise exception 'store_settings no tiene RLS activado';
  end if;

  if not (select relrowsecurity from pg_class
          where oid = 'public.exchange_rates'::regclass) then
    raise exception 'exchange_rates no tiene RLS activado';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Lectura anónima de public_store_settings
-- ---------------------------------------------------------------------------

-- La vista y la política store_settings_public_view_source filtran por id.
-- id es la llave de la fila única (siempre vale 1, por su CHECK) y no
-- contiene información administrativa. Solo se añade esta columna a las
-- cuatro que la migración 4 ya concedía a anon.
grant select (id) on public.store_settings to anon;

-- ---------------------------------------------------------------------------
-- 3. Las vistas públicas son de solo lectura
-- ---------------------------------------------------------------------------

-- Quitar todo privilegio (INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES,
-- TRIGGER y SELECT) y volver a conceder únicamente SELECT.
revoke all on public.public_store_settings
  from public, anon, authenticated;

revoke all on public.current_exchange_rate
  from public, anon, authenticated;

grant select on public.public_store_settings
  to anon, authenticated;

grant select on public.current_exchange_rate
  to anon, authenticated;

commit;
