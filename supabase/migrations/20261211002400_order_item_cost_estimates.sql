-- Costo de compra histórico por línea de pedido (referencia para reportes de
-- ganancia, que se desarrollarán después).
--
-- El precio de compra del producto ya existe: public.product_cost_estimates
-- (privada, costs.read / costs.write). Aquí solo se guarda, al crear cada NUEVA
-- línea de pedido (incluidas las de sustitución), el costo unitario vigente
-- en ese momento. Si después cambia el precio de compra, la línea conserva el
-- suyo. Las líneas anteriores no reciben costo (no se inventa ni se recalcula).
--
-- Sin cambios en tablas ni funciones existentes, importes, pedidos ni líneas.
-- Los costos reales pagados siguen en public.order_item_costs.
begin;

create table public.order_item_cost_estimates (
  order_item_id uuid primary key
    references public.order_items(id) on delete cascade,
  product_id uuid,
  -- null = el producto no tenía precio de compra capturado al crear la línea.
  estimated_unit_cost_cents bigint
    constraint order_item_cost_estimates_cost_ck
      check (estimated_unit_cost_cents is null or estimated_unit_cost_cents >= 0),
  recorded_at timestamptz not null default now()
);

comment on table public.order_item_cost_estimates is
  'Precio de compra (product_cost_estimates) vigente al crear cada línea de pedido. Privado: costs.read.';

alter table public.order_item_cost_estimates enable row level security;
revoke all on public.order_item_cost_estimates from public, anon, authenticated;
-- Solo lectura con costs.read; únicamente la función de abajo escribe.
grant select on public.order_item_cost_estimates to authenticated;

create policy order_item_cost_estimates_read
on public.order_item_cost_estimates
for select to authenticated
using ((select private.has_permission('costs.read')));

create or replace function private.record_order_item_cost_estimate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.product_id is not null then
    insert into public.order_item_cost_estimates (order_item_id, product_id, estimated_unit_cost_cents)
    values (
      new.id,
      new.product_id,
      (select c.estimated_cost_cents from public.product_cost_estimates c where c.product_id = new.product_id)
    )
    on conflict (order_item_id) do nothing;
  end if;
  return null;
end;
$$;

revoke all on function private.record_order_item_cost_estimate() from public, anon, authenticated;

create trigger order_items_record_cost_estimate
after insert on public.order_items
for each row execute function private.record_order_item_cost_estimate();

commit;
