-- Run only after deploying the matching payment8 services and frontend.
-- Owner explicitly requested activation and declined real transfer testing.
begin;
do $$ begin
 if position('extensions.http(' in pg_get_functiondef('public.zb_payment8_enqueue_worker()'::regprocedure))=0 then raise exception 'PRIVATE_SIGNED_WORKER_REQUIRED';end if;
 if not exists(select 1 from vault.decrypted_secrets where name='wuxu_payment8_worker') then raise exception 'WORKER_SECRET_REQUIRED';end if;
 if exists(select 1 from public.zb_settings where key in ('payments_stage5','fulfillment_stage6') and value->>'deployment_environment'<>'production') then raise exception 'WRONG_DEPLOYMENT_ENVIRONMENT';end if;
 if (select count(*) from public.zb_products where (catalog_sku,price_minor,unit_price_minor) in (('series:fund-management',399000000,19900000),('series:valuation-modeling',299000000,14900000),('series:global-macro',259000000,12900000),('series:personal-wealth',199000000,9900000)))<>4 or not exists(select 1 from public.zb_products where catalog_sku='membership:site-monthly' and price_minor=79900000 and membership_days=30 and currency='USDT') then raise exception 'FORMAL_PRICES_MISMATCH';end if;
end $$;
update public.zb_settings set value=value||jsonb_build_object('mode','live','provider','nowpayments','merchant_verified',true,'live_authorized',true,'authorization_source','explicit_owner_confirmation','mainnet_transfer_test','waived_by_owner','activated_at',clock_timestamp()) where key='payments_stage5';
update public.zb_settings set value=value||'{"mode":"live"}'::jsonb where key='fulfillment_stage6';
update public.zb_settings set value=value||'{"enabled":true,"payments_enabled":true,"terms_version":"2026-12-03-purchase-v2"}'::jsonb where key='orders_stage4';
do $$ declare j record;begin for j in select jobid from cron.job where jobname='wuxu-payment8-reconciliation' loop perform cron.alter_job(j.jobid,active:=true);end loop;end $$;
insert into public.zb_audit(action,target,detail) values('payments8_owner_activation','production',jsonb_build_object('provider','nowpayments','networks',jsonb_build_array('TRC20','ERC20'),'owner_confirmed_wallet_and_merchant',true,'independent_merchant_compliance_verified',false,'real_transfer_test_performed',false,'new_mfa_required',false));
commit;
