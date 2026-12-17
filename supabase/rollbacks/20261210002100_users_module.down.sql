-- ===========================================================================
-- REVERSA de 20261210002100_users_module. NO es una migración: solo se
-- ejecuta a mano, con autorización. Requiere revertir antes la 2200.
-- Una sola transacción. Se niega a continuar (sin cambiar nada) si alguna
-- cuenta tiene rol Encargado u Operador: primero hay que cambiarles el rol o
-- decidir qué hacer con esas cuentas. Los enlaces de acceso (temporales, de
-- 48 h) se pierden; la auditoría (private.audit_log) se conserva.
--   psql … -v ON_ERROR_STOP=1 -f supabase/rollbacks/20261210002100_users_module.down.sql
-- ===========================================================================

begin;

do $$
begin
  if to_regclass('public.products') is not null
     and exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'products' and column_name = 'publication_status') then
    raise exception 'reversa_bloqueada: primero revierte 20261210002200_catalog_review.';
  end if;
  if exists (select 1 from public.user_roles where role_code in ('manager', 'operator')) then
    raise exception 'reversa_bloqueada: hay cuentas con rol Encargado u Operador.';
  end if;
end;
$$;

-- Funciones públicas y del servidor.
drop function if exists public.store_access_link_attach(uuid, uuid);
drop function if exists public.store_access_link_claim(text);
drop function if exists public.store_access_link_lookup(text);
drop function if exists public.admin_record_link_email(uuid, boolean, text);
drop function if exists public.admin_set_admin_permission(text, boolean);
drop function if exists public.admin_set_user_active(uuid, boolean);
drop function if exists public.admin_set_user_role(uuid, text);
drop function if exists public.admin_revoke_access_link(uuid);
drop function if exists public.admin_reset_user_access(uuid);
drop function if exists public.admin_invite_user(text, text, text);

-- Reglas en tablas existentes.
drop trigger if exists guard_user_roles_rules on public.user_roles;
drop trigger if exists guard_admin_users_rules on public.admin_users;
drop trigger if exists guard_role_permissions_rules on public.role_permissions;

-- Funciones privadas (antes de la tabla: valid_access_link usa su tipo de fila).
drop function if exists private.assert_link_rate(uuid);
drop function if exists private.valid_access_link(text, boolean);
drop function if exists private.close_user_sessions(uuid);
drop function if exists private.new_access_token();
drop function if exists private.assert_manageable_user(uuid, uuid);
drop function if exists private.assert_users_manager();
drop function if exists private.guard_role_permissions_rules();
drop function if exists private.guard_admin_users_rules();
drop function if exists private.guard_user_roles_rules();
drop function if exists private.request_from_api();

-- Enlaces de acceso (tabla con sus triggers y política, luego tipo y funciones de trigger).
drop table if exists public.access_links;
drop type if exists public.access_link_kind;
drop function if exists private.guard_access_links_delete();
drop function if exists private.audit_access_links();

-- Roles nuevos (sin cuentas, comprobado arriba).
delete from public.role_permissions where role_code in ('manager', 'operator');
delete from public.roles where code in ('manager', 'operator');
alter table public.roles drop constraint if exists roles_code_check;
alter table public.roles add constraint roles_code_check check (code in ('owner', 'admin'));

delete from supabase_migrations.schema_migrations where version = '20261210002100';

commit;
