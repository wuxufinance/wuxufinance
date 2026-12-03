-- Stage8 production capability, initially OFF. No price, order, user or entitlement changes.
begin;
insert into public.zb_release_snapshots(release_key,content) select 'before-live-payment8-20261203',jsonb_build_object('payments', (select value from public.zb_settings where key='payments_stage5'),'orders',(select value from public.zb_settings where key='orders_stage4'),'fulfillment',(select value from public.zb_settings where key='fulfillment_stage6')) on conflict do nothing;
insert into public.zb_release_snapshots(release_key,content) select 'before-live-payment8-functions-20261203',jsonb_object_agg(p.oid::regprocedure::text,pg_get_functiondef(p.oid)) from pg_proc p where p.pronamespace='public'::regnamespace and (p.proname like 'zb_payment5_%' or p.proname like 'zb_fulfill6_%' or p.proname in ('zb_order4_command','zb_public_pricing_catalog')) on conflict do nothing;
create function public.zb_payment8_environment() returns text language sql stable security invoker set search_path='' as $$ select case value->>'deployment_environment' when 'isolated_test' then 'isolated_test' else 'live' end from public.zb_settings where key='payments_stage5' $$;
create function public.zb_payment8_provider() returns text language sql stable security invoker set search_path='' as $$ select case public.zb_payment8_environment() when 'isolated_test' then 'isolated_mock' else 'nowpayments' end $$;
create function public.zb_payment8_scope() returns text language sql stable security invoker set search_path='' as $$ select case public.zb_payment8_environment() when 'isolated_test' then 'isolated-merchant' else 'nowpayments-api-key-scope' end $$;
create function public.zb_payment8_enabled() returns boolean language sql stable security invoker set search_path='' as $$ select coalesce((value->>'mode'='live' and value->>'live_authorized'='true' and value->>'merchant_verified'='true' and value->>'provider'='nowpayments'),false) from public.zb_settings where key='payments_stage5' $$;
create or replace function public.zb_payment5_require_test() returns jsonb language plpgsql security invoker set search_path='' as $$ declare cfg jsonb;begin
 select value into cfg from public.zb_settings where key='payments_stage5';
 if cfg->>'deployment_environment'='isolated_test' and cfg->>'mode'='isolated_test' and cfg->>'provider'='isolated_mock' then return cfg;end if;
 -- Preserve reconciliation after stopping new transactions, once production has been explicitly enabled.
 if cfg->>'deployment_environment'='production' and cfg->>'mode' in ('live','off') and cfg->>'provider'='nowpayments' and cfg->>'live_authorized'='true' and cfg->>'merchant_verified'='true' then return cfg;end if;
 raise exception 'PAYMENTS_CLOSED';end $$;
create or replace function public.zb_payment5_config_guard() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if old.key='usdt_finance' and tg_op='UPDATE' and (new.value->>'enabled'='true' or new.value->>'merchant_verified'='true') then raise exception 'LIVE_PAYMENTS_NOT_APPROVED';end if;
 if old.key='payments_stage5' then
  if tg_op='DELETE' or new.key<>old.key or new.value->>'deployment_environment' is distinct from old.value->>'deployment_environment' then raise exception 'PAYMENT_ENVIRONMENT_IMMUTABLE';end if;
  if new.value->>'mode' is null or new.value->>'mode' not in ('off','isolated_test','live') then raise exception 'INVALID_PAYMENT_MODE';end if;
  if old.value->>'deployment_environment'='production' and (new.value->>'mode'='isolated_test' or (new.value->>'mode'='live' and (new.value->>'provider' is distinct from 'nowpayments' or new.value->>'live_authorized' is distinct from 'true' or new.value->>'merchant_verified' is distinct from 'true'))) then raise exception 'LIVE_PAYMENTS_NOT_APPROVED';end if;
 end if;if tg_op='DELETE' then return old;end if;return new;end $$;
create or replace function public.zb_fulfill6_require_test() returns void language plpgsql security invoker set search_path='' as $$ begin
 perform public.zb_payment5_require_test();
 if not exists(select 1 from public.zb_settings where key='fulfillment_stage6' and ((value->>'deployment_environment'='isolated_test' and value->>'mode'='isolated_test' and public.zb_payment8_environment()='isolated_test') or (value->>'deployment_environment'='production' and value->>'mode'='live' and public.zb_payment8_environment()='live'))) then raise exception 'FULFILLMENT_CLOSED';end if;
end $$;
create or replace function public.zb_fulfill6_config_guard() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if old.key='fulfillment_stage6' then
  if tg_op='DELETE' or new.key<>old.key or new.value->>'deployment_environment' is distinct from old.value->>'deployment_environment' then raise exception 'FULFILLMENT_ENVIRONMENT_IMMUTABLE';end if;
  if new.value->>'mode' is null or new.value->>'mode' not in ('off','isolated_test','live') or (old.value->>'deployment_environment'='production' and new.value->>'mode'='isolated_test') then raise exception 'FULFILLMENT_CLOSED';end if;
 end if;if tg_op='DELETE' then return old;end if;return new;end $$;
