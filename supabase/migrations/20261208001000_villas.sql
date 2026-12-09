-- ===========================================================================
-- Vacation Pantry · Etapa B · Villas informativas (V2 4.3, migración 7)
-- PENDIENTE DE AUTORIZACIÓN: no se ha ejecutado.
--
-- Solo informativas: sin llaves foráneas hacia o desde pedidos (decisión 11).
-- Público: solo villas publicadas y vigentes. Escritura: villas.write.
-- ===========================================================================

begin;

create table public.partner_villas (
  id uuid primary key default gen_random_uuid(),
  slug text not null check (slug ~ '^[a-z0-9-]+$'),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  location_es text not null check (char_length(btrim(location_es)) between 1 and 120),
  location_en text not null check (char_length(btrim(location_en)) between 1 and 120),
  description_es text,
  description_en text,
  website_url text check (website_url ~ '^https://'),
  image_path text not null,
  image_alt_es text not null check (char_length(btrim(image_alt_es)) > 0),
  image_alt_en text not null check (char_length(btrim(image_alt_en)) > 0),
  is_published boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint partner_villas_image_path_ck check (image_path like 'villas/' || id::text || '/%')
);

create unique index partner_villas_slug_uq on public.partner_villas (slug) where deleted_at is null;
create index partner_villas_sort_idx on public.partner_villas (sort_order) where deleted_at is null;

create trigger partner_villas_set_updated_at
before update on public.partner_villas
for each row execute function public.set_updated_at();

create trigger partner_villas_audit
after insert or update or delete on public.partner_villas
for each row execute function private.audit_trigger();

alter table public.partner_villas enable row level security;
revoke all on public.partner_villas from public, anon, authenticated;

grant select on public.partner_villas to anon;
grant select, insert, update on public.partner_villas to authenticated;

create policy partner_villas_public_read
on public.partner_villas for select to anon
using (is_published and deleted_at is null);

-- catalog.read = cuenta administrativa activa (mismo criterio que Etapa A).
create policy partner_villas_admin_read
on public.partner_villas for select to authenticated
using ((select private.has_permission('catalog.read')));

create policy partner_villas_admin_insert
on public.partner_villas for insert to authenticated
with check ((select private.has_permission('villas.write')));

create policy partner_villas_admin_update
on public.partner_villas for update to authenticated
using ((select private.has_permission('villas.write')))
with check ((select private.has_permission('villas.write')));

commit;
