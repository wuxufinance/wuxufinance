begin;
insert into public.zb_release_snapshots(release_key,content) select 'payment-repair9-baseline-20261203',jsonb_build_object('functions',(select jsonb_object_agg(p.oid::regprocedure::text,pg_get_functiondef(p.oid)) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('zb_payment5_worker','zb_payment5_command','zb_ops7_command','zb_ops7_read')),'configuration',(select jsonb_object_agg(key,value) from public.zb_settings where key in ('orders_stage4','payments_stage5','fulfillment_stage6','operations_stage7')),'products',(select jsonb_agg(jsonb_build_object('id',id,'active',active,'catalog_enabled',catalog_enabled,'price_minor',price_minor,'revision',revision)) from public.zb_products where catalog_sku is not null)) on conflict do nothing;
create table public.zb_payment9_inbox(
 id uuid primary key default gen_random_uuid(),event_key text unique not null,payload_hash text not null check(payload_hash~'^[0-9a-f]{64}$'),provider_payment_id text not null check(provider_payment_id~'^[0-9]{1,30}$'),order_ref text not null check(length(order_ref) between 1 and 120),pay_currency text not null check(pay_currency in ('usdttrc20','usdterc20')),provider_state text,
 source text not null check(source in ('signed_ipn','provider_query')),signature_valid boolean not null,request_id uuid references public.zb_payment_requests(id),state text not null default 'waiting' check(state in ('waiting','processing','queued','held')),attempts int not null default 0,next_attempt_at timestamptz not null default clock_timestamp(),locked_at timestamptz,error_code text,received_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),check(source<>'signed_ipn' or signature_valid));
alter table public.zb_payment9_inbox enable row level security;
revoke all on public.zb_payment9_inbox from public,anon,authenticated;
create index zb_payment9_inbox_due on public.zb_payment9_inbox(state,next_attempt_at);
create function public.zb_payment9_inbox_command(p_action text,p_data jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$ declare row_n public.zb_payment9_inbox;p public.zb_payment_requests;result jsonb;begin
 perform public.zb_payment5_require_test();
 if p_action='receive' then
  if p_data->>'source' not in ('signed_ipn','provider_query') or (p_data->>'source'='signed_ipn' and p_data->>'signature_valid' is distinct from 'true') or coalesce(p_data->>'provider_payment_id','')!~'^[0-9]{1,30}$' or coalesce(p_data->>'event_key','')!~'^[a-zA-Z0-9:_-]{1,140}$' or coalesce(p_data->>'payload_hash','')!~'^[0-9a-f]{64}$' or coalesce(p_data->>'order_ref','')='' then raise exception 'INVALID_CALLBACK';end if;
  insert into public.zb_payment9_inbox(event_key,payload_hash,provider_payment_id,order_ref,pay_currency,provider_state,source,signature_valid) values(p_data->>'event_key',p_data->>'payload_hash',p_data->>'provider_payment_id',p_data->>'order_ref',p_data->>'pay_currency',left(p_data->>'provider_state',60),p_data->>'source',coalesce((p_data->>'signature_valid')::boolean,false)) on conflict do nothing;
  select * into row_n from public.zb_payment9_inbox where event_key=p_data->>'event_key';
  if row_n.payload_hash<>p_data->>'payload_hash' or row_n.provider_payment_id<>p_data->>'provider_payment_id' or row_n.order_ref<>p_data->>'order_ref' then raise exception 'CALLBACK_REPLAY_CONFLICT';end if;
  return jsonb_build_object('accepted',true,'id',row_n.id,'state',row_n.state);
 elsif p_action='claim' then
  with due as(select id from public.zb_payment9_inbox where (state='waiting' and next_attempt_at<=clock_timestamp()) or (state='processing' and locked_at<clock_timestamp()-interval '2 minutes') order by received_at,id for update skip locked limit 10),claimed as(update public.zb_payment9_inbox i set state='processing',locked_at=clock_timestamp(),attempts=attempts+1,updated_at=clock_timestamp() from due where i.id=due.id returning i.*) select coalesce(jsonb_agg(to_jsonb(x)),'[]') into result from claimed x;return result;
 elsif p_action='match' then
  select * into row_n from public.zb_payment9_inbox where id=(p_data->>'id')::uuid for update;if not found then raise exception 'PAYMENT_NOT_FOUND';end if;
  select x.* into p from public.zb_payment_requests x join public.zb_orders o on o.id=x.order_id where x.environment='live' and x.provider='nowpayments' and (x.id::text=row_n.order_ref or o.order_number=row_n.order_ref or x.provider_payment_id=row_n.provider_payment_id or exists(select 1 from public.zb_payment8_allocations a where a.request_id=x.id and a.provider_payment_id=row_n.provider_payment_id)) and (case x.network when 'TRC20' then 'usdttrc20' else 'usdterc20' end)=row_n.pay_currency order by (x.provider_payment_id=row_n.provider_payment_id) desc nulls last limit 1;
  if not found then return jsonb_build_object('matched',false);end if;
  update public.zb_payment9_inbox set request_id=p.id,updated_at=clock_timestamp() where id=row_n.id;
  return jsonb_build_object('matched',true,'payment',public.zb_payment5_view(p),'provider_payment_id',p.provider_payment_id);
 elsif p_action='finish' then
  if p_data->>'state' not in ('waiting','queued','held') then raise exception 'INVALID_CALLBACK';end if;
  update public.zb_payment9_inbox set state=case when attempts>=12 and p_data->>'state'='waiting' then 'held' else p_data->>'state' end,error_code=left(p_data->>'error_code',80),next_attempt_at=clock_timestamp()+least(3600,15*power(2,least(attempts,8)))::int*interval '1 second',locked_at=null,updated_at=clock_timestamp() where id=(p_data->>'id')::uuid and state='processing';return jsonb_build_object('recorded',found);
 end if;raise exception 'INVALID_CALLBACK';end $$;
-- Only an independently queried, exactly matching allocation can be restored by the worker.
do $$ declare d text;begin
 d:=pg_get_functiondef('public.zb_payment5_worker(text,jsonb)'::regprocedure);d:=replace(d,'p.state<>''creating'' or p_data->>''network''','(p.state<>''creating'' and not (public.zb_payment8_environment()=''live'' and p.state=''exception'' and p.provider_payment_id is null)) or p_data->>''network''');execute d;
 d:=pg_get_functiondef('public.zb_payment5_command(uuid,uuid,text,jsonb)'::regprocedure);d:=replace(d,'select x.* into p from public.zb_payment_requests x join public.zb_payment_request_keys',$q$if exists(select 1 from public.zb_payment_requests x where x.order_id=o.id and x.network=p_data->>'network' and x.provider_payment_id is null and exists(select 1 from public.zb_payment8_allocations a where a.request_id=x.id)) then raise exception 'PAYMENT_REQUIRES_REVIEW';end if;
 select x.* into p from public.zb_payment_requests x join public.zb_payment_request_keys$q$);execute d;
end $$;
revoke all on function public.zb_payment9_inbox_command(text,jsonb) from public,anon,authenticated;
grant execute on function public.zb_payment9_inbox_command(text,jsonb) to service_role;
grant select,insert,update on public.zb_payment9_inbox to service_role;
commit;
