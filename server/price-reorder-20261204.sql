-- Owner-approved current catalog repricing. No schema, order, payment or entitlement changes.
begin;
do $$
declare orders_before text; rights_before text; n int;
begin
 select md5(coalesce(string_agg(id::text||price_minor::text||coalesce(catalog_snapshot::text,''),'' order by id),'')) into orders_before from public.zb_orders;
 select md5(coalesce(string_agg(to_jsonb(e)::text,'' order by id),'')) into rights_before from public.zb_entitlements e;
 perform 1 from public.zb_products where catalog_sku in ('series:fund-management','series:valuation-modeling','series:personal-wealth','lesson:1002') order by id for update;
 if (select count(*) from public.zb_products where revision=1 and ((catalog_sku='series:fund-management' and price_minor=399000000 and unit_price_minor=19900000) or (catalog_sku='series:valuation-modeling' and price_minor=299000000 and unit_price_minor=14900000) or (catalog_sku='series:personal-wealth' and price_minor=199000000 and unit_price_minor=9900000) or (catalog_sku='lesson:1002' and price_minor=9900000)))<>4 then raise exception 'PRICE_REVISION_CONFLICT';end if;
 update public.zb_products set price_minor=case catalog_sku when 'series:fund-management' then 299000000 when 'series:valuation-modeling' then 199000000 when 'series:personal-wealth' then 399000000 when 'lesson:1002' then 19900000 end,unit_price_minor=case catalog_sku when 'series:fund-management' then 14900000 when 'series:valuation-modeling' then 9900000 when 'series:personal-wealth' then 19900000 else null end where catalog_sku in ('series:fund-management','series:valuation-modeling','series:personal-wealth','lesson:1002');
 get diagnostics n=row_count;if n<>4 then raise exception 'PRICE_UPDATE_COUNT';end if;
 update public.zb_settings set value=jsonb_set(jsonb_set(value,'{series}',(select jsonb_agg(s order by array_position(array['foundations','personal-wealth','fund-management','global-macro','valuation-modeling'],s->>'id')) from jsonb_array_elements(value->'series') s)),'{updated_at}',to_jsonb(clock_timestamp())) where key='pricing_catalog_v1';
 insert into public.zb_audit(actor,action,target,detail) values(null,'owner_approved_price_reorder','pricing_catalog_v1',jsonb_build_object('reason','Owner confirmed personal-wealth flagship highest; fund-management next, global-macro next, valuation-modeling last. Existing orders and entitlements preserved.','source','authorized maintenance via Supabase connector','changed_products',4,'currency','USDT','membership_unchanged',true));
 if orders_before is distinct from (select md5(coalesce(string_agg(id::text||price_minor::text||coalesce(catalog_snapshot::text,''),'' order by id),'')) from public.zb_orders) then raise exception 'ORDER_SNAPSHOT_CHANGED';end if;
 if rights_before is distinct from (select md5(coalesce(string_agg(to_jsonb(e)::text,'' order by id),'')) from public.zb_entitlements e) then raise exception 'ENTITLEMENTS_CHANGED';end if;
end $$;
commit;
