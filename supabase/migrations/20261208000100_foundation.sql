-- Vacation Pantry | Stage A / 1: foundation
-- Draft generated from VACATION_PANTRY_DATABASE_ARCHITECTURE_V2.md
-- Target: Supabase DEVELOPMENT project only. Review before applying.
begin;

create extension if not exists pgcrypto with schema extensions;
create extension if not exists citext with schema extensions;
create extension if not exists unaccent with schema extensions;

create schema if not exists private;
create schema if not exists reporting;

comment on schema private is 'Funciones y datos internos. No exponer en Supabase Data API.';
comment on schema reporting is 'Vistas internas de reportes. No exponer en Supabase Data API.';

revoke all on schema private from public, anon, authenticated;
revoke all on schema reporting from public, anon, authenticated;
grant usage on schema private to service_role;
grant usage on schema reporting to service_role;

-- Estados base requeridos por el modelo y por las migraciones siguientes.
create type public.order_status as enum (
  'pending_payment',
  'payment_confirmed',
  'preparing',
  'awaiting_substitution_approval',
  'ready_for_delivery',
  'out_for_delivery',
  'delivered',
  'cancelled'
);

create type public.payment_status as enum (
  'pending',
  'in_process',
  'approved',
  'rejected',
  'partially_refunded',
  'refunded',
  'cancelled'
);

create type public.tax_treatment as enum (
  'taxed',
  'zero_rated',
  'exempt'
);

-- El origen de auditoría diferencia acciones autenticadas y procesos del servidor.
create type public.actor_source as enum (
  'admin',
  'system',
  'webhook'
);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;

commit;
