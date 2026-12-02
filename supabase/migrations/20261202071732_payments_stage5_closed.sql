-- Stage 5: isolated USDT payments only, no funds or course authorization.
begin;
insert into public.zb_release_snapshots(release_key,content) select 'before-payments-stage5-20261202',jsonb_build_object('orders',(select count(*) from public.zb_orders),'orders_stage4',(select value from public.zb_settings where key='orders_stage4'),'usdt_finance',(select value from public.zb_settings where key='usdt_finance'),'order4_command_definition',pg_get_functiondef('public.zb_order4_command(uuid,uuid,text,jsonb)'::regprocedure),'order4_view_definition',pg_get_functiondef('public.zb_order4_view(public.zb_orders)'::regprocedure),'order4_expire_definition',pg_get_functiondef('public.zb_order4_expire(uuid)'::regprocedure)) on conflict do nothing;
insert into public.zb_settings(key,value) values('payments_stage5','{"version":5,"deployment_environment":"production","mode":"off","provider":null,"preferred_provider":"nowpayments","merchant_verified":false,"live_authorized":false,"finality":{"TRC20":"tron_solidified","ERC20":"ethereum_finalized"},"allow_partial_aggregation":false}') on conflict do nothing;
create function public.zb_payment5_config_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='UPDATE' and old.key in ('usdt_finance','orders_stage4') and exists(select 1 from public.zb_settings where key='payments_stage5' and value->>'deployment_environment'='production') and (new.value->>'enabled'='true' or new.value->>'merchant_verified'='true' or new.value->>'payments_enabled'='true') then raise exception 'LIVE_PAYMENTS_NOT_APPROVED';end if;
 if old.key='payments_stage5' then
  if tg_op='DELETE' then raise exception 'PAYMENT_CONFIG_IMMUTABLE';end if;
  if new.key<>old.key or new.value->>'deployment_environment' is distinct from old.value->>'deployment_environment' then raise exception 'PAYMENT_ENVIRONMENT_IMMUTABLE';end if;
  if new.value->>'mode' not in ('off','isolated_test','live') or (old.value->>'deployment_environment'='production' and new.value->>'mode'<>'off') then raise exception 'LIVE_PAYMENTS_NOT_APPROVED';end if;
 end if;if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger zb_payment5_config_guard before update or delete on public.zb_settings for each row execute function public.zb_payment5_config_guard();
create table public.zb_payment_requests(
 id uuid primary key default gen_random_uuid(),order_id uuid not null references public.zb_orders(id),user_id uuid not null references public.zb_profiles(id),request_key uuid not null,
 environment text not null check(environment in ('isolated_test','live')),provider text not null,provider_payment_id text,
 network text not null check(network in ('TRC20','ERC20')),currency text not null default 'USDT' check(currency='USDT'),decimals int not null default 6 check(decimals=6),token_contract text not null,
 expected_atomic bigint not null check(expected_atomic>0),confirmed_atomic numeric(30,0) not null default 0 check(confirmed_atomic>=0),
 recipient_address text,created_at timestamptz not null,expires_at timestamptz not null,provider_expires_at timestamptz,
 state text not null default 'creating' check(state in ('creating','pending','confirming','confirmed','insufficient','overpaid','exception','expired','cancelled','superseded')),
 provider_gross_atomic numeric(30,0) check(provider_gross_atomic>=0),merchant_fee_atomic numeric(30,0) check(merchant_fee_atomic>=0),settlement_net_atomic numeric(30,0) check(settlement_net_atomic>=0),
 state_reason text not null default 'reserved',updated_at timestamptz not null,last_checked_at timestamptz,verified_at timestamptz,
 unique(user_id,request_key),unique(environment,provider,provider_payment_id),unique(environment,network,recipient_address),check(expires_at>created_at),
 check((network='TRC20' and token_contract='TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t') or (network='ERC20' and token_contract='0xdac17f958d2ee523a2206206994597c13d831ec7')),
 check(environment<>'isolated_test' or (provider='isolated_mock' and (recipient_address is null or recipient_address like 'TEST_ONLY_%')))
);
create unique index zb_payment_requests_active on public.zb_payment_requests(order_id) where state in ('creating','pending','confirming','insufficient');
create index zb_payment_requests_user on public.zb_payment_requests(user_id,created_at desc);
create table public.zb_payment_request_keys(user_id uuid not null references public.zb_profiles(id),request_key uuid not null,request_id uuid not null references public.zb_payment_requests(id),order_id uuid not null references public.zb_orders(id),network text not null check(network in ('TRC20','ERC20')),primary key(user_id,request_key));
create table public.zb_token_transfers(
 id uuid primary key default gen_random_uuid(),request_id uuid not null references public.zb_payment_requests(id),environment text not null check(environment in ('isolated_test','live')),
 network text not null check(network in ('TRC20','ERC20')),tx_hash text not null check(tx_hash ~ '^(0x)?[0-9a-f]{64}$'),event_index integer not null check(event_index>=0),token_contract text not null,recipient_address text not null,
 amount_atomic numeric(30,0) not null check(amount_atomic>0),block_number bigint not null check(block_number>=0),block_hash text not null,block_time timestamptz not null,
 finalized boolean not null,canonical boolean not null,finality text not null,first_seen_at timestamptz not null default clock_timestamp(),checked_at timestamptz not null default clock_timestamp(),
 unique(environment,network,tx_hash,event_index),check((network='ERC20' and tx_hash ~ '^0x[a-f0-9]{64}$') or (network='TRC20' and tx_hash ~ '^[a-f0-9]{64}$'))
);
create table public.zb_payment_callbacks(
 id uuid primary key default gen_random_uuid(),environment text not null,provider text not null,event_key text not null,provider_payment_id text not null,request_id uuid not null references public.zb_payment_requests(id),
 payload_hash text not null check(payload_hash ~ '^[a-f0-9]{64}$'),signature_valid boolean not null check(signature_valid),received_at timestamptz not null default clock_timestamp(),
 state text not null default 'queued' check(state in ('queued','processing','done','held')),attempts int not null default 0,next_attempt_at timestamptz not null default clock_timestamp(),locked_at timestamptz,lock_token uuid,error_code text,
 unique(environment,provider,event_key)
);
create table public.zb_payment_exceptions(
 id uuid primary key default gen_random_uuid(),environment text not null default 'isolated_test' check(environment in ('isolated_test','live')),request_id uuid references public.zb_payment_requests(id),order_id uuid references public.zb_orders(id),exception_key text not null unique,kind text not null,
 expected_atomic bigint,actual_atomic numeric(30,0),difference_atomic numeric(30,0),created_at timestamptz not null default clock_timestamp(),state text not null default 'open' check(state in ('open','reviewed')),note text,reviewed_by uuid references public.zb_profiles(id),reviewed_at timestamptz
);
create table public.zb_payment5_events(id uuid primary key default gen_random_uuid(),request_id uuid not null references public.zb_payment_requests(id),old_state text,new_state text not null,source text not null,reason text not null,created_at timestamptz not null default clock_timestamp());
create table public.zb_payment_verified_events(id uuid primary key default gen_random_uuid(),order_id uuid not null unique references public.zb_orders(id),request_id uuid not null unique references public.zb_payment_requests(id),environment text not null,amount_atomic bigint not null,evidence_transfer_id uuid not null references public.zb_token_transfers(id),event_type text not null default 'payment_verified' check(event_type='payment_verified'),created_at timestamptz not null default clock_timestamp());
create function public.zb_payment5_require_test() returns jsonb language plpgsql security invoker set search_path='' as $$
declare cfg jsonb;begin
 select value into cfg from public.zb_settings where key='payments_stage5';
 if cfg->>'deployment_environment' is distinct from 'isolated_test' or cfg->>'mode' is distinct from 'isolated_test' or cfg->>'provider' is distinct from 'isolated_mock' then raise exception 'PAYMENTS_CLOSED';end if;
 return cfg;
