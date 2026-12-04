begin;
-- Preserve payment amounts, states and financial evidence; environment may only follow the immutable linked request.
CREATE OR REPLACE FUNCTION public.zb_payment5_exception(p_id uuid, p_kind text, p_actual numeric DEFAULT NULL::numeric, p_key text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare p public.zb_payment_requests;
begin select * into p from public.zb_payment_requests where id=p_id;
 insert into public.zb_payment_exceptions(environment,request_id,order_id,exception_key,kind,expected_atomic,actual_atomic,difference_atomic) values(p.environment,p.id,p.order_id,p.id::text||':'||p_kind||':'||coalesce(p_key,''),p_kind,p.expected_atomic,p_actual,case when p_actual is not null then p_actual-p.expected_atomic end) on conflict do nothing;
end $function$
;
CREATE OR REPLACE FUNCTION public.zb_payment5_worker(p_action text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare cfg jsonb;p public.zb_payment_requests;o public.zb_orders;t public.zb_token_transfers;c public.zb_payment_callbacks;state_n text;reason_n text;amount_n numeric;count_n int;event_n jsonb;result jsonb;key_n text;callback_n uuid;fresh boolean;
begin
 cfg:=public.zb_payment5_require_test();perform set_config('wuxu.payment5_write','on',true);
 if p_action='enqueue' then
  if p_data->>'signature_valid' is distinct from 'true' or coalesce(p_data->>'event_key','') !~ '^[a-zA-Z0-9:_-]{1,140}$' or coalesce(p_data->>'payload_hash','') !~ '^[a-f0-9]{64}$' then raise exception 'INVALID_CALLBACK';end if;
  select * into p from public.zb_payment_requests where id=(p_data->>'request_id')::uuid and provider_payment_id=p_data->>'provider_payment_id' and environment=public.zb_payment8_environment() and provider=public.zb_payment8_provider();
  if not found then
   insert into public.zb_payment_exceptions(environment,exception_key,kind,note) values(public.zb_payment8_environment(),'unmatched:'||left(p_data->>'payload_hash',64),'UNMATCHED_CALLBACK',jsonb_build_object('provider_payment_id',p_data->>'provider_payment_id','order_ref',coalesce(p_data->>'order_ref',p_data->>'request_id'),'payload_hash',p_data->>'payload_hash','source','verified_callback_enqueue')::text) on conflict do nothing;
   return '{"accepted":true,"unmatched":true}';
  end if;
  insert into public.zb_payment_callbacks(environment,provider,event_key,provider_payment_id,request_id,payload_hash,signature_valid) values(public.zb_payment8_environment(),public.zb_payment8_provider(),p_data->>'event_key',p.provider_payment_id,p.id,p_data->>'payload_hash',true) on conflict do nothing returning id into callback_n;
  fresh:=found;
  if not fresh then select * into c from public.zb_payment_callbacks where environment=public.zb_payment8_environment() and provider=public.zb_payment8_provider() and event_key=p_data->>'event_key';if c.payload_hash<>p_data->>'payload_hash' or c.request_id<>p.id then raise exception 'CALLBACK_REPLAY_CONFLICT';end if;callback_n:=c.id;end if;
  return jsonb_build_object('accepted',true,'reused',not fresh,'callback_id',callback_n);
 end if;
 if p_action='claim_callbacks' then
  with due as(select id from public.zb_payment_callbacks where (state='queued' and next_attempt_at<=clock_timestamp()) or (state='processing' and locked_at<clock_timestamp()-interval '2 minutes') order by received_at,id for update skip locked limit 10),claimed as(update public.zb_payment_callbacks x set state='processing',locked_at=clock_timestamp(),lock_token=gen_random_uuid() from due where x.id=due.id returning x.*) select coalesce(jsonb_agg(jsonb_build_object('id',id,'request_id',request_id,'lock_token',lock_token)),'[]') into result from claimed;return result;
 end if;
 if p_action='complete_callback' then
  update public.zb_payment_callbacks set state=case when p_data->>'ok'='true' then 'done' when attempts>=11 then 'held' else 'queued' end,attempts=attempts+1,next_attempt_at=clock_timestamp()+least(3600,15*power(2,least(attempts,8)))::integer*interval '1 second',error_code=case when p_data->>'ok'='true' then null else left(p_data->>'error_code',80) end,locked_at=null,lock_token=null where id=(p_data->>'id')::uuid and lock_token=(p_data->>'lock_token')::uuid and state='processing';
  return jsonb_build_object('ok',found);
 end if;
 select * into p from public.zb_payment_requests where id=(p_data->>'id')::uuid and environment=public.zb_payment8_environment() and provider=public.zb_payment8_provider();
 if not found then raise exception 'PAYMENT_NOT_FOUND';end if;
 select * into o from public.zb_orders where id=p.order_id for update;
 select * into p from public.zb_payment_requests where id=p.id for update;
 if p_action='provider_progress' then
 if public.zb_payment8_environment()<>'live' or p_data->>'provider_state' not in ('confirming','confirmed','sending','spending','finished','partially_paid') then raise exception 'INVALID_PAYMENT_REQUEST';end if;
 perform set_config('wuxu.payment5_write','on',true);
 update public.zb_payment_requests set state='confirming',state_reason='PROVIDER_AWAITING_CHAIN_EVIDENCE',updated_at=clock_timestamp() where id=p.id and state in ('pending','confirming');
 return '{"recorded":true}'::jsonb;
 end if;
 if p_action='lookup' then return jsonb_build_object('payment',public.zb_payment5_view(p),'provider_payment_id',p.provider_payment_id,'token_contract',p.token_contract,'order_id',p.order_id,'order_state',o.status);end if;
 if p_action='bind' then
  if p.provider_payment_id is not null then
   if p.provider_payment_id is distinct from p_data->>'provider_payment_id' or p.recipient_address is distinct from p_data->>'address' then raise exception 'PAYMENT_BIND_CONFLICT';end if;return jsonb_build_object('payment',public.zb_payment5_view(p));
  end if;
  if (p.state<>'creating' and not (public.zb_payment8_environment()='live' and p.state='exception' and p.provider_payment_id is null)) or p_data->>'network' is distinct from p.network or p_data->>'amount_atomic' is distinct from p.expected_atomic::text or p_data->>'environment' is distinct from public.zb_payment8_environment() or not (case public.zb_payment8_environment() when 'isolated_test' then coalesce(p_data->>'address','') like 'TEST_ONLY_%' else (coalesce(p_data->>'address','') ~ '^(0x[0-9a-fA-F]{40}|T[1-9A-HJ-NP-Za-km-z]{33})$' and exists(select 1 from public.zb_payment8_allocations a where a.request_id=p.id and a.provider_payment_id=p_data->>'provider_payment_id' and a.amount_atomic=p.expected_atomic and a.recipient_address=p_data->>'address')) end) or not (case public.zb_payment8_environment() when 'isolated_test' then coalesce(p_data->>'provider_payment_id','') ~ '^sim-[0-9a-f-]{36}$' else coalesce(p_data->>'provider_payment_id','') ~ '^[0-9]{1,30}$' end) or (p_data->>'expires_at')::timestamptz<=p.created_at then raise exception 'INVALID_PROVIDER_BINDING';end if;
  update public.zb_payment_requests set provider_payment_id=p_data->>'provider_payment_id',recipient_address=p_data->>'address',provider_expires_at=case when public.zb_payment8_environment()='live' then (p_data->>'provider_expires_at')::timestamptz else (p_data->>'expires_at')::timestamptz end,state=case when o.status='cancelled' then 'cancelled' when p.expires_at<=clock_timestamp() or o.status<>'pending' then 'expired' else 'pending' end,state_reason='provider_bound',updated_at=clock_timestamp() where id=p.id returning * into p;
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
  if p.provider_payment_id is null or p_data->>'provider_payment_id' is distinct from p.provider_payment_id or p_data->>'environment' is distinct from public.zb_payment8_environment() or p_data->>'merchant_id' is distinct from public.zb_payment8_scope() then raise exception 'PROVIDER_IDENTITY_MISMATCH';end if;
  if event_n is null or jsonb_typeof(event_n)<>'object' or event_n->>'network' is distinct from p.network or event_n->>'contract' is distinct from p.token_contract or event_n->>'recipient' is distinct from p.recipient_address or event_n->>'decimals' is distinct from '6' or event_n->>'success' is distinct from 'true' or event_n->>'finality' is distinct from cfg->'finality'->>p.network or coalesce(event_n->>'amount_atomic','') !~ '^[0-9]{1,30}$' or (event_n->>'amount_atomic')::numeric<=0 or coalesce(event_n->>'tx_hash','') !~ '^(0x)?[a-f0-9]{64}$' or coalesce(event_n->>'event_index','') !~ '^[0-9]{1,8}$' or coalesce(event_n->>'canonical','') not in ('true','false') or coalesce(event_n->>'finalized','') not in ('true','false') then raise exception 'INVALID_CHAIN_EVIDENCE';end if;
  insert into public.zb_token_transfers(request_id,environment,network,tx_hash,event_index,token_contract,recipient_address,amount_atomic,block_number,block_hash,block_time,finalized,canonical,finality) values(p.id,public.zb_payment8_environment(),p.network,event_n->>'tx_hash',(event_n->>'event_index')::int,p.token_contract,p.recipient_address,(event_n->>'amount_atomic')::numeric,(event_n->>'block_number')::bigint,event_n->>'block_hash',(event_n->>'block_time')::timestamptz,(event_n->>'finalized')::boolean,(event_n->>'canonical')::boolean,event_n->>'finality') on conflict do nothing returning * into t;
  if not found then
   select * into t from public.zb_token_transfers where environment=public.zb_payment8_environment() and network=p.network and tx_hash=event_n->>'tx_hash' and event_index=(event_n->>'event_index')::int for update;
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
  elsif t.block_time>least(o.expires_at,coalesce(p.provider_expires_at,o.expires_at)) then state_n:='exception';reason_n:='LATE_PAYMENT_INITIATION';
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
  if p.state='confirmed' then insert into public.zb_payment_verified_events(order_id,request_id,environment,amount_atomic,evidence_transfer_id) values(o.id,p.id,public.zb_payment8_environment(),p.expected_atomic,t.id) on conflict do nothing;end if;
  return jsonb_build_object('payment',public.zb_payment5_view(p));
 end if;
 raise exception 'UNKNOWN_PAYMENT_ACTION';
end $function$
;
CREATE OR REPLACE FUNCTION public.zb_payment5_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare o public.zb_orders;
begin
 if tg_op='DELETE' then raise exception 'PAYMENT_HISTORY_IMMUTABLE';end if;
 if tg_table_name in ('zb_payment5_events','zb_payment_verified_events','zb_payment_request_keys') and tg_op='UPDATE' then raise exception 'PAYMENT_HISTORY_IMMUTABLE';end if;
 if current_setting('wuxu.payment5_write',true) is distinct from 'on' then raise exception 'PAYMENT_CONTROLLED_WRITE_REQUIRED';end if;
 perform public.zb_payment5_require_test();
 if tg_table_name='zb_payment_requests' then
  if tg_op='INSERT' then
   select * into o from public.zb_orders where id=new.order_id;
   if new.environment<>public.zb_payment8_environment() or new.provider<>public.zb_payment8_provider() or o.order_system_version<>4 or o.user_id<>new.user_id or o.currency<>'USDT' or o.price_minor<>new.expected_atomic or new.expires_at>o.expires_at or o.status<>'pending' or o.expires_at<=clock_timestamp() then raise exception 'PAYMENT_ORDER_MISMATCH';end if;
  elsif (to_jsonb(new)-array['provider_payment_id','recipient_address','provider_expires_at','confirmed_atomic','state','state_reason','updated_at','last_checked_at','verified_at','provider_gross_atomic','merchant_fee_atomic','settlement_net_atomic']) is distinct from (to_jsonb(old)-array['provider_payment_id','recipient_address','provider_expires_at','confirmed_atomic','state','state_reason','updated_at','last_checked_at','verified_at','provider_gross_atomic','merchant_fee_atomic','settlement_net_atomic']) then raise exception 'PAYMENT_SNAPSHOT_IMMUTABLE';
  elsif old.recipient_address is not null and (new.recipient_address is distinct from old.recipient_address or new.provider_payment_id is distinct from old.provider_payment_id or new.provider_expires_at is distinct from old.provider_expires_at) then raise exception 'PAYMENT_ADDRESS_IMMUTABLE';end if;
 elsif tg_table_name='zb_payment_verified_events' and tg_op='INSERT' then
  if not exists(select 1 from public.zb_payment_requests p join public.zb_token_transfers t on t.id=new.evidence_transfer_id and t.request_id=p.id where p.id=new.request_id and p.order_id=new.order_id and p.environment=new.environment and p.state='confirmed' and p.expected_atomic=new.amount_atomic and t.canonical and t.finalized and t.amount_atomic=p.expected_atomic) then raise exception 'CONFIRMATION_EVIDENCE_REQUIRED';end if;
 elsif tg_table_name='zb_token_transfers' and tg_op='UPDATE' then
  if (to_jsonb(new)-array['finalized','canonical','checked_at']) is distinct from (to_jsonb(old)-array['finalized','canonical','checked_at']) then raise exception 'TRANSFER_IDENTITY_IMMUTABLE';end if;
 elsif tg_table_name='zb_payment_callbacks' and tg_op='UPDATE' then
  if (to_jsonb(new)-array['state','attempts','next_attempt_at','locked_at','lock_token','error_code']) is distinct from (to_jsonb(old)-array['state','attempts','next_attempt_at','locked_at','lock_token','error_code']) then raise exception 'CALLBACK_IDENTITY_IMMUTABLE';end if;
 elsif tg_table_name='zb_payment_exceptions' then
  if tg_op='INSERT' and new.request_id is not null and not exists(select 1 from public.zb_payment_requests r where r.id=new.request_id and r.environment=new.environment) then raise exception 'EXCEPTION_ENVIRONMENT_MISMATCH';end if;
  if tg_op='UPDATE' then
   if new.environment is distinct from old.environment and (new.request_id is null or not exists(select 1 from public.zb_payment_requests r where r.id=new.request_id and r.environment=new.environment)) then raise exception 'EXCEPTION_ENVIRONMENT_MISMATCH';end if;
   if (to_jsonb(new)-array['state','note','reviewed_by','reviewed_at','environment']) is distinct from (to_jsonb(old)-array['state','note','reviewed_by','reviewed_at','environment']) then raise exception 'EXCEPTION_EVIDENCE_IMMUTABLE';end if;
  end if;
 end if;return new;
end $function$
;
select set_config('wuxu.payment5_write','on',true);
with corrected as(
 update public.zb_payment_exceptions e set environment=p.environment
 from public.zb_payment_requests p
 where e.request_id=p.id and e.environment='isolated_test' and p.environment='live'
 returning e.id,e.request_id
) insert into public.zb_audit(actor,action,target,detail)
select null,'payment_exception_environment_corrected',id::text,jsonb_build_object('reason','Fix omitted exception environment; inherited from immutable linked payment request','before_environment','isolated_test','after_environment','live','request_id',request_id,'amount_status_rights_unchanged',true) from corrected;
commit;

