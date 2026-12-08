
-- Vacation Pantry | Stage A / 2: admin access
-- Revision: 2026-12-07
-- Revision: 2026-12-08 — ajustes de lectura y seguridad:
--   a) SELECT para authenticated en public.user_roles.
--   b) El Owner (users.manage) consulta todos los perfiles de administradores;
--      cada administrador con cuenta activa lee su propio perfil.
--   c) Las políticas SELECT de admin_users, roles, permissions,
--      role_permissions y user_roles exigen cuenta activa mediante
--      private.has_permission().
--
-- admin_users permanece en public porque las FK y la función de permisos
-- de la arquitectura la referencian como public.admin_users.
-- Las tablas NO son públicas: RLS y grants limitan el acceso.
--
-- IMPORTANTE:
-- 1. Esta migración crea roles/permisos, pero NO crea el primer Owner.
-- 2. El alta del Owner inicial se hará mediante un procedimiento controlado
--    después de invitar/crear al usuario en Supabase Auth y confirmar su correo.
-- 3. Las operaciones de escritura administrativas se harán desde servidor.
-- 4. La protección de Owner (no degradar/desactivar/eliminar y garantizar
--    al menos un Owner activo) debe aplicarse también en las funciones
--    administrativas de servidor antes de habilitar la gestión de usuarios.
-- 5. MFA (aal2) se validará en políticas/operaciones sensibles y en servidor.

begin;

-- ---------------------------------------------------------------------------
-- 1. Tablas de administración
-- ---------------------------------------------------------------------------