end $$;
create function public.zb_payment5_guard() returns trigger language plpgsql security invoker set search_path='' as $$
declare o public.zb_orders;
begin
 if tg_op='DELETE' then raise exception 'PAYMENT_HISTORY_IMMUTABLE';end if;
 if tg_table_name in ('zb_payment5_events','zb_payment_verified_events','zb_payment_request_keys') and tg_op='UPDATE' then raise exception 'PAYMENT_HISTORY_IMMUTABLE';end if;
 if current_setting('wuxu.payment5_write',true) is distinct from 'on' then raise exception 'PAYMENT_CONTROLLED_WRITE_REQUIRED';end if;
 perform public.zb_payment5_require_test();
 if tg_table_name='zb_payment_requests' then
  if tg_op='INSERT' then
   select * into o from public.zb_orders where id=new.order_id;
   if new.environment<>'isolated_test' or new.provider<>'isolated_mock' or o.order_system_version<>4 or o.user_id<>new.user_id or o.currency<>'USDT' or o.price_minor<>new.expected_atomic or new.expires_at>o.expires_at or o.status<>'pending' or o.expires_at<=clock_timestamp() then raise exception 'PAYMENT_ORDER_MISMATCH';end if;
  elsif (to_jsonb(new)-array['provider_payment_id','recipient_address','provider_expires_at','confirmed_atomic','state','state_reason','updated_at','last_checked_at','verified_at','provider_gross_atomic','merchant_fee_atomic','settlement_net_atomic']) is distinct from (to_jsonb(old)-array['provider_payment_id','recipient_address','provider_expires_at','confirmed_atomic','state','state_reason','updated_at','last_checked_at','verified_at','provider_gross_atomic','merchant_fee_atomic','settlement_net_atomic']) then raise exception 'PAYMENT_SNAPSHOT_IMMUTABLE';
  elsif old.recipient_address is not null and (new.recipient_address is distinct from old.recipient_address or new.provider_payment_id is distinct from old.provider_payment_id or new.provider_expires_at is distinct from old.provider_expires_at) then raise exception 'PAYMENT_ADDRESS_IMMUTABLE';end if;
 elsif tg_table_name='zb_payment_verified_events' and tg_op='INSERT' then
  if not exists(select 1 from public.zb_payment_requests p join public.zb_token_transfers t on t.id=new.evidence_transfer_id and t.request_id=p.id where p.id=new.request_id and p.order_id=new.order_id and p.environment=new.environment and p.state='confirmed' and p.expected_atomic=new.amount_atomic and t.canonical and t.finalized and t.amount_atomic=p.expected_atomic) then raise exception 'CONFIRMATION_EVIDENCE_REQUIRED';end if;
 elsif tg_table_name='zb_token_transfers' and tg_op='UPDATE' then
  if (to_jsonb(new)-array['finalized','canonical','checked_at']) is distinct from (to_jsonb(old)-array['finalized','canonical','checked_at']) then raise exception 'TRANSFER_IDENTITY_IMMUTABLE';end if;
 elsif tg_table_name='zb_payment_callbacks' and tg_op='UPDATE' then
  if (to_jsonb(new)-array['state','attempts','next_attempt_at','locked_at','lock_token','error_code']) is distinct from (to_jsonb(old)-array['state','attempts','next_attempt_at','locked_at','lock_token','error_code']) then raise exception 'CALLBACK_IDENTITY_IMMUTABLE';end if;
 elsif tg_table_name='zb_payment_exceptions' and tg_op='UPDATE' then
  if (to_jsonb(new)-array['state','note','reviewed_by','reviewed_at']) is distinct from (to_jsonb(old)-array['state','note','reviewed_by','reviewed_at']) then raise exception 'EXCEPTION_EVIDENCE_IMMUTABLE';end if;
 end if;return new;