-- Keep the existing locking, amount, token, event uniqueness, ACL, audit and fulfillment logic.
-- Only the explicit environment/provider literals are generalized in these named functions.
do $patch$ declare signature text;d text;begin
 foreach signature in array array['public.zb_payment5_guard()','public.zb_payment5_worker(text,jsonb)','public.zb_payment5_command(uuid,uuid,text,jsonb)','public.zb_fulfill6_process(uuid)','public.zb_fulfill6_notify(uuid)','public.zb_fulfill6_rights_event(uuid,text,text,bigint,text)','public.zb_fulfill6_command(uuid,uuid,text,jsonb)'] loop
  if to_regprocedure(signature) is null then continue;end if;
  d:=pg_get_functiondef(to_regprocedure(signature));
  if signature='public.zb_payment5_command(uuid,uuid,text,jsonb)' then
   d:=replace(d,'perform public.zb_payment5_require_test();','perform public.zb_payment5_require_test();if public.zb_payment8_environment()=''live'' and not public.zb_payment8_enabled() then raise exception ''PAYMENTS_CLOSED'';end if;');
   d:=replace(d,'''creation_enabled'',cfg->>''deployment_environment''=''isolated_test'' and cfg->>''mode''=''isolated_test''','''creation_enabled'',(cfg->>''deployment_environment''=''isolated_test'' and cfg->>''mode''=''isolated_test'') or public.zb_payment8_enabled()');
   d:=replace(d,'''live_payments'',false,''provider_configured'',false','''live_payments'',public.zb_payment8_enabled(),''provider_configured'',public.zb_payment8_enabled()');
  else d:=replace(d,'''isolated_test''','public.zb_payment8_environment()');end if;
  d:=replace(d,'''isolated_mock''','public.zb_payment8_provider()');
  d:=replace(d,'''isolated-merchant''','public.zb_payment8_scope()');
  if signature='public.zb_payment5_command(uuid,uuid,text,jsonb)' then
   d:=replace(d,'values(o.id,p_actor,k,''isolated_test'',public.zb_payment8_provider()','values(o.id,p_actor,k,public.zb_payment8_environment(),public.zb_payment8_provider()');
  end if;
  if signature='public.zb_payment5_worker(text,jsonb)' then
   d:=replace(d,'coalesce(p_data->>''address'','''') not like ''TEST_ONLY_%''','not (case public.zb_payment8_environment() when ''isolated_test'' then coalesce(p_data->>''address'','''') like ''TEST_ONLY_%'' else (coalesce(p_data->>''address'','''') ~ ''^(0x[0-9a-fA-F]{40}|T[1-9A-HJ-NP-Za-km-z]{33})$'' and exists(select 1 from public.zb_payment8_allocations a where a.request_id=p.id and a.provider_payment_id=p_data->>''provider_payment_id'' and a.amount_atomic=p.expected_atomic and a.recipient_address=p_data->>''address'')) end)');
   d:=replace(d,'coalesce(p_data->>''provider_payment_id'','''') !~ ''^sim-[0-9a-f-]{36}$''','not (case public.zb_payment8_environment() when ''isolated_test'' then coalesce(p_data->>''provider_payment_id'','''') ~ ''^sim-[0-9a-f-]{36}$'' else coalesce(p_data->>''provider_payment_id'','''') ~ ''^[0-9]{1,30}$'' end)');
  end if;
  execute d;
 end loop;
end $patch$;
create table public.zb_payment8_allocations(id uuid primary key default gen_random_uuid(),request_id uuid not null references public.zb_payment_requests(id),provider_payment_id text not null,amount_atomic numeric(30,0),recipient_address text,pay_currency text,provider_expires_at timestamptz,received_at timestamptz not null default clock_timestamp(),unique(provider_payment_id));
alter table public.zb_payment8_allocations enable row level security;
revoke all on public.zb_payment8_allocations from public,anon,authenticated,service_role;
grant select,insert on public.zb_payment8_allocations to service_role;
create function public.zb_payment8_allocate(p_id uuid,p_payment jsonb) returns void language plpgsql security invoker set search_path='' as $$ declare p public.zb_payment_requests; amount_n numeric;begin
 perform public.zb_payment5_require_test();select * into p from public.zb_payment_requests where id=p_id and environment='live' and provider='nowpayments';if not found then raise exception 'PAYMENT_NOT_FOUND';end if;
 if coalesce(p_payment->>'provider_payment_id','') !~ '^[0-9]{1,30}$' then raise exception 'INVALID_PROVIDER_RESPONSE';end if;
 amount_n:=case when p_payment->>'pay_amount' ~ '^[0-9]{1,24}(\.[0-9]{1,6})?$' then (p_payment->>'pay_amount')::numeric*1000000 else null end;
 insert into public.zb_payment8_allocations(request_id,provider_payment_id,amount_atomic,recipient_address,pay_currency,provider_expires_at) values(p.id,p_payment->>'provider_payment_id',amount_n,left(case when p_payment->>'pay_currency'='usdterc20' then lower(p_payment->>'pay_address') else p_payment->>'pay_address' end,100),left(p_payment->>'pay_currency',30),(p_payment->>'expiration_estimate_date')::timestamptz) on conflict do nothing;
end $$;

do $patch$ declare d text;begin
 d:=pg_get_functiondef('public.zb_order4_command(uuid,uuid,text,jsonb)'::regprocedure);d:=replace(d,'''payments_enabled'',false','''payments_enabled'',public.zb_payment8_enabled()');execute d;
 d:=pg_get_functiondef('public.zb_public_pricing_catalog()'::regprocedure);d:=replace(d,'''checkout_enabled'',false','''checkout_enabled'',public.zb_payment8_enabled()');execute d;
end $patch$;

-- Existing privacy roles never gain direct access to these helpers or mutation paths.
do $$ declare p record;begin for p in select oid::regprocedure signature from pg_proc where pronamespace='public'::regnamespace and proname like 'zb_payment8_%' loop execute format('revoke all on function %s from public,anon,authenticated',p.signature);execute format('grant execute on function %s to service_role',p.signature);end loop;end $$;
commit;
