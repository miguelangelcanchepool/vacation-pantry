-- Reversa de 20261211002400_order_item_cost_estimates (transaccional).
-- Borra solo el costo histórico guardado por línea desde la migración. Precios
-- de compra (product_cost_estimates), pedidos, líneas e importes no se tocan.
begin;

drop trigger if exists order_items_record_cost_estimate on public.order_items;
drop function if exists private.record_order_item_cost_estimate();
drop table if exists public.order_item_cost_estimates;

delete from supabase_migrations.schema_migrations where version = '20261211002400';

commit;
