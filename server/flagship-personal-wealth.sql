-- Display metadata only: retain every product, price, course ID and entitlement.
do $$
declare before_cfg jsonb;after_cfg jsonb;
begin
 select value into before_cfg from public.zb_settings where key='pricing_catalog_v1' for update;
 if before_cfg is null or not exists(select 1 from jsonb_array_elements(before_cfg->'series') s where s->>'id'='personal-wealth') then raise exception 'CATALOG_NOT_READY';end if;
 after_cfg:=jsonb_set(before_cfg,'{series}',(select jsonb_agg(jsonb_set(s,'{flagship}',to_jsonb(s->>'id'='personal-wealth')) order by ord) from jsonb_array_elements(before_cfg->'series') with ordinality as x(s,ord)));
 if after_cfg=before_cfg then return;end if;
 if to_regclass('public.zb_release_snapshots') is not null then
  insert into public.zb_release_snapshots(release_key,content) values('before-flagship-personal-wealth-20261201',jsonb_build_object('pricing_catalog_v1',before_cfg)) on conflict do nothing;
 end if;
 update public.zb_settings set value=after_cfg where key='pricing_catalog_v1';
 insert into public.zb_audit(actor,action,target,detail) values(null,'catalog_flagship_changed','personal-wealth',jsonb_build_object('previous_flags',(select jsonb_agg(jsonb_build_object('id',s->>'id','flagship',s->'flagship')) from jsonb_array_elements(before_cfg->'series') s),'flagship','personal-wealth','reason','Owner correction: personal investor and long-term wealth management is the core course; retain separate fund-management course and all prices.'));
end $$;