end $$;
create function public.zb_payment5_state_event() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' or old.state is distinct from new.state then insert into public.zb_payment5_events(request_id,old_state,new_state,source,reason) values(new.id,case when tg_op='UPDATE' then old.state end,new.state,'trusted_backend',new.state_reason);end if;return new;
end $$;
create trigger zb_payment5_state_event after insert or update on public.zb_payment_requests for each row execute function public.zb_payment5_state_event();
create function public.zb_payment5_view(p public.zb_payment_requests) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',p.id,'order_number',(select order_number from public.zb_orders where id=p.order_id),'product_name',(select product_name from public.zb_orders where id=p.order_id),'product_kind',(select catalog_snapshot->>'kind' from public.zb_orders where id=p.order_id),'network',p.network,'currency','USDT','amount_atomic',p.expected_atomic::text,'confirmed_atomic',p.confirmed_atomic::text,'environment',p.environment,'provider',p.provider,'address',p.recipient_address,'created_at',p.created_at,'expires_at',p.expires_at,'remaining_seconds',greatest(0,extract(epoch from p.expires_at-clock_timestamp())),'state',case when p.state in ('pending','creating','confirming','insufficient') and p.expires_at<=clock_timestamp() then 'expired' else p.state end,'reason',p.state_reason,'server_time',clock_timestamp(),'authorization_started',false);
$$;
create function public.zb_payment5_exception(p_id uuid,p_kind text,p_actual numeric default null,p_key text default null) returns void language plpgsql security invoker set search_path='' as $$
declare p public.zb_payment_requests;
begin select * into p from public.zb_payment_requests where id=p_id;
 insert into public.zb_payment_exceptions(request_id,order_id,exception_key,kind,expected_atomic,actual_atomic,difference_atomic) values(p.id,p.order_id,p.id::text||':'||p_kind||':'||coalesce(p_key,''),p_kind,p.expected_atomic,p_actual,case when p_actual is not null then p_actual-p.expected_atomic end) on conflict do nothing;
