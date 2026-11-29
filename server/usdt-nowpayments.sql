-- Signed provider events are durably queued; only a re-query plus chain proof can settle.
alter table public.zb_crypto_invoices add column provider_payment_id text unique;
alter table public.zb_crypto_invoices add column provider_currency text check(provider_currency in ('usdttrc20','usdterc20'));
alter table public.zb_crypto_invoices add column provider_environment text not null default 'live' check(provider_environment in ('live','sandbox'));
create table public.zb_payment_ipn_queue(id uuid primary key default gen_random_uuid(),event_hash text not null unique check(event_hash~'^[a-f0-9]{64}$'),payment_id text not null,merchant_order_id uuid not null,network text not null check(network in ('TRC20','ERC20')),currency text not null check(currency in ('usdttrc20','usdterc20')),provider_status text not null,payload jsonb not null,state text not null default 'held' check(state in ('queued','processing','held','done','ignored')),attempts integer not null default 0,delivery_count integer not null default 1,lock_token uuid,locked_at timestamptz,next_attempt_at timestamptz not null default now(),last_error text,created_at timestamptz not null default now(),last_seen_at timestamptz not null default now());
create index zb_payment_ipn_due on public.zb_payment_ipn_queue(state,next_attempt_at);
create index zb_payment_ipn_payment on public.zb_payment_ipn_queue(payment_id,created_at desc);
alter table public.zb_payment_ipn_queue enable row level security;
revoke all on public.zb_payment_ipn_queue from public,anon,authenticated;
grant all on public.zb_payment_ipn_queue to service_role;
create function public.zb_nowpayments_enqueue(p_event jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare cfg jsonb;live_n boolean;id_n uuid;fresh boolean;
begin
 select value into cfg from public.zb_settings where key='usdt_finance';
 live_n:=coalesce(p_event->>'live'='true',false) and coalesce(cfg->>'enabled'='true',false) and coalesce(cfg->>'merchant_verified'='true',false);
 if p_event->>'currency' not in ('usdttrc20','usdterc20') or p_event->>'network' not in ('TRC20','ERC20') or p_event->>'status' not in ('waiting','confirming','confirmed','sending','partially_paid','finished','failed','refunded','expired','spending') then raise exception 'INVALID_IPN';end if;
 insert into public.zb_payment_ipn_queue(event_hash,payment_id,merchant_order_id,network,currency,provider_status,payload,state,last_error)
 values(p_event->>'event_hash',p_event->>'payment_id',(p_event->>'merchant_order_id')::uuid,p_event->>'network',p_event->>'currency',p_event->>'status',p_event->'payload',case when live_n then 'queued' else 'held' end,case when live_n then null else 'PAYMENTS_NOT_CONFIGURED' end)
 on conflict(event_hash) do nothing returning id into id_n;fresh:=found;
 if not fresh then update public.zb_payment_ipn_queue set delivery_count=delivery_count+1,last_seen_at=now() where event_hash=p_event->>'event_hash';end if;
 return jsonb_build_object('received',true,'reused',not fresh,'live_enabled',live_n);
end $$;
create function public.zb_nowpayments_jobs(p_action text,p_data jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$
declare cfg jsonb;
begin
 select value into cfg from public.zb_settings where key='usdt_finance';
 if p_action='health' then return jsonb_build_object('enabled',coalesce(cfg->>'enabled'='true',false) and coalesce(cfg->>'merchant_verified'='true',false));end if;
 if p_action='claim' then
  if cfg->>'enabled' is distinct from 'true' or cfg->>'merchant_verified' is distinct from 'true' then return '[]'::jsonb;end if;
  return (with candidates as (select id from public.zb_payment_ipn_queue where (state='queued' and next_attempt_at<=now()) or (state='processing' and locked_at<now()-interval '2 minutes') order by created_at for update skip locked limit 10),claimed as(update public.zb_payment_ipn_queue q set state='processing',lock_token=gen_random_uuid(),locked_at=now() from candidates c where q.id=c.id returning q.*) select coalesce(jsonb_agg(jsonb_build_object('id',id,'lock_token',lock_token,'payment_id',payment_id,'merchant_order_id',merchant_order_id,'network',network)),'[]') from claimed);
 end if;
 if p_action='complete' then
  if p_data->>'state' not in ('queued','held','done','ignored') then raise exception 'INVALID_IPN_STATE';end if;
  update public.zb_payment_ipn_queue set state=case when attempts>=19 and p_data->>'state'='queued' then 'held' else p_data->>'state' end,attempts=attempts+1,next_attempt_at=now()+least(3600,15*power(2,least(attempts,8)))::integer*interval '1 second',last_error=left(p_data->>'reason',100),lock_token=null,locked_at=null where id=(p_data->>'id')::uuid and lock_token=(p_data->>'lock_token')::uuid and state='processing';
  return jsonb_build_object('ok',found);
 end if;
 raise exception 'UNKNOWN_ACTION';
end $$;
create function public.zb_nowpayments_reserve(p_actor uuid,p_session uuid,p_data jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare cfg jsonb;p public.zb_products;i public.zb_crypto_invoices;amount_n bigint;id_n uuid;c_id uuid;o_id uuid;fingerprint_n jsonb;
begin
 perform public.zb_auth_session(p_actor,p_session,'check',false);select value into cfg from public.zb_settings where key='usdt_finance';
 if cfg->>'enabled' is distinct from 'true' or cfg->>'merchant_verified' is distinct from 'true' then raise exception 'PAYMENTS_NOT_CONFIGURED';end if;
 if p_data->>'agreement' is distinct from 'true' or p_data->>'policy_version' is distinct from '2026-11-29-crypto-v1' then raise exception 'CONSENT_REQUIRED';end if;
 if p_data->>'network' not in ('TRC20','ERC20') or p_data->>'kind' not in ('topup','course','membership') or p_data->>'chain_checked' is distinct from 'true' then raise exception 'INVALID_FINANCE_REQUEST';end if;
 perform pg_advisory_xact_lock(hashtextextended('finance:'||p_actor,0));
 if p_data->>'kind'='topup' then amount_n:=(p_data->>'usd_minor')::bigint;if amount_n is null or cfg->>'topup_min_minor' is null or cfg->>'topup_max_minor' is null or amount_n<(cfg->>'topup_min_minor')::bigint or amount_n>(cfg->>'topup_max_minor')::bigint then raise exception 'INVALID_TOPUP_AMOUNT';end if;
 else select * into p from public.zb_products where id=(p_data->>'product_id')::uuid and active and currency='USD' for share;if not found or p.price_minor is null then raise exception 'PRODUCT_NOT_AVAILABLE';end if;if p.revision is distinct from (p_data->>'product_revision')::integer then raise exception 'PRODUCT_UPDATED';end if;if p.product_kind is distinct from p_data->>'kind' then raise exception 'INVALID_PRODUCT_KIND';end if;amount_n:=p.price_minor;end if;
 fingerprint_n:=jsonb_build_object('kind',p_data->>'kind','network',p_data->>'network','product_id',p.id,'usd_minor',amount_n,'product_revision',p.revision);
 select * into i from public.zb_crypto_invoices where user_id=p_actor and request_key=(p_data->>'request_key')::uuid;
 if found then if i.request_fingerprint<>fingerprint_n then raise exception 'IDEMPOTENCY_CONFLICT';end if;return to_jsonb(i)||jsonb_build_object('provider_create_claim',false,'usdt_atomic',i.usdt_atomic::text,'rate_microusd',i.rate_microusd::text);end if;
 if (select count(*) from public.zb_crypto_invoices where user_id=p_actor and created_at>now()-interval '1 hour')>=10 or (select count(*) from public.zb_crypto_invoices where user_id=p_actor and state in ('creating','pending','confirming'))>=5 then raise exception 'ORDER_RATE_LIMIT';end if;
 id_n:=gen_random_uuid();insert into public.zb_payment_consents(user_id,policy_version,context,snapshot) values(p_actor,'2026-11-29-crypto-v1','invoice',fingerprint_n) returning id into c_id;
 if p.id is not null then o_id:=public.zb_finance_order(p_actor,p.id,(p_data->>'request_key')::uuid);end if;
 insert into public.zb_crypto_invoices(id,invoice_no,user_id,kind,product_id,order_id,request_key,request_fingerprint,network,usd_minor,token_contract,start_block,consent_id,state,expires_at)
 values(id_n,'WX-'||replace(id_n::text,'-',''),p_actor,p_data->>'kind',p.id,o_id,(p_data->>'request_key')::uuid,fingerprint_n,p_data->>'network',amount_n,case p_data->>'network' when 'TRC20' then 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' else '0xdac17f958d2ee523a2206206994597c13d831ec7' end,(p_data->>'start_block')::bigint,c_id,'creating',now()+least(60,greatest(5,(cfg->>'invoice_minutes')::integer))*interval '1 minute') returning * into i;
 insert into public.zb_audit(actor,action,target,detail) values(p_actor,'nowpayments_invoice_reserved',id_n::text,jsonb_build_object('network',i.network,'kind',i.kind,'usd_minor',i.usd_minor,'consent_id',c_id));
 return to_jsonb(i)||jsonb_build_object('provider_create_claim',true);
end $$;
create function public.zb_nowpayments_bind(p_invoice uuid,p_payment jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare i public.zb_crypto_invoices;a public.zb_crypto_addresses;
begin
 select * into i from public.zb_crypto_invoices where id=p_invoice for update;if not found then raise exception 'INVOICE_NOT_FOUND';end if;
 if i.provider_payment_id is not null then if i.provider_payment_id is distinct from p_payment->>'payment_id' then raise exception 'PROVIDER_ORDER_MISMATCH';end if;return to_jsonb(i)||jsonb_build_object('usdt_atomic',i.usdt_atomic::text,'rate_microusd',i.rate_microusd::text);end if;
 if i.state<>'creating' or p_payment->>'merchant_order_id' is distinct from i.id::text or p_payment->>'network' is distinct from i.network or (p_payment->>'usd_minor')::bigint is distinct from i.usd_minor
 or p_payment->>'currency' is distinct from (case i.network when 'TRC20' then 'usdttrc20' else 'usdterc20' end) or (p_payment->>'usdt_atomic')::numeric<=0 or p_payment->>'environment' not in ('live','sandbox') then raise exception 'PROVIDER_ORDER_MISMATCH';end if;
 insert into public.zb_crypto_addresses(network,address,address_hex,merchant_reference) values(i.network,p_payment->>'recipient_address',p_payment->>'recipient_hex','NOWPayments:'||(p_payment->>'payment_id')) on conflict(network,address) do nothing;
 select * into a from public.zb_crypto_addresses where network=i.network and address=p_payment->>'recipient_address' for update;
 if not found or a.allocated_at is not null then raise exception 'UNSAFE_REUSED_ADDRESS';end if;
 update public.zb_crypto_addresses set allocated_at=now() where id=a.id;
 update public.zb_crypto_invoices set provider_payment_id=p_payment->>'payment_id',provider_currency=p_payment->>'currency',provider_environment=p_payment->>'environment',address_id=a.id,recipient_address=a.address,recipient_hex=a.address_hex,usdt_atomic=(p_payment->>'usdt_atomic')::numeric,rate_microusd=ceil(i.usd_minor::numeric*10000000000/(p_payment->>'usdt_atomic')::numeric),state='pending' where id=i.id returning * into i;
 return to_jsonb(i)||jsonb_build_object('usdt_atomic',i.usdt_atomic::text,'rate_microusd',i.rate_microusd::text);
end $$;
create function public.zb_nowpayments_lookup(p_payment text,p_invoice text) returns jsonb language sql stable security invoker set search_path='' as $$
 select to_jsonb(i)||jsonb_build_object('usdt_atomic',i.usdt_atomic::text,'rate_microusd',i.rate_microusd::text) from public.zb_crypto_invoices i where i.id=p_invoice::uuid and (i.provider_payment_id=p_payment or (i.provider_payment_id is null and i.state='creating'))
$$;
revoke all on function public.zb_nowpayments_enqueue(jsonb),public.zb_nowpayments_jobs(text,jsonb),public.zb_nowpayments_reserve(uuid,uuid,jsonb),public.zb_nowpayments_bind(uuid,jsonb),public.zb_nowpayments_lookup(text,text) from public,anon,authenticated;
grant execute on function public.zb_nowpayments_enqueue(jsonb),public.zb_nowpayments_jobs(text,jsonb),public.zb_nowpayments_reserve(uuid,uuid,jsonb),public.zb_nowpayments_bind(uuid,jsonb),public.zb_nowpayments_lookup(text,text) to service_role;
