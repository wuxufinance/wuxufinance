-- Non-destructive stage8 boundary: retire old wallet/USD/auto-debit paths.
-- Existing course access, USDT catalog, stage4 orders and stage5/6 histories are retained.
begin;
insert into public.zb_release_snapshots(release_key,content) values('before-stage8-legacy-retirement-20261203',jsonb_build_object('usdt_finance',(select value from public.zb_settings where key='usdt_finance'),'wallet_count',(select count(*) from public.zb_wallets),'wallet_total',(select coalesce(sum(balance_minor),0)::text from public.zb_wallets),'invoice_count',(select count(*) from public.zb_crypto_invoices),'settlement_count',(select count(*) from public.zb_chain_settlements),'products_hash',(select md5(coalesce(string_agg(to_jsonb(t)::text,'' order by id),'')) from public.zb_products t))) on conflict do nothing;
create function public.zb_stage8_legacy_settings_guard() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if old.key='usdt_finance' and (tg_op='DELETE' or new.key is distinct from old.key or new.value->>'enabled' is distinct from 'false' or new.value->>'merchant_verified' is distinct from 'false') then raise exception 'FEATURE_DISABLED: legacy payment system retired';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger zb_stage8_legacy_settings_guard before update or delete on public.zb_settings for each row execute function public.zb_stage8_legacy_settings_guard();
create function public.zb_stage8_retired_insert() returns trigger language plpgsql security invoker set search_path='' as $$ begin raise exception 'FEATURE_DISABLED: wallet and legacy invoice creation retired';end $$;
create trigger zb_stage8_no_new_wallet before insert on public.zb_wallets for each row execute function public.zb_stage8_retired_insert();
create trigger zb_stage8_no_wallet_credit before insert on public.zb_wallet_journals for each row execute function public.zb_stage8_retired_insert();
create trigger zb_stage8_no_legacy_invoice before insert on public.zb_crypto_invoices for each row execute function public.zb_stage8_retired_insert();
create trigger zb_stage8_no_legacy_address before insert on public.zb_crypto_addresses for each row execute function public.zb_stage8_retired_insert();
create function public.zb_stage8_catalog_boundary() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if (tg_op='INSERT' and new.catalog_sku is null) or (tg_op='UPDATE' and old.catalog_sku is null and (new.active or new.price_minor is distinct from old.price_minor or new.period_unit is distinct from old.period_unit or new.period_count is distinct from old.period_count)) then raise exception 'FEATURE_DISABLED: legacy non-USDT products retired';end if;return new;
end $$;
create trigger zb_stage8_catalog_boundary before insert or update on public.zb_products for each row execute function public.zb_stage8_catalog_boundary();
create function public.zb_stage8_no_auto_debit() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if new.auto_renew then raise exception 'FEATURE_DISABLED: automatic debit is not supported';end if;return new;
end $$;
create trigger zb_stage8_no_auto_debit before insert or update on public.zb_memberships for each row execute function public.zb_stage8_no_auto_debit();
-- This legacy job has no pending live transactions; retain its definition, deactivate only.
do $$ declare j record;begin
 if to_regclass('cron.job') is not null then
  for j in select jobid from cron.job where jobname='wuxu-usdt-maintenance' loop perform cron.alter_job(j.jobid,active:=false);end loop;
 end if;
end $$;
revoke all on function public.zb_stage8_legacy_settings_guard(),public.zb_stage8_retired_insert(),public.zb_stage8_catalog_boundary(),public.zb_stage8_no_auto_debit() from public,anon,authenticated;
grant execute on function public.zb_stage8_legacy_settings_guard(),public.zb_stage8_retired_insert(),public.zb_stage8_catalog_boundary(),public.zb_stage8_no_auto_debit() to service_role;
insert into public.zb_audit(actor,action,target,detail) values(null,'stage8_legacy_retired','legacy-commerce',jsonb_build_object('new_wallets',false,'legacy_topups',false,'auto_debit',false,'non_usdt_products',false,'historical_data_retained',true,'production_collection',false));
commit;