end $$;
create function public.zb_payment5_command(p_actor uuid,p_session uuid,p_action text,p_data jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$
declare cfg jsonb;p public.zb_payment_requests;o public.zb_orders;k uuid;admin_n boolean;keys_n text[];result jsonb;reason_n text;
begin
 perform public.zb_auth_session(p_actor,p_session,'check',false);
 select role='admin' into admin_n from public.zb_profiles where id=p_actor and status='active';
 select value into cfg from public.zb_settings where key='payments_stage5';
 keys_n:=case p_action when 'config' then array[]::text[] when 'create' then array['number','network','request_key'] when 'get' then array['id'] when 'list' then array['number','offset'] when 'check' then array['id'] when 'admin_list' then array['number','tx_hash','offset'] when 'admin_exceptions' then array['offset'] when 'admin_get' then array['id'] when 'admin_note' then array['exception_id','note'] when 'admin_revalidate' then array['id'] else null end;
 if keys_n is null or p_data is null or jsonb_typeof(p_data)<>'object' or exists(select 1 from jsonb_object_keys(p_data) x where not x=any(keys_n)) then raise exception 'INVALID_PAYMENT_REQUEST';end if;
 if p_action like 'admin_%' and not coalesce(admin_n,false) then raise exception 'ADMIN_REQUIRED';end if;
 if p_action='config' then return jsonb_build_object('mode',cfg->>'mode','deployment_environment',cfg->>'deployment_environment','creation_enabled',cfg->>'deployment_environment'='isolated_test' and cfg->>'mode'='isolated_test','live_payments',false,'provider_configured',false,'networks',jsonb_build_array('TRC20','ERC20'),'default_network','TRC20');end if;
 if p_action='create' then
  perform public.zb_payment5_require_test();
  if coalesce(p_data->>'network','') not in ('TRC20','ERC20') or coalesce(p_data->>'request_key','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'INVALID_PAYMENT_REQUEST';end if;
  k:=(p_data->>'request_key')::uuid;perform pg_advisory_xact_lock(hashtextextended('payment5:'||p_actor::text,0));
  select * into o from public.zb_orders where order_system_version=4 and order_number=p_data->>'number' and user_id=p_actor for update;
  if not found then raise exception 'ORDER_NOT_FOUND';end if;
  if o.status<>'pending' or o.expires_at<=clock_timestamp() or o.price_minor<=0 or o.catalog_snapshot->>'amount_atomic'<>o.price_minor::text then raise exception 'ORDER_NOT_PAYABLE';end if;
  if exists(select 1 from public.zb_payment_verified_events where order_id=o.id) then raise exception 'PAYMENT_ALREADY_VERIFIED';end if;
  select x.* into p from public.zb_payment_requests x join public.zb_payment_request_keys key_map on key_map.request_id=x.id where key_map.user_id=p_actor and key_map.request_key=k;
  if found then if p.order_id<>o.id or p.network<>p_data->>'network' then raise exception 'IDEMPOTENCY_CONFLICT';end if;return jsonb_build_object('payment',public.zb_payment5_view(p),'create_claim',false);end if;
  perform set_config('wuxu.payment5_write','on',true);
  select * into p from public.zb_payment_requests where order_id=o.id and state in ('creating','pending','confirming','insufficient') for update;
  if found and p.network=p_data->>'network' then
   insert into public.zb_payment_request_keys(user_id,request_key,request_id,order_id,network) values(p_actor,k,p.id,o.id,p.network);
   return jsonb_build_object('payment',public.zb_payment5_view(p),'create_claim',false);
  elsif found then update public.zb_payment_requests set state='superseded',state_reason='network_switched',updated_at=clock_timestamp() where id=p.id;end if;
  if (select count(*) from public.zb_payment_requests where user_id=p_actor and created_at>clock_timestamp()-interval '1 hour')>=20 then raise exception 'PAYMENT_RATE_LIMIT';end if;
  insert into public.zb_payment_requests(order_id,user_id,request_key,environment,provider,network,token_contract,expected_atomic,created_at,expires_at,updated_at) values(o.id,p_actor,k,'isolated_test','isolated_mock',p_data->>'network',case p_data->>'network' when 'TRC20' then 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' else '0xdac17f958d2ee523a2206206994597c13d831ec7' end,o.price_minor,clock_timestamp(),o.expires_at,clock_timestamp()) returning * into p;
  insert into public.zb_payment_request_keys(user_id,request_key,request_id,order_id,network) values(p_actor,k,p.id,o.id,p.network);
  return jsonb_build_object('payment',public.zb_payment5_view(p),'create_claim',true);
 end if;
 if p_action='admin_exceptions' then
  if coalesce(p_data->>'offset','0') !~ '^\d{1,6}$' then raise exception 'INVALID_PAYMENT_REQUEST';end if;
  select coalesce(jsonb_agg(v),'[]') into result from (select jsonb_build_object('id',id,'request_id',request_id,'kind',kind,'state',state,'created_at',created_at,'note',note) v from public.zb_payment_exceptions order by created_at desc,id limit 50 offset coalesce((p_data->>'offset')::int,0)) q;return jsonb_build_object('exceptions',result,'limit',50);
 end if;
 if p_action in ('list','admin_list') then
  if coalesce(p_data->>'offset','0') !~ '^\d{1,6}$' then raise exception 'INVALID_PAYMENT_REQUEST';end if;
  select coalesce(jsonb_agg(v),'[]') into result from (select public.zb_payment5_view(x) v from public.zb_payment_requests x join public.zb_orders own on own.id=x.order_id where (p_action='admin_list' or x.user_id=p_actor) and (not p_data ? 'number' or own.order_number=p_data->>'number') and (not p_data ? 'tx_hash' or exists(select 1 from public.zb_token_transfers t where t.request_id=x.id and t.tx_hash=p_data->>'tx_hash')) order by x.created_at desc,x.id limit 50 offset coalesce((p_data->>'offset')::int,0)) q;
  return jsonb_build_object('payments',result,'limit',50,'server_time',clock_timestamp());
 end if;
 if p_action='admin_note' then
  reason_n:=trim(p_data->>'note');if coalesce(length(reason_n),0) not between 3 and 500 then raise exception 'REASON_REQUIRED';end if;
  perform set_config('wuxu.payment5_write','on',true);
  update public.zb_payment_exceptions set state='reviewed',note=reason_n,reviewed_by=p_actor,reviewed_at=clock_timestamp() where id=(p_data->>'exception_id')::uuid;if not found then raise exception 'PAYMENT_NOT_FOUND';end if;
  insert into public.zb_audit(actor,action,target,detail) values(p_actor,'payment5_exception_note',p_data->>'exception_id',jsonb_build_object('note',reason_n));return '{"ok":true}';
 end if;
 if coalesce(p_data->>'id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'PAYMENT_NOT_FOUND';end if;
 select * into p from public.zb_payment_requests where id=(p_data->>'id')::uuid and (p_action like 'admin_%' or user_id=p_actor) for update;
 if not found then raise exception 'PAYMENT_NOT_FOUND';end if;
 if p_action in ('check','admin_revalidate') then
  perform public.zb_payment5_require_test();
  if p.last_checked_at>clock_timestamp()-interval '15 seconds' then raise exception 'PAYMENT_RATE_LIMIT';end if;
  perform set_config('wuxu.payment5_write','on',true);update public.zb_payment_requests set last_checked_at=clock_timestamp() where id=p.id;
  if p_action='admin_revalidate' then insert into public.zb_audit(actor,action,target) values(p_actor,'payment5_revalidate',p.id::text);end if;
 end if;
 return jsonb_build_object('payment',public.zb_payment5_view(p),'transfers',(select coalesce(jsonb_agg(jsonb_build_object('network',t.network,'tx_hash',t.tx_hash,'event_index',t.event_index,'amount_atomic',t.amount_atomic::text,'finalized',t.finalized,'canonical',t.canonical,'block_time',t.block_time) order by t.first_seen_at),'[]') from public.zb_token_transfers t where t.request_id=p.id),'exceptions',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'actual_atomic',e.actual_atomic::text,'difference_atomic',e.difference_atomic::text,'state',e.state,'note',e.note) order by e.created_at),'[]') from public.zb_payment_exceptions e where request_id=p.id),'provider_amounts',case when p_action='admin_get' then jsonb_build_object('gross_atomic',p.provider_gross_atomic::text,'merchant_fee_atomic',p.merchant_fee_atomic::text,'settlement_net_atomic',p.settlement_net_atomic::text) else '{}'::jsonb end,'callbacks',case when p_action='admin_get' then (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'received_at',c.received_at,'state',c.state,'attempts',c.attempts,'error_code',c.error_code) order by c.received_at),'[]') from public.zb_payment_callbacks c where c.request_id=p.id) else '[]'::jsonb end);