create table public.admin_users (
  id uuid primary key references auth.users(id) on delete restrict,
  full_name text not null
    check (char_length(btrim(full_name)) between 1 and 120),
  email extensions.citext not null unique,
  is_active boolean not null default true,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.roles (
  code text primary key check (code in ('owner', 'admin')),
  name_es text not null,
  description text,
  is_system boolean not null default true
);

create table public.permissions (
  code text primary key,
  description text not null
);

create table public.role_permissions (
  role_code text not null
    references public.roles(code) on delete cascade,
  permission_code text not null
    references public.permissions(code) on delete cascade,
  primary key (role_code, permission_code)
);

create table public.user_roles (
  user_id uuid not null
    references public.admin_users(id) on delete cascade,
  role_code text not null
    references public.roles(code) on delete restrict,
  granted_by uuid
    references public.admin_users(id) on delete restrict,
  granted_at timestamptz not null default now(),
  primary key (user_id, role_code),
  constraint user_roles_one_role_per_user unique (user_id)
);

create trigger admin_users_set_updated_at
before update on public.admin_users
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. RLS y permisos SQL
-- ---------------------------------------------------------------------------

alter table public.admin_users enable row level security;
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.user_roles enable row level security;

-- No se concede acceso a anon ni permisos de escritura a authenticated.
revoke all on public.admin_users, public.roles, public.permissions,
  public.role_permissions, public.user_roles from anon, authenticated;

-- Solo lectura. Las filas visibles las decide RLS (sección 5).
grant select on public.admin_users to authenticated;
grant select on public.roles, public.permissions, public.role_permissions,
  public.user_roles to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Catálogo de roles y permisos
-- ---------------------------------------------------------------------------

insert into public.roles (code, name_es, description, is_system) values
  ('owner', 'Propietario', 'Autoridad máxima de la tienda', true),
  ('admin', 'Administrador', 'Administración operativa', true)
on conflict (code) do nothing;

insert into public.permissions (code, description) values
  ('catalog.read', 'Consultar catálogo completo'),
  ('catalog.write', 'Crear y editar catálogo'),
  ('prices.write', 'Modificar precios y perfiles fiscales de productos'),
  ('costs.read', 'Consultar costos y márgenes'),
  ('costs.write', 'Registrar costos y gastos'),
  ('orders.read', 'Consultar pedidos y datos del cliente'),
  ('orders.create', 'Crear pedidos manuales'),
  ('orders.operate', 'Operar pedidos y sustituciones'),
  ('orders.deliver', 'Gestionar entregas'),
  ('orders.cancel', 'Cancelar pedidos'),
  ('orders.override_lead_time', 'Omitir anticipación mínima con motivo'),
  ('payments.read', 'Consultar pagos'),
  ('payments.verify', 'Verificar transferencias'),
  ('refunds.create', 'Crear reembolsos'),
  ('coupons.write', 'Administrar cupones'),
  ('villas.write', 'Administrar villas informativas'),
  ('settings.write', 'Modificar configuración general'),
  ('tax.write', 'Administrar perfiles fiscales'),
  ('reports.read', 'Consultar reportes'),
  ('reports.profitability', 'Consultar rentabilidad'),
  ('reports.export', 'Exportar reportes'),
  ('users.manage', 'Invitar y administrar administradores'),
  ('audit.read', 'Consultar auditoría')
on conflict (code) do nothing;

-- Owner recibe todos los permisos existentes.
insert into public.role_permissions (role_code, permission_code)
select 'owner', p.code
from public.permissions p
on conflict do nothing;

-- Admin recibe una lista explícita de permisos operativos.
-- La allowlist evita que un permiso nuevo se otorgue automáticamente
-- a los administradores en futuras actualizaciones del catálogo.
-- users.manage queda reservado al Owner.
insert into public.role_permissions (role_code, permission_code)
select 'admin', p.code
from public.permissions p
where p.code in (
  'catalog.read',
  'catalog.write',
  'prices.write',
  'costs.read',
  'costs.write',
  'orders.read',
  'orders.create',
  'orders.operate',
  'orders.deliver',
  'orders.cancel',
  'orders.override_lead_time',
  'payments.read',
  'payments.verify',
  'refunds.create',
  'coupons.write',
  'villas.write',
  'settings.write',
  'tax.write',
  'reports.read',
  'reports.profitability',
  'reports.export',
  'audit.read'
)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 4. Función de autorización
-- Debe existir ANTES de crear las políticas RLS que la invocan.
-- SECURITY DEFINER evita recursión de RLS al consultar las tablas de acceso.
-- ---------------------------------------------------------------------------

create or replace function private.has_permission(p_permission text)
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

revoke all on function private.has_permission(text) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.has_permission(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Políticas de lectura
-- ---------------------------------------------------------------------------

-- Cuenta activa: private.has_permission() solo devuelve true si el usuario
-- existe en admin_users con is_active = true, tiene rol y ese rol incluye el
-- permiso. Una cuenta desactivada o sin rol no supera ninguna comprobación.
-- Como comprobación de "cuenta administrativa activa" se usa
-- private.has_permission('catalog.read'), que tienen Owner y Admin.
--
-- Dependencias entre políticas (sin ciclos):
--   permissions, roles, user_roles -> solo private.has_permission()
--   role_permissions               -> user_roles
-- Las políticas no consultan admin_users; private.has_permission() lo hace
-- como SECURITY DEFINER, sin pasar por RLS.

-- Cada administrador con cuenta activa puede leer su propio perfil.
create policy admin_users_read_self
on public.admin_users
for select
to authenticated
using (
  id = (select auth.uid())
  and (select private.has_permission('catalog.read'))
);

-- El Owner (users.manage, cuenta activa) puede leer todos los perfiles.
create policy admin_users_read_managers
on public.admin_users
for select
to authenticated
using ((select private.has_permission('users.manage')));

-- Permisos: los 23 son visibles para cualquier cuenta administrativa activa
-- (V2, sección 11).
create policy permissions_read_admins
on public.permissions
for select
to authenticated
using (
  (select private.has_permission('users.manage'))
  or (select private.has_permission('catalog.read'))
);

-- Roles: visibles para cualquier cuenta administrativa activa.
create policy roles_read_admins
on public.roles
for select
to authenticated
using (
  (select private.has_permission('users.manage'))
  or (select private.has_permission('catalog.read'))
);

-- Asignación de rol: la propia (con cuenta activa) o todas con users.manage.
create policy user_roles_read_self_or_manager
on public.user_roles
for select
to authenticated
using (
  (select private.has_permission('users.manage'))
  or (
    user_id = (select auth.uid())
    and (select private.has_permission('catalog.read'))
  )
);

-- Permisos por rol: los del propio rol que el usuario activo tiene, o todos
-- con users.manage.
create policy role_permissions_read_admins
on public.role_permissions
for select
to authenticated
using (
  (select private.has_permission('users.manage'))
  or (
    private.has_permission(permission_code)
    and exists (
      select 1
      from public.user_roles ur
      where ur.user_id = (select auth.uid())
        and ur.role_code = role_permissions.role_code
    )
  )
);

commit;
