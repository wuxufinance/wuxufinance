-- Use only after restoring the previous public site. Never roll back learner data.
-- Keep all audit records. Refuse if later stages have used any catalog product.
do $$ begin
 if exists(select 1 from public.zb_orders o join public.zb_products p on p.id=o.product_id where p.catalog_sku is not null)
 or exists(select 1 from public.zb_memberships m join public.zb_products p on p.id=m.product_id where p.catalog_sku is not null)
 then raise exception 'PRICING_ROLLBACK_REQUIRES_LATER_STAGE_REVIEW';end if;
end $$;
drop trigger zb_pricing_course_sync on public.zb_courses;
drop trigger zb_pricing_audit on public.zb_products;
drop trigger zb_pricing_guard on public.zb_products;
drop function public.zb_public_pricing_catalog();
drop function public.zb_pricing_course_sync();
drop function public.zb_sync_pricing_lessons(integer);
drop function public.zb_pricing_audit();
drop function public.zb_pricing_guard();
delete from public.zb_products where catalog_sku is not null;
delete from public.zb_settings where key='pricing_catalog_v1';
alter table public.zb_products drop constraint zb_products_catalog_boundary;
alter table public.zb_products drop constraint zb_products_amount_scale;
alter table public.zb_products drop constraint zb_products_currency_check;
alter table public.zb_products drop constraint zb_products_price_minor_check;
alter table public.zb_products drop column catalog_sku,drop column catalog_kind,
 drop column catalog_series_id,drop column catalog_course_id,drop column catalog_enabled,
 drop column amount_scale,drop column unit_price_minor,drop column membership_days;
alter table public.zb_products add constraint zb_products_currency_check check(currency in ('CNY','GBP','USD','EUR'));
alter table public.zb_products add constraint zb_products_price_minor_check check(price_minor between 1 and 100000000);