end $$;
create function public.zb_payment5_worker(p_action text,p_data jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$
declare cfg jsonb;p public.zb_payment_requests;o public.zb_orders;t public.zb_token_transfers;c public.zb_payment_callbacks;state_n text;reason_n text;amount_n numeric;count_n int;event_n jsonb;result jsonb;key_n text;callback_n uuid;fresh boolean;
begin
 cfg:=public.zb_payment5_require_test();perform set_config('wuxu.payment5_write','on',true);
 if p_action='enqueue' then
  if p_data->>'signature_valid' is distinct from 'true' or coalesce(p_data->>'event_key','') !~ '^[a-zA-Z0-9:_-]{1,140}$' or coalesce(p_data->>'payload_hash','') !~ '^[a-f0-9]{64}$' then raise exception 'INVALID_CALLBACK';end if;
  select * into p from public.zb_payment_requests where id=(p_data->>'request_id')::uuid and provider_payment_id=p_data->>'provider_payment_id' and environment='isolated_test' and provider='isolated_mock';
  if not found then
   insert into public.zb_payment_exceptions(exception_key,kind) values('unmatched:'||left(p_data->>'payload_hash',64),'UNMATCHED_CALLBACK') on conflict do nothing;
   return '{"accepted":true,"unmatched":true}';
  end if;
  insert into public.zb_payment_callbacks(environment,provider,event_key,provider_payment_id,request_id,payload_hash,signature_valid) values('isolated_test','isolated_mock',p_data->>'event_key',p.provider_payment_id,p.id,p_data->>'payload_hash',true) on conflict do nothing returning id into callback_n;
  fresh:=found;
  if not fresh then select * into c from public.zb_payment_callbacks where environment='isolated_test' and provider='isolated_mock' and event_key=p_data->>'event_key';if c.payload_hash<>p_data->>'payload_hash' or c.request_id<>p.id then raise exception 'CALLBACK_REPLAY_CONFLICT';end if;callback_n:=c.id;end if;
  return jsonb_build_object('accepted',true,'reused',not fresh,'callback_id',callback_n);
 end if;
 if p_action='claim_callbacks' then
  with due as(select id from public.zb_payment_callbacks where (state='queued' and next_attempt_at<=clock_timestamp()) or (state='processing' and locked_at<clock_timestamp()-interval '2 minutes') order by received_at,id for update skip locked limit 10),claimed as(update public.zb_payment_callbacks x set state='processing',locked_at=clock_timestamp(),lock_token=gen_random_uuid() from due where x.id=due.id returning x.*) select coalesce(jsonb_agg(jsonb_build_object('id',id,'request_id',request_id,'lock_token',lock_token)),'[]') into result from claimed;return result;
 end if;
 if p_action='complete_callback' then
  update public.zb_payment_callbacks set state=case when p_data->>'ok'='true' then 'done' when attempts>=11 then 'held' else 'queued' end,attempts=attempts+1,next_attempt_at=clock_timestamp()+least(3600,15*power(2,least(attempts,8)))::integer*interval '1 second',error_code=case when p_data->>'ok'='true' then null else left(p_data->>'error_code',80) end,locked_at=null,lock_token=null where id=(p_data->>'id')::uuid and lock_token=(p_data->>'lock_token')::uuid and state='processing';
  return jsonb_build_object('ok',found);
 end if;
 select * into p from public.zb_payment_requests where id=(p_data->>'id')::uuid and environment='isolated_test' and provider='isolated_mock';
 if not found then raise exception 'PAYMENT_NOT_FOUND';end if;
 select * into o from public.zb_orders where id=p.order_id for update;
 select * into p from public.zb_payment_requests where id=p.id for update;
 if p_action='lookup' then return jsonb_build_object('payment',public.zb_payment5_view(p),'provider_payment_id',p.provider_payment_id,'token_contract',p.token_contract,'order_id',p.order_id,'order_state',o.status);end if;
 if p_action='bind' then
  if p.provider_payment_id is not null then
   if p.provider_payment_id is distinct from p_data->>'provider_payment_id' or p.recipient_address is distinct from p_data->>'address' then raise exception 'PAYMENT_BIND_CONFLICT';end if;return jsonb_build_object('payment',public.zb_payment5_view(p));
  end if;
  if p.state<>'creating' or p_data->>'network' is distinct from p.network or p_data->>'amount_atomic' is distinct from p.expected_atomic::text or p_data->>'environment' is distinct from 'isolated_test' or coalesce(p_data->>'address','') not like 'TEST_ONLY_%' or coalesce(p_data->>'provider_payment_id','') !~ '^sim-[0-9a-f-]{36}$' or (p_data->>'expires_at')::timestamptz<=p.created_at then raise exception 'INVALID_PROVIDER_BINDING';end if;
  update public.zb_payment_requests set provider_payment_id=p_data->>'provider_payment_id',recipient_address=p_data->>'address',provider_expires_at=(p_data->>'expires_at')::timestamptz,state=case when o.status='cancelled' then 'cancelled' when p.expires_at<=clock_timestamp() or o.status<>'pending' then 'expired' else 'pending' end,state_reason='provider_bound',updated_at=clock_timestamp() where id=p.id returning * into p;
  return jsonb_build_object('payment',public.zb_payment5_view(p));
 end if;
 if p_action='anomaly' then
  reason_n:=p_data->>'reason';if reason_n !~ '^[A-Z_]{3,80}$' then raise exception 'INVALID_PAYMENT_REQUEST';end if;
  perform public.zb_payment5_exception(p.id,reason_n,null,null);
  if reason_n in ('PROVIDER_CREATE_UNCERTAIN','PROVIDER_QUERY_FAILED','CHAIN_RPC_UNAVAILABLE','CHAIN_RPC_NOT_CONFIGURED') then update public.zb_payment_requests set state_reason=reason_n,updated_at=clock_timestamp() where id=p.id;
  else update public.zb_payment_requests set state='exception',state_reason=reason_n,updated_at=clock_timestamp() where id=p.id;end if;
  return '{"recorded":true}';
 end if;
 if p_action='observe' then
  event_n:=p_data->'event';
  if p.provider_payment_id is null or p_data->>'provider_payment_id' is distinct from p.provider_payment_id or p_data->>'environment' is distinct from 'isolated_test' or p_data->>'merchant_id' is distinct from 'isolated-merchant' then raise exception 'PROVIDER_IDENTITY_MISMATCH';end if;
  if event_n is null or jsonb_typeof(event_n)<>'object' or event_n->>'network' is distinct from p.network or event_n->>'contract' is distinct from p.token_contract or event_n->>'recipient' is distinct from p.recipient_address or event_n->>'decimals' is distinct from '6' or event_n->>'success' is distinct from 'true' or event_n->>'finality' is distinct from cfg->'finality'->>p.network or coalesce(event_n->>'amount_atomic','') !~ '^[0-9]{1,30}$' or (event_n->>'amount_atomic')::numeric<=0 or coalesce(event_n->>'tx_hash','') !~ '^(0x)?[a-f0-9]{64}$' or coalesce(event_n->>'event_index','') !~ '^[0-9]{1,8}$' or coalesce(event_n->>'canonical','') not in ('true','false') or coalesce(event_n->>'finalized','') not in ('true','false') then raise exception 'INVALID_CHAIN_EVIDENCE';end if;
  insert into public.zb_token_transfers(request_id,environment,network,tx_hash,event_index,token_contract,recipient_address,amount_atomic,block_number,block_hash,block_time,finalized,canonical,finality) values(p.id,'isolated_test',p.network,event_n->>'tx_hash',(event_n->>'event_index')::int,p.token_contract,p.recipient_address,(event_n->>'amount_atomic')::numeric,(event_n->>'block_number')::bigint,event_n->>'block_hash',(event_n->>'block_time')::timestamptz,(event_n->>'finalized')::boolean,(event_n->>'canonical')::boolean,event_n->>'finality') on conflict do nothing returning * into t;
  if not found then
   select * into t from public.zb_token_transfers where environment='isolated_test' and network=p.network and tx_hash=event_n->>'tx_hash' and event_index=(event_n->>'event_index')::int for update;
   if t.request_id<>p.id then perform public.zb_payment5_exception(p.id,'REUSED_TRANSFER',null,t.id::text);return '{"review":true,"reason":"REUSED_TRANSFER"}';end if;
   if t.token_contract<>p.token_contract or t.recipient_address<>p.recipient_address or t.amount_atomic<>(event_n->>'amount_atomic')::numeric or t.block_hash<>event_n->>'block_hash' or t.block_number<>(event_n->>'block_number')::bigint or t.block_time<>(event_n->>'block_time')::timestamptz then perform public.zb_payment5_exception(p.id,'CHAIN_REORG',null,t.id::text);update public.zb_payment_requests set state='exception',state_reason='CHAIN_REORG',updated_at=clock_timestamp() where id=p.id;return '{"review":true,"reason":"CHAIN_REORG"}';end if;
   update public.zb_token_transfers set finalized=case when (event_n->>'canonical')::boolean then finalized or (event_n->>'finalized')::boolean else false end,canonical=(event_n->>'canonical')::boolean,checked_at=clock_timestamp() where id=t.id returning * into t;
  end if;
  select count(*),coalesce(sum(amount_atomic),0) into count_n,amount_n from public.zb_token_transfers where request_id=p.id and finalized and canonical;
  reason_n:=null;state_n:=p.state;
  if not t.canonical then state_n:='exception';reason_n:='CHAIN_REORG';
  elsif not t.finalized then
   if p.state not in ('confirmed','overpaid','exception','expired','cancelled','superseded') then state_n:='confirming';reason_n:='AWAITING_NETWORK_FINALITY';end if;
  elsif o.status in ('cancelled','closed') then state_n:='exception';reason_n:='ORDER_CANCELLED_FUNDS_RECEIVED';
  elsif p.state='superseded' then state_n:='exception';reason_n:='SUPERSEDED_REQUEST_FUNDS';
  elsif t.block_time<p.created_at then state_n:='exception';reason_n:='PAYMENT_BEFORE_REQUEST';
  elsif t.block_time>o.expires_at then state_n:='exception';reason_n:='LATE_PAYMENT_INITIATION';
  elsif (o.expires_at<=clock_timestamp() or o.status='expired') and p.state<>'confirmed' then state_n:='exception';reason_n:='DELAYED_CONFIRMATION_REVIEW';
  elsif count_n>1 then state_n:='exception';reason_n:='MULTIPLE_TRANSFERS_REVIEW';
  elsif (p_data->>'provider_gross_atomic') is null or (p_data->>'provider_gross_atomic') !~ '^[0-9]{1,30}$' or (p_data->>'provider_gross_atomic')::numeric<>amount_n then state_n:='exception';reason_n:='PROVIDER_CHAIN_AMOUNT_MISMATCH';
  elsif p_data->>'provider_state'<>'finished' then
   if p.state<>'confirmed' then state_n:='confirming';reason_n:='AWAITING_PROVIDER_CONFIRMATION';end if;
  elsif amount_n<p.expected_atomic then state_n:='insufficient';reason_n:='UNDERPAID';
  elsif amount_n>p.expected_atomic then state_n:='overpaid';reason_n:='OVERPAID_REVIEW';
  elsif p.state not in ('exception','overpaid','expired','cancelled') then state_n:='confirmed';reason_n:='FINALIZED_EXACT_PAYMENT';
  end if;
  if reason_n in ('CHAIN_REORG','ORDER_CANCELLED_FUNDS_RECEIVED','SUPERSEDED_REQUEST_FUNDS','PAYMENT_BEFORE_REQUEST','LATE_PAYMENT_INITIATION','DELAYED_CONFIRMATION_REVIEW','MULTIPLE_TRANSFERS_REVIEW','PROVIDER_CHAIN_AMOUNT_MISMATCH','UNDERPAID','OVERPAID_REVIEW') then perform public.zb_payment5_exception(p.id,reason_n,amount_n,t.id::text);end if;
  update public.zb_payment_requests set provider_gross_atomic=(p_data->>'provider_gross_atomic')::numeric,merchant_fee_atomic=(p_data->>'provider_fee_atomic')::numeric,settlement_net_atomic=(p_data->>'provider_settled_atomic')::numeric,state=state_n,state_reason=coalesce(reason_n,state_reason),confirmed_atomic=amount_n,updated_at=clock_timestamp(),verified_at=case when state_n='confirmed' then coalesce(verified_at,clock_timestamp()) else verified_at end where id=p.id returning * into p;
  if p.state='confirmed' then insert into public.zb_payment_verified_events(order_id,request_id,environment,amount_atomic,evidence_transfer_id) values(o.id,p.id,'isolated_test',p.expected_atomic,t.id) on conflict do nothing;end if;
  return jsonb_build_object('payment',public.zb_payment5_view(p));
 end if;
 raise exception 'UNKNOWN_PAYMENT_ACTION';
end $$;
create function public.zb_payment5_order_sync() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.status in ('cancelled','expired') and new.status is distinct from old.status then
  perform set_config('wuxu.payment5_write','on',true);
  update public.zb_payment_requests set state=new.status,state_reason='order_'||new.status,updated_at=clock_timestamp() where order_id=new.id and state in ('creating','pending','confirming','insufficient');
 end if;return new;
end $$;
create trigger zb_payment5_order_sync after update on public.zb_orders for each row execute function public.zb_payment5_order_sync();
-- Prevent ordinary order cancellation/expiry after verified payment; no order is marked paid or fulfilled.
create function public.zb_payment5_order_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.zb_payment_verified_events where order_id=old.id) and new.status is distinct from old.status then raise exception 'PAYMENT_AWAITING_AUTHORIZATION';end if;return new;
end $$;
create trigger zb_payment5_order_guard before update on public.zb_orders for each row execute function public.zb_payment5_order_guard();
create or replace function public.zb_order4_expire(p_user uuid) returns void language plpgsql security invoker set search_path='' as $$
begin
 perform set_config('wuxu.order4_transition','on',true);
 update public.zb_orders x set status='expired',expired_at=clock_timestamp(),expiry_reason='deadline_elapsed',status_changed_at=clock_timestamp(),updated_at=clock_timestamp() where user_id=p_user and order_system_version=4 and status='pending' and expires_at<=clock_timestamp() and not exists(select 1 from public.zb_payment_verified_events e where e.order_id=x.id);
 perform set_config('wuxu.order4_transition','off',true);
end $$;
-- Keep underlying order snapshot and business state immutable; expose payment progress separately.
create or replace function public.zb_order4_view(o public.zb_orders) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',o.id,'number',o.order_number,'snapshot',o.catalog_snapshot,'amount_atomic',o.price_minor::text,'currency',o.currency,'status',case when o.status='pending' and o.expires_at<=clock_timestamp() then 'expired' else o.status end,'created_at',o.created_at,'expires_at',o.expires_at,'cancelled_at',o.cancelled_at,'cancellation_reason',o.cancellation_reason,'expiry_reason',case when o.status='pending' and o.expires_at<=clock_timestamp() then 'deadline_elapsed' else o.expiry_reason end,'remaining_seconds',greatest(0,extract(epoch from o.expires_at-clock_timestamp())),'can_cancel',o.status='pending' and o.expires_at>clock_timestamp())||case when exists(select 1 from public.zb_payment_verified_events where order_id=o.id) then case when exists(select 1 from public.zb_payment_verified_events pe join public.zb_payment_requests pr on pr.id=pe.request_id where pe.order_id=o.id and pr.state='confirmed') then jsonb_build_object('status','payment_received','can_cancel',false,'payment_status','confirmed','fulfillment_status','not_started') else jsonb_build_object('status','payment_review','can_cancel',false,'payment_status','requires_review','fulfillment_status','not_started') end else jsonb_build_object('payment_status','not_verified','fulfillment_status','not_started') end;
$$;
do $patch$ declare definition text;begin
 select pg_get_functiondef('public.zb_order4_command(uuid,uuid,text,jsonb)'::regprocedure) into definition;
 if position('where order_system_version=4 and status=''pending'' and product_id in' in definition)=0 then raise exception 'ORDER_COMMAND_VERSION_MISMATCH';end if;
 definition:=replace(definition,'perform public.zb_order4_expire(p_actor);','perform public.zb_order4_expire(p_actor);if p_action=''create'' and exists(select 1 from public.zb_payment_verified_events pe join public.zb_orders paid_order on paid_order.id=pe.order_id join public.zb_products paid_product on paid_product.id=paid_order.product_id where paid_order.user_id=p_actor and paid_product.catalog_sku=p_data->>''sku'') then raise exception ''PAYMENT_AWAITING_AUTHORIZATION'';end if;');
 definition:=replace(definition,'where order_system_version=4 and status=''pending'' and product_id in','where order_system_version=4 and status=''pending'' and not exists(select 1 from public.zb_payment_verified_events pe where pe.order_id=x.id) and product_id in');
 execute definition;
end $patch$;
-- All tables stay backend-only. Explicitly remove Supabase default service UPDATE/DELETE grants on history.
do $$ declare t text;begin
 foreach t in array array['zb_payment_requests','zb_payment_request_keys','zb_token_transfers','zb_payment_callbacks','zb_payment_exceptions','zb_payment5_events','zb_payment_verified_events'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
  execute format('grant select,insert,update on public.%I to service_role',t);
  execute format('create trigger payment5_controlled_write before insert or update or delete on public.%I for each row execute function public.zb_payment5_guard()',t);
 end loop;
 revoke update on public.zb_payment5_events,public.zb_payment_verified_events,public.zb_payment_request_keys from service_role;
end $$;
revoke all on function public.zb_payment5_config_guard(),public.zb_payment5_guard(),public.zb_payment5_require_test(),public.zb_payment5_state_event(),public.zb_payment5_view(public.zb_payment_requests),public.zb_payment5_exception(uuid,text,numeric,text),public.zb_payment5_command(uuid,uuid,text,jsonb),public.zb_payment5_worker(text,jsonb),public.zb_payment5_order_sync(),public.zb_payment5_order_guard(),public.zb_order4_view(public.zb_orders) from public,anon,authenticated;
grant execute on function public.zb_payment5_config_guard(),public.zb_payment5_guard(),public.zb_payment5_require_test(),public.zb_payment5_state_event(),public.zb_payment5_view(public.zb_payment_requests),public.zb_payment5_exception(uuid,text,numeric,text),public.zb_payment5_command(uuid,uuid,text,jsonb),public.zb_payment5_worker(text,jsonb),public.zb_payment5_order_sync(),public.zb_payment5_order_guard(),public.zb_order4_view(public.zb_orders) to service_role;
commit;
