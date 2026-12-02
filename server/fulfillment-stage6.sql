-- Phase 6. Production fulfillment and collection remain closed; tests use a separate database.
begin;
insert into public.zb_release_snapshots(release_key,content) select 'before-fulfillment-stage6-20261202',jsonb_build_object('functions',(select jsonb_object_agg(p.oid::regprocedure::text,pg_get_functiondef(p.oid)) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('zb_has_entitlement','zb_access_status','zb_access_command','zb_commerce_before_access2','zb_order4_command','zb_order4_guard','zb_order4_event','zb_order4_view','zb_payment5_order_guard')),'constraints',(select jsonb_object_agg(conname,pg_get_constraintdef(oid)) from pg_constraint where conrelid='public.zb_orders'::regclass and conname in ('zb_orders_status_check','zb_orders_stage4_boundary')),'orders',(select count(*) from public.zb_orders)) on conflict do nothing;
insert into public.zb_settings(key,value) values('fulfillment_stage6','{"version":6,"mode":"off","deployment_environment":"production","max_attempts":8}') on conflict do nothing;
create function public.zb_fulfill6_require_test() returns void language plpgsql security invoker set search_path='' as $$ begin
 if not exists(select 1 from public.zb_settings a join public.zb_settings b on b.key='payments_stage5' where a.key='fulfillment_stage6' and a.value->>'deployment_environment'='isolated_test' and a.value->>'mode'='isolated_test' and b.value->>'deployment_environment'='isolated_test' and b.value->>'mode'='isolated_test' and b.value->>'provider'='isolated_mock') then raise exception 'FULFILLMENT_CLOSED';end if;
end $$;
create function public.zb_fulfill6_config_guard() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if old.key='fulfillment_stage6' then
  if tg_op='DELETE' or new.key is distinct from old.key or new.value->>'deployment_environment' is distinct from old.value->>'deployment_environment' then raise exception 'FULFILLMENT_ENVIRONMENT_IMMUTABLE';end if;
  if new.value->>'mode' is null or new.value->>'mode' not in ('off','isolated_test') or (old.value->>'deployment_environment'='production' and new.value->>'mode'<>'off') then raise exception 'FULFILLMENT_CLOSED';end if;
 end if;if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger zb_fulfill6_config_guard before update or delete on public.zb_settings for each row execute function public.zb_fulfill6_config_guard();
create table public.zb_fulfillment_jobs(
 id uuid primary key default gen_random_uuid(),event_id uuid not null unique references public.zb_payment_verified_events(id),order_id uuid not null unique references public.zb_orders(id),user_id uuid not null references public.zb_profiles(id),environment text not null check(environment in ('isolated_test','live')),
 state text not null default 'queued' check(state in ('queued','processing','failed','held','succeeded')),attempts int not null default 0 check(attempts between 0 and 8),next_attempt_at timestamptz not null default clock_timestamp(),last_attempt_at timestamptz,error_code text,completed_at timestamptz,created_at timestamptz not null default clock_timestamp());
create index zb_fulfillment_jobs_due on public.zb_fulfillment_jobs(next_attempt_at,created_at) where state in ('queued','failed');
alter table public.zb_memberships add column fulfillment_version smallint not null default 0;
create unique index zb_memberships_stage6_user on public.zb_memberships(user_id) where fulfillment_version=6;
create table public.zb_purchases6(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.zb_profiles(id),order_id uuid not null unique references public.zb_orders(id),event_id uuid not null unique references public.zb_payment_verified_events(id),request_id uuid not null unique references public.zb_payment_requests(id),environment text not null check(environment in ('isolated_test','live')),
 snapshot jsonb not null,amount_atomic bigint not null check(amount_atomic>0),currency text not null check(currency='USDT'),network text not null check(network in ('TRC20','ERC20')),paid_at timestamptz not null,granted_at timestamptz not null,
 entitlement_id uuid not null unique references public.zb_entitlements(id),membership_id uuid references public.zb_memberships(id),starts_at timestamptz not null,expires_at timestamptz,state text not null default 'active' check(state in ('active','refunded','revoked')),refund_state text not null default 'none' check(refund_state in ('none','review','full','excess_only')),created_at timestamptz not null default clock_timestamp(),check(expires_at is null or expires_at>starts_at));
create index zb_purchases6_user on public.zb_purchases6(user_id,created_at desc);
create table public.zb_membership_periods6(
 id uuid primary key default gen_random_uuid(),purchase_id uuid not null unique references public.zb_purchases6(id),membership_id uuid not null references public.zb_memberships(id),user_id uuid not null references public.zb_profiles(id),order_id uuid not null unique references public.zb_orders(id),business_type text not null check(business_type in ('first','renewal','reopen')),previous_end timestamptz,granted_at timestamptz not null,starts_at timestamptz not null,ends_at timestamptz not null,days int not null check(days=30),revoked_at timestamptz,check(ends_at=starts_at+interval '30 days'));
create table public.zb_fulfillment_events6(id uuid primary key default gen_random_uuid(),job_id uuid references public.zb_fulfillment_jobs(id),order_id uuid references public.zb_orders(id),event_type text not null,actor uuid references public.zb_profiles(id),detail jsonb not null default '{}',created_at timestamptz not null default clock_timestamp());
create table public.zb_rights_cases6(
 id uuid primary key default gen_random_uuid(),order_id uuid not null references public.zb_orders(id),environment text not null check(environment in ('isolated_test','live')),external_ref text not null unique,kind text not null check(kind in ('full_refund','partial_refund','excess_refund','payment_risk','rights_revocation')),
 basis text not null,verified boolean not null default false,refund_atomic bigint check(refund_atomic>0),state text not null default 'review' check(state in ('review','applied','recorded')),note text,reviewed_by uuid references public.zb_profiles(id),created_at timestamptz not null default clock_timestamp(),processed_at timestamptz);
create table public.zb_notifications6(id uuid primary key default gen_random_uuid(),user_id uuid not null references public.zb_profiles(id),environment text not null check(environment in ('isolated_test','live')),event_key text not null unique,kind text not null,order_id uuid references public.zb_orders(id),created_at timestamptz not null default clock_timestamp(),read_at timestamptz);
create index zb_notifications6_user on public.zb_notifications6(user_id,created_at desc);
create function public.zb_fulfill6_guard() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if tg_op='DELETE' then raise exception 'FULFILLMENT_HISTORY_IMMUTABLE';end if;
 if current_setting('wuxu.fulfill6_write',true) is distinct from 'on' then raise exception 'FULFILLMENT_CONTROLLED_WRITE_REQUIRED';end if;
 perform public.zb_fulfill6_require_test();
 if tg_op='UPDATE' then
  if tg_table_name='zb_fulfillment_events6' then raise exception 'FULFILLMENT_HISTORY_IMMUTABLE';end if;
  if tg_table_name='zb_purchases6' and (to_jsonb(new)-array['state','refund_state']) is distinct from (to_jsonb(old)-array['state','refund_state']) then raise exception 'PURCHASE_SNAPSHOT_IMMUTABLE';end if;
  if tg_table_name='zb_membership_periods6' and (to_jsonb(new)-'revoked_at') is distinct from (to_jsonb(old)-'revoked_at') then raise exception 'MEMBERSHIP_HISTORY_IMMUTABLE';end if;
  if tg_table_name='zb_fulfillment_jobs' and (to_jsonb(new)-array['state','attempts','next_attempt_at','last_attempt_at','error_code','completed_at']) is distinct from (to_jsonb(old)-array['state','attempts','next_attempt_at','last_attempt_at','error_code','completed_at']) then raise exception 'FULFILLMENT_JOB_IMMUTABLE';end if;
  if tg_table_name='zb_rights_cases6' and (to_jsonb(new)-array['state','note','reviewed_by','processed_at']) is distinct from (to_jsonb(old)-array['state','note','reviewed_by','processed_at']) then raise exception 'RIGHTS_EVIDENCE_IMMUTABLE';end if;
  if tg_table_name='zb_notifications6' and (to_jsonb(new)-'read_at') is distinct from (to_jsonb(old)-'read_at') then raise exception 'NOTIFICATION_IMMUTABLE';end if;
 end if;return new;
end $$;
create function public.zb_fulfill6_entitlement_guard() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if (tg_op<>'DELETE' and coalesce(new.business_ref,'') like 'stage6:%') or (tg_op<>'INSERT' and coalesce(old.business_ref,'') like 'stage6:%') then
  if tg_op='DELETE' or current_setting('wuxu.fulfill6_write',true) is distinct from 'on' then raise exception 'FULFILLMENT_CONTROLLED_WRITE_REQUIRED';end if;perform public.zb_fulfill6_require_test();
  if tg_op='UPDATE' and (to_jsonb(new)-array['revoked_at','revocation_reason','updated_at']) is distinct from (to_jsonb(old)-array['revoked_at','revocation_reason','updated_at']) then raise exception 'COMMERCIAL_RIGHTS_IMMUTABLE';end if;
 end if;if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger zb_fulfill6_entitlement_guard before insert or update or delete on public.zb_entitlements for each row execute function public.zb_fulfill6_entitlement_guard();
create function public.zb_fulfill6_membership_guard() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if (tg_op<>'DELETE' and new.fulfillment_version=6) or (tg_op<>'INSERT' and old.fulfillment_version=6) then
  if tg_op='DELETE' or current_setting('wuxu.fulfill6_write',true) is distinct from 'on' then raise exception 'FULFILLMENT_CONTROLLED_WRITE_REQUIRED';end if;perform public.zb_fulfill6_require_test();
  if new.auto_renew or new.period_unit<>'day' or new.period_count<>30 or new.renewal_consent_id is not null then raise exception 'INVALID_MEMBERSHIP';end if;
 end if;if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger zb_fulfill6_membership_guard before insert or update or delete on public.zb_memberships for each row execute function public.zb_fulfill6_membership_guard();
-- Durable transactional handoff: an event cannot commit without its unique pending job.
create function public.zb_fulfill6_enqueue() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 perform public.zb_fulfill6_require_test();perform set_config('wuxu.fulfill6_write','on',true);
 insert into public.zb_fulfillment_jobs(event_id,order_id,user_id,environment) select new.id,new.order_id,o.user_id,new.environment from public.zb_orders o where o.id=new.order_id on conflict do nothing;return new;
end $$;
create trigger zb_fulfill6_enqueue after insert on public.zb_payment_verified_events for each row execute function public.zb_fulfill6_enqueue();
create function public.zb_fulfill6_purchase_valid(p_order uuid,p_user uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.zb_orders o where o.id=p_order and o.user_id=p_user and o.order_system_version<>4 and o.status='paid') or exists(select 1 from public.zb_purchases6 p join public.zb_fulfillment_jobs j on j.order_id=p.order_id join public.zb_settings cfg on cfg.key='fulfillment_stage6' where p.order_id=p_order and p.user_id=p_user and p.state='active' and j.state='succeeded' and p.environment=case cfg.value->>'deployment_environment' when 'isolated_test' then 'isolated_test' else 'live' end);
$$;
create function public.zb_fulfill6_process(p_job uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.zb_fulfillment_jobs;o public.zb_orders;p public.zb_payment_requests;v public.zb_payment_verified_events;t public.zb_token_transfers;m public.zb_memberships;purchase_id uuid;entitlement_id uuid;start_n timestamptz;until_n timestamptz;now_n timestamptz;kind_n text;business_n text;failure_n text;scope_n jsonb;previous_n timestamptz;
begin
 perform public.zb_fulfill6_require_test();
 select * into j from public.zb_fulfillment_jobs where id=p_job;if not found then raise exception 'FULFILLMENT_NOT_FOUND';end if;
 perform pg_advisory_xact_lock(hashtextextended('fulfill6:'||j.user_id::text,0));
 select * into j from public.zb_fulfillment_jobs where id=p_job for update;
 if j.state='succeeded' then return jsonb_build_object('state','succeeded','reused',true);end if;
 if j.state='held' or j.attempts>=8 then return jsonb_build_object('state','held');end if;
 if j.next_attempt_at>clock_timestamp() then return jsonb_build_object('state',j.state,'deferred',true);end if;
 perform set_config('wuxu.fulfill6_write','on',true);
 update public.zb_fulfillment_jobs set state='processing',attempts=attempts+1,last_attempt_at=clock_timestamp() where id=j.id returning * into j;
 begin
  select * into o from public.zb_orders where id=j.order_id for update;
  select * into v from public.zb_payment_verified_events where id=j.event_id;
  select * into p from public.zb_payment_requests where id=v.request_id for update;
  select * into t from public.zb_token_transfers where id=v.evidence_transfer_id for update;
  if o.id is null or v.id is null or p.id is null or t.id is null or j.environment<>'isolated_test' or v.environment<>j.environment or p.environment<>j.environment or t.environment<>j.environment or o.order_system_version<>4 or o.user_id<>j.user_id or p.user_id<>j.user_id or p.order_id<>o.id or v.order_id<>o.id or t.request_id<>p.id or p.provider<>'isolated_mock' or o.status<>'pending' then raise exception 'PAYMENT_EVIDENCE_INVALID';end if;
  if p.recipient_address is null or p.verified_at is null or t.checked_at<clock_timestamp()-interval '5 minutes' or p.state<>'confirmed' or not t.finalized or not t.canonical or t.amount_atomic<>o.price_minor or p.confirmed_atomic<>o.price_minor or p.expected_atomic<>o.price_minor or v.amount_atomic<>o.price_minor or p.provider_gross_atomic is distinct from o.price_minor or t.recipient_address<>p.recipient_address or t.token_contract<>p.token_contract or t.network<>p.network or t.finality<>(case p.network when 'TRC20' then 'tron_solidified' else 'ethereum_finalized' end) or t.block_time<p.created_at or t.block_time>o.expires_at then raise exception 'PAYMENT_EVIDENCE_INVALID';end if;
  if (select count(*) from public.zb_token_transfers where request_id=p.id and canonical and finalized)<>1 or exists(select 1 from public.zb_payment_exceptions where request_id=p.id and state='open') or exists(select 1 from public.zb_rights_cases6 where order_id=o.id) then raise exception 'PAYMENT_REQUIRES_REVIEW';end if;
  if not exists(select 1 from public.zb_profiles where id=j.user_id and status='active') then raise exception 'ACCOUNT_RESTRICTED';end if;
  kind_n:=o.catalog_snapshot->>'kind';scope_n:=o.catalog_snapshot->'scope';now_n:=clock_timestamp();start_n:=now_n;until_n:=null;
  if o.currency<>'USDT' or o.catalog_snapshot->>'product_id'<>o.product_id::text or o.catalog_snapshot->>'amount_atomic'<>o.price_minor::text or o.catalog_snapshot->>'currency'<>'USDT' or scope_n is distinct from o.scope then raise exception 'SNAPSHOT_INVALID';end if;
  if kind_n='lesson' then
   if scope_n->>'type'<>'course' or jsonb_array_length(scope_n->'course_ids')<>1 or scope_n->'course_ids'->>0<>o.catalog_snapshot->>'course_id' or (scope_n->>'include_future')::boolean or o.validity_days is not null then raise exception 'SNAPSHOT_INVALID';end if;
  elsif kind_n='series' then
   if scope_n->>'type'<>'series' or jsonb_array_length(scope_n->'series_ids')<>1 or scope_n->'series_ids'->>0<>o.catalog_snapshot->>'series_id' or scope_n->>'include_future'<>'true' or o.catalog_snapshot->>'planned_lessons'<>'30' or o.validity_days is not null then raise exception 'SNAPSHOT_INVALID';end if;
  elsif kind_n='monthly_membership' then
   if o.catalog_snapshot->>'membership_days'<>'30' or o.validity_days<>30 or scope_n->>'type'<>'all' or scope_n->>'include_future'<>'true' then raise exception 'SNAPSHOT_INVALID';end if;
   if exists(select 1 from public.zb_fulfillment_jobs older join public.zb_orders oo on oo.id=older.order_id join public.zb_payment_verified_events ov on ov.id=older.event_id where older.user_id=j.user_id and older.id<>j.id and older.state<>'succeeded' and oo.catalog_snapshot->>'kind'='monthly_membership' and (ov.created_at,ov.id)<(v.created_at,v.id)) then raise exception 'MEMBERSHIP_ORDER_WAIT';end if;
   select * into m from public.zb_memberships where user_id=j.user_id and fulfillment_version=6 for update;
   previous_n:=m.paid_through;
   if previous_n is null then select max(expires_at) into previous_n from public.zb_entitlements e where e.user_id=j.user_id and e.access_kind='membership' and e.revoked_at is null and e.starts_at<=now_n and e.expires_at>now_n and (e.source in ('manual','internal') or public.zb_fulfill6_purchase_valid(e.order_id,j.user_id));end if;
   start_n:=greatest(now_n,coalesce(previous_n,now_n));business_n:=case when previous_n>now_n then 'renewal' when m.id is not null then 'reopen' else 'first' end;
   until_n:=start_n+interval '30 days';
   if m.id is null then insert into public.zb_memberships(user_id,product_id,product_name,product_revision,scope,price_minor,period_unit,period_count,billing_anchor,paid_through,fulfillment_version) values(j.user_id,o.product_id,o.product_name,(o.catalog_snapshot->>'product_revision')::int,scope_n,o.price_minor,'day',30,start_n,until_n,6) returning * into m;
   else update public.zb_memberships set paid_through=until_n,updated_at=now_n where id=m.id;end if;
  else raise exception 'SNAPSHOT_INVALID';end if;
  insert into public.zb_entitlements(user_id,source,order_id,scope,starts_at,expires_at,access_kind,business_ref,note) values(j.user_id,'purchase',o.id,scope_n,start_n,until_n,case kind_n when 'monthly_membership' then 'membership' else kind_n end,'stage6:'||o.id::text,'Payment-verified order; isolated environment') returning id into entitlement_id;
  insert into public.zb_purchases6(user_id,order_id,event_id,request_id,environment,snapshot,amount_atomic,currency,network,paid_at,granted_at,entitlement_id,membership_id,starts_at,expires_at) values(j.user_id,o.id,v.id,p.id,j.environment,o.catalog_snapshot,o.price_minor,'USDT',p.network,v.created_at,now_n,entitlement_id,m.id,start_n,until_n) returning id into purchase_id;
  if kind_n='monthly_membership' then insert into public.zb_membership_periods6(purchase_id,membership_id,user_id,order_id,business_type,previous_end,granted_at,starts_at,ends_at,days) values(purchase_id,m.id,j.user_id,o.id,business_n,previous_n,now_n,start_n,until_n,30);end if;
  update public.zb_fulfillment_jobs set state='succeeded',error_code=null,completed_at=now_n where id=j.id;
  update public.zb_orders set status='completed',status_changed_at=now_n,updated_at=now_n where id=o.id;
  insert into public.zb_fulfillment_events6(job_id,order_id,event_type,detail) values(j.id,o.id,'succeeded',jsonb_build_object('purchase_id',purchase_id,'entitlement_id',entitlement_id,'membership_id',m.id,'starts_at',start_n,'expires_at',until_n));
  insert into public.zb_audit(action,target,detail) values('fulfillment6_succeeded',o.id::text,jsonb_build_object('job_id',j.id,'purchase_id',purchase_id,'environment',j.environment));
 exception when others then
  failure_n:=case when sqlerrm in ('PAYMENT_EVIDENCE_INVALID','PAYMENT_REQUIRES_REVIEW','ACCOUNT_RESTRICTED','SNAPSHOT_INVALID','MEMBERSHIP_ORDER_WAIT') then sqlerrm else 'FULFILLMENT_TRANSACTION_FAILED' end;
  update public.zb_fulfillment_jobs set state=case when attempts>=8 then 'held' else 'failed' end,error_code=failure_n,next_attempt_at=clock_timestamp()+least(3600,15*power(2,attempts-1))::int*interval '1 second' where id=j.id;
  insert into public.zb_fulfillment_events6(job_id,order_id,event_type,detail) values(j.id,j.order_id,'failed',jsonb_build_object('error_code',failure_n,'attempt',j.attempts));
  return jsonb_build_object('state',case when j.attempts>=8 then 'held' else 'failed' end,'error_code',failure_n);
 end;
 return jsonb_build_object('state','succeeded','purchase_id',purchase_id,'starts_at',start_n,'expires_at',until_n);
end $$;
-- Notifications are their own retryable projection. A notification error never undoes a grant.
create function public.zb_fulfill6_notify(p_user uuid default null) returns int language plpgsql security invoker set search_path='' as $$ declare count_n int;n int;begin
 perform public.zb_fulfill6_require_test();perform set_config('wuxu.fulfill6_write','on',true);
 insert into public.zb_notifications6(user_id,environment,event_key,kind,order_id) select user_id,environment,'purchase:'||id::text,case when snapshot->>'kind'='monthly_membership' then 'membership_'||(select business_type from public.zb_membership_periods6 where purchase_id=p.id) else 'course_granted' end,order_id from public.zb_purchases6 p where (p_user is null or user_id=p_user) on conflict do nothing;get diagnostics count_n=row_count;
 insert into public.zb_notifications6(user_id,environment,event_key,kind,order_id) select user_id,environment,'failed:'||id::text,'authorization_delayed',order_id from public.zb_fulfillment_jobs where state in ('failed','held') and (p_user is null or user_id=p_user) on conflict do nothing;
 insert into public.zb_notifications6(user_id,environment,event_key,kind,order_id) select e.user_id,'isolated_test','membership:'||e.id::text||':'||case when m.paid_through<=clock_timestamp() then 'expired' else 'expiring' end,case when m.paid_through<=clock_timestamp() then 'membership_expired' else 'membership_expiring' end,e.order_id from public.zb_membership_periods6 e join public.zb_memberships m on m.id=e.membership_id where e.revoked_at is null and e.ends_at=m.paid_through and m.paid_through<=clock_timestamp()+interval '3 days' and (p_user is null or e.user_id=p_user) on conflict do nothing;
 return count_n;
end $$;
create function public.zb_fulfill6_batch() returns jsonb language plpgsql security invoker set search_path='' as $$ declare j record;results jsonb:='[]';begin
 perform public.zb_fulfill6_require_test();for j in select id from public.zb_fulfillment_jobs where state in ('queued','failed') and next_attempt_at<=clock_timestamp() order by created_at,id limit 20 loop results:=results||jsonb_build_array(public.zb_fulfill6_process(j.id));end loop;
 begin perform public.zb_fulfill6_notify();exception when others then null;end;
 return jsonb_build_object('results',results);
end $$;
-- No production refund verifier is configured. Only an isolated trusted backend can ingest evidence.
create function public.zb_fulfill6_rights_event(p_order uuid,p_ref text,p_kind text,p_amount bigint,p_basis text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare o public.zb_orders;p public.zb_purchases6;c public.zb_rights_cases6;e public.zb_entitlements;period_n public.zb_membership_periods6;new_end timestamptz;state_n text:='review';begin
 perform public.zb_fulfill6_require_test();
 if p_ref is null or p_kind is null or p_basis is null or p_amount is null or p_ref !~ '^TEST_[A-Za-z0-9:_-]{1,120}$' or p_basis<>'isolated_verified_evidence' or p_kind not in ('full_refund','partial_refund','excess_refund','rights_revocation') or p_amount<=0 then raise exception 'INVALID_RIGHTS_EVIDENCE';end if;
 select * into o from public.zb_orders where id=p_order;if not found then raise exception 'ORDER_NOT_FOUND';end if;
 perform pg_advisory_xact_lock(hashtextextended('fulfill6:'||o.user_id::text,0));select * into o from public.zb_orders where id=p_order for update;
 select * into c from public.zb_rights_cases6 where external_ref=p_ref;
 if found then if c.order_id<>p_order or c.kind<>p_kind or c.refund_atomic<>p_amount then raise exception 'IDEMPOTENCY_CONFLICT';end if;return jsonb_build_object('state',c.state,'reused',true);end if;
 perform set_config('wuxu.fulfill6_write','on',true);select * into p from public.zb_purchases6 where order_id=o.id for update;
 if p_kind='excess_refund' then
  if not exists(select 1 from public.zb_payment_requests where order_id=o.id and confirmed_atomic-expected_atomic>=p_amount) then raise exception 'INVALID_RIGHTS_EVIDENCE';end if;state_n:='recorded';
 elsif p.id is not null and p.state='active' and p_amount=p.amount_atomic and p_kind in ('full_refund','rights_revocation') then
  select * into e from public.zb_entitlements where id=p.entitlement_id for update;
  if p.snapshot->>'kind'<>'monthly_membership' then state_n:='applied';
  else
   select * into period_n from public.zb_membership_periods6 where purchase_id=p.id for update;
   -- Only an entirely unused final future period is unambiguous. Used/middle/partial periods remain review.
   if period_n.starts_at>clock_timestamp() and not exists(select 1 from public.zb_membership_periods6 where membership_id=period_n.membership_id and revoked_at is null and ends_at>period_n.ends_at) then
    update public.zb_membership_periods6 set revoked_at=clock_timestamp() where id=period_n.id;
    select max(ends_at) into new_end from public.zb_membership_periods6 where membership_id=period_n.membership_id and revoked_at is null;
    update public.zb_memberships set paid_through=coalesce(new_end,period_n.starts_at),updated_at=clock_timestamp() where id=period_n.membership_id;state_n:='applied';
   end if;
  end if;
  if state_n='applied' then
   update public.zb_entitlements set revoked_at=clock_timestamp(),revocation_reason='Verified isolated rights event '||p_ref,updated_at=clock_timestamp() where id=e.id;
   update public.zb_purchases6 set state=case when p_kind='full_refund' then 'refunded' else 'revoked' end,refund_state=case when p_kind='full_refund' then 'full' else 'none' end where id=p.id;
  end if;
 end if;
 insert into public.zb_rights_cases6(order_id,environment,external_ref,kind,basis,verified,refund_atomic,state,processed_at) values(o.id,'isolated_test',p_ref,p_kind,p_basis,true,p_amount,state_n,case when state_n<>'review' then clock_timestamp() end) returning * into c;
 if state_n='review' and p.id is not null then update public.zb_purchases6 set refund_state='review' where id=p.id;end if;
 insert into public.zb_fulfillment_events6(order_id,event_type,detail) values(o.id,'rights_'||state_n,jsonb_build_object('case_id',c.id,'kind',p_kind));
 insert into public.zb_notifications6(user_id,environment,event_key,kind,order_id) values(o.user_id,'isolated_test','rights:'||c.id::text,'rights_'||state_n,o.id) on conflict do nothing;
 return jsonb_build_object('state',state_n,'case_id',c.id);
end $$;
create function public.zb_fulfill6_payment_risk() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if old.state='confirmed' and new.state<>'confirmed' and exists(select 1 from public.zb_purchases6 where request_id=new.id) then
  perform public.zb_fulfill6_require_test();perform set_config('wuxu.fulfill6_write','on',true);
  insert into public.zb_rights_cases6(order_id,environment,external_ref,kind,basis) values(new.order_id,new.environment,'payment-risk:'||new.id::text,'payment_risk','provider_or_chain_revalidation') on conflict do nothing;
 end if;return new;
end $$;
create trigger zb_fulfill6_payment_risk after update on public.zb_payment_requests for each row execute function public.zb_fulfill6_payment_risk();
-- Reuse second-stage access checks: an active traced purchase is a valid commercial source.
do $$ declare name_n text;definition text;begin
 foreach name_n in array array['zb_has_entitlement','zb_access_status','zb_access_command','zb_commerce_before_access2','zb_order4_command'] loop
  select pg_get_functiondef(oid) into definition from pg_proc where pronamespace='public'::regnamespace and proname=name_n;
  if name_n='zb_order4_command' then
   definition:=replace(definition,'''all'',''pending'',''cancelled'',''expired''','''all'',''pending'',''cancelled'',''expired'',''completed'',''refunded'',''rights_revoked'',''payment_received'',''payment_review''');
   definition:=replace(definition,'exists(select 1 from public.zb_orders own where own.id=e.order_id and own.user_id=p_actor and own.status=''paid'')','public.zb_fulfill6_purchase_valid(e.order_id,p_actor)');
   -- Completed memberships may renew. Unfulfilled confirmed orders still block repayment.
   definition:=replace(definition,'where paid_order.user_id=p_actor and paid_product.catalog_sku=p_data->>''sku''','where paid_order.user_id=p_actor and paid_product.catalog_sku=p_data->>''sku'' and not exists(select 1 from public.zb_purchases6 done where done.order_id=paid_order.id)');
  else
   if name_n='zb_access_command' then definition:=replace(definition,'''remaining_seconds'',case','''purchase_valid'',public.zb_fulfill6_purchase_valid(e.order_id,p_actor),''remaining_seconds'',case');end if;
   definition:=replace(definition,'exists(select 1 from public.zb_orders o'||chr(10)||' where o.id=e.order_id and o.user_id=p_user and o.status=''paid'')','public.zb_fulfill6_purchase_valid(e.order_id,p_user)');
   definition:=replace(definition,'exists(select 1 from public.zb_orders o where o.id=e.order_id and o.user_id=p_user and status=''paid'')','public.zb_fulfill6_purchase_valid(e.order_id,p_user)');
   definition:=replace(definition,'exists(select 1 from public.zb_orders o where o.id=e.order_id and o.user_id=p_actor and status=''paid'')','public.zb_fulfill6_purchase_valid(e.order_id,p_actor)');
   definition:=replace(definition,'''all'',''pending'',''cancelled'',''expired''','''all'',''pending'',''cancelled'',''expired'',''completed'',''refunded'',''rights_revoked'',''payment_received'',''payment_review''');
   definition:=replace(definition,'exists(select 1 from public.zb_orders own_order where own_order.id=x.order_id and own_order.user_id=p_actor and own_order.status=''paid'')','public.zb_fulfill6_purchase_valid(x.order_id,p_actor)');
  end if;execute definition;
 end loop;
end $$;
-- Extend only completion. Legacy payment fields, price snapshots and the original 30-minute deadline stay immutable.
alter table public.zb_orders drop constraint zb_orders_status_check;
alter table public.zb_orders add constraint zb_orders_status_check check(status in ('pending','paid','cancelled','closed','refunded','expired','completed'));
do $$ declare def text;begin
 select pg_get_constraintdef(oid) into def from pg_constraint where conrelid='public.zb_orders'::regclass and conname='zb_orders_stage4_boundary';
 alter table public.zb_orders drop constraint zb_orders_stage4_boundary;
 execute 'alter table public.zb_orders add constraint zb_orders_stage4_boundary check (('||substring(def from 8 for length(def)-8)||') OR (order_system_version=4 AND status=''completed'' AND currency=''USDT'' AND catalog_snapshot->>''amount_atomic''=price_minor::text AND catalog_snapshot->''scope''=scope AND expires_at=created_at+interval ''30 minutes'' AND payment_provider is null AND payment_reference is null AND NOT settlement_verified AND confirmed_at is null AND refunded_at is null))';
end $$;
do $$ declare def text;begin
 select pg_get_functiondef('public.zb_order4_guard()'::regprocedure) into def;
 def:=replace(def,'begin'||chr(10),'begin'||chr(10)||' if tg_op=''UPDATE'' and old.order_system_version=4 and new.status=''completed'' then
  perform public.zb_fulfill6_require_test();
  if current_setting(''wuxu.fulfill6_write'',true) is distinct from ''on'' or old.status<>''pending'' or (to_jsonb(new)-array[''status'',''updated_at'',''status_changed_at'']) is distinct from (to_jsonb(old)-array[''status'',''updated_at'',''status_changed_at'']) or not exists(select 1 from public.zb_purchases6 p join public.zb_fulfillment_jobs j on j.order_id=p.order_id where p.order_id=old.id and p.user_id=old.user_id and p.state=''active'' and j.state=''succeeded'') then raise exception ''ORDER_COMPLETION_FORBIDDEN'';end if;return new;end if;'||chr(10));execute def;
 select pg_get_functiondef('public.zb_payment5_order_guard()'::regprocedure) into def;
 def:=replace(def,'begin'||chr(10),'begin'||chr(10)||' if new.status=''completed'' and current_setting(''wuxu.fulfill6_write'',true)=''on'' and exists(select 1 from public.zb_purchases6 where order_id=old.id and state=''active'') then perform public.zb_fulfill6_require_test();return new;end if;'||chr(10));execute def;
 select pg_get_functiondef('public.zb_order4_event()'::regprocedure) into def;
 def:=replace(def,'begin'||chr(10),'begin'||chr(10)||' if tg_op=''UPDATE'' and new.status=''completed'' then return new;end if;'||chr(10));execute def;
end $$;
-- Keep existing SQL function identity; dependent order handlers now get a consistent business projection.
do $$ declare d text;begin select pg_get_functiondef('public.zb_order4_view(public.zb_orders)'::regprocedure) into d;execute replace(d,'FUNCTION public.zb_order4_view(','FUNCTION public.zb_order4_view_before_fulfill6(');end $$;
create or replace function public.zb_order4_view(o public.zb_orders) returns jsonb language sql stable security invoker set search_path='' as $$
 select public.zb_order4_view_before_fulfill6(o)||coalesce((select jsonb_build_object('status',case when p.state='refunded' then 'refunded' when p.state='revoked' then 'rights_revoked' when exists(select 1 from public.zb_rights_cases6 c where c.order_id=o.id and c.state='review') then 'payment_review' else 'completed' end,'fulfillment_status','succeeded','purchase_id',p.id,'can_cancel',false) from public.zb_purchases6 p where p.order_id=o.id),'{}')||coalesce((select jsonb_build_object('fulfillment_status',j.state,'fulfillment_error',j.error_code) from public.zb_fulfillment_jobs j where j.order_id=o.id),'{}');
$$;
-- Rebind SQL/plpgsql references after preserving the baseline under a new name.
do $$ declare definition text;begin select pg_get_functiondef('public.zb_order4_command(uuid,uuid,text,jsonb)'::regprocedure) into definition;execute definition;end $$;
create function public.zb_fulfill6_command(p_actor uuid,p_session uuid,p_action text,p_data jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$
declare is_admin boolean;allowed text[];j public.zb_fulfillment_jobs;result jsonb;cfg jsonb;members jsonb;begin
 perform public.zb_auth_session(p_actor,p_session,'check',false);
 select role='admin' into is_admin from public.zb_profiles where id=p_actor and status='active';
 allowed:=case p_action when 'summary' then array[]::text[] when 'purchases' then array['offset'] when 'notifications' then array['offset'] when 'notification_read' then array['id'] when 'result' then array['number'] when 'admin_jobs' then array['number','user_id','offset'] when 'admin_get' then array['id'] when 'admin_retry' then array['id','reason'] when 'admin_note' then array['case_id','note'] else null end;
 if allowed is null or jsonb_typeof(p_data) is distinct from 'object' or exists(select 1 from jsonb_object_keys(p_data) k where not k=any(allowed)) then raise exception 'INVALID_FULFILLMENT_REQUEST';end if;
 if p_action like 'admin_%' and not coalesce(is_admin,false) then raise exception 'ADMIN_REQUIRED';end if;
 if p_data ? 'offset' and coalesce(p_data->>'offset','') !~ '^\d{1,6}$' then raise exception 'INVALID_FULFILLMENT_REQUEST';end if;
 select value into cfg from public.zb_settings where key='fulfillment_stage6';
 if p_action='summary' then
  select jsonb_build_object('first_started_at',min(granted_at),'paid_through',max(ends_at) filter(where revoked_at is null),'server_time',clock_timestamp(),'active',coalesce(bool_or(starts_at<=clock_timestamp() and ends_at>clock_timestamp() and revoked_at is null),false),'renewal_preview_end',greatest(clock_timestamp(),coalesce(max(ends_at) filter(where revoked_at is null),clock_timestamp()))+interval '30 days') into members from public.zb_membership_periods6 where user_id=p_actor;
  return jsonb_build_object('mode',cfg->>'mode','server_time',clock_timestamp(),'membership',members,'history',coalesce((select jsonb_agg(v) from (select jsonb_build_object('order_number',o.order_number,'business_type',h.business_type,'previous_end',h.previous_end,'granted_at',h.granted_at,'starts_at',h.starts_at,'ends_at',h.ends_at,'days',h.days,'revoked_at',h.revoked_at,'amount_atomic',p.amount_atomic::text,'environment',p.environment) v from public.zb_membership_periods6 h join public.zb_purchases6 p on p.id=h.purchase_id join public.zb_orders o on o.id=h.order_id where h.user_id=p_actor order by h.granted_at desc limit 50)t),'[]'),'production_checkout_enabled',false,'email_configured',false);
 end if;
 if p_action='purchases' then
  select coalesce(jsonb_agg(v),'[]') into result from (select jsonb_build_object('id',p.id,'number',o.order_number,'snapshot',p.snapshot,'amount_atomic',p.amount_atomic::text,'currency',p.currency,'network',p.network,'paid_at',p.paid_at,'granted_at',p.granted_at,'starts_at',p.starts_at,'expires_at',p.expires_at,'state',p.state,'refund_state',p.refund_state,'environment',p.environment) v from public.zb_purchases6 p join public.zb_orders o on o.id=p.order_id where p.user_id=p_actor order by p.created_at desc limit 50 offset coalesce((p_data->>'offset')::int,0))t;return jsonb_build_object('purchases',result,'limit',50);
 end if;
 if p_action='notifications' then return jsonb_build_object('notifications',coalesce((select jsonb_agg(v) from (select jsonb_build_object('id',n.id,'kind',n.kind,'created_at',n.created_at,'read_at',n.read_at,'number',o.order_number,'environment',n.environment) v from public.zb_notifications6 n left join public.zb_orders o on o.id=n.order_id where n.user_id=p_actor order by n.created_at desc limit 50 offset coalesce((p_data->>'offset')::int,0))t),'[]'));end if;
 if p_action='notification_read' then
  perform public.zb_fulfill6_require_test();perform set_config('wuxu.fulfill6_write','on',true);
  update public.zb_notifications6 set read_at=coalesce(read_at,clock_timestamp()) where id=(p_data->>'id')::uuid and user_id=p_actor;if not found then raise exception 'FULFILLMENT_NOT_FOUND';end if;return '{"ok":true}';
 end if;
 if p_action='result' then
  if not exists(select 1 from public.zb_orders where order_number=p_data->>'number' and user_id=p_actor) then raise exception 'ORDER_NOT_FOUND';end if;
  select public.zb_order4_view(o)||jsonb_build_object('server_time',clock_timestamp(),'environment',coalesce((select environment from public.zb_purchases6 where order_id=o.id),'live')) into result from public.zb_orders o where order_number=p_data->>'number' and user_id=p_actor;return jsonb_build_object('order',result);
 end if;
 if p_action='admin_jobs' then
  select coalesce(jsonb_agg(v),'[]') into result from (select to_jsonb(j)||jsonb_build_object('number',o.order_number) v from public.zb_fulfillment_jobs j join public.zb_orders o on o.id=j.order_id where (not p_data ? 'number' or o.order_number=p_data->>'number') and (not p_data ? 'user_id' or j.user_id=(p_data->>'user_id')::uuid) order by j.created_at,j.id limit 50 offset coalesce((p_data->>'offset')::int,0))t;return jsonb_build_object('jobs',result,'processing_enabled',cfg->>'mode'='isolated_test');
 end if;
 if p_action='admin_note' then
  if coalesce(length(trim(p_data->>'note')),0) not between 3 and 500 then raise exception 'REASON_REQUIRED';end if;
  perform public.zb_fulfill6_require_test();perform set_config('wuxu.fulfill6_write','on',true);update public.zb_rights_cases6 set note=trim(p_data->>'note'),reviewed_by=p_actor where id=(p_data->>'case_id')::uuid;if not found then raise exception 'FULFILLMENT_NOT_FOUND';end if;
  insert into public.zb_fulfillment_events6(event_type,actor,detail) values('admin_note',p_actor,jsonb_build_object('case_id',p_data->>'case_id'));return '{"ok":true}';
 end if;
 select * into j from public.zb_fulfillment_jobs where id=(p_data->>'id')::uuid;if not found then raise exception 'FULFILLMENT_NOT_FOUND';end if;
 if p_action='admin_retry' then
  perform public.zb_fulfill6_require_test();if coalesce(length(trim(p_data->>'reason')),0) not between 3 and 300 then raise exception 'REASON_REQUIRED';end if;
  perform set_config('wuxu.fulfill6_write','on',true);
  if j.state<>'succeeded' then update public.zb_fulfillment_jobs set state='queued',attempts=0,next_attempt_at=clock_timestamp() where id=j.id;end if;
  insert into public.zb_fulfillment_events6(job_id,order_id,event_type,actor,detail) values(j.id,j.order_id,'admin_retry',p_actor,jsonb_build_object('reason',trim(p_data->>'reason')));return jsonb_build_object('queued',j.state<>'succeeded');
 end if;
 return jsonb_build_object('job',to_jsonb(j),'purchase',(select to_jsonb(p) from public.zb_purchases6 p where order_id=j.order_id),'history',coalesce((select jsonb_agg(to_jsonb(x) order by created_at) from public.zb_fulfillment_events6 x where job_id=j.id or order_id=j.order_id),'[]'),'rights_cases',coalesce((select jsonb_agg(to_jsonb(c) order by created_at) from public.zb_rights_cases6 c where c.order_id=j.order_id),'[]'),'membership_history',coalesce((select jsonb_agg(to_jsonb(m) order by granted_at) from public.zb_membership_periods6 m where m.user_id=j.user_id),'[]'));
end $$;
create function public.zb_fulfill6_due() returns jsonb language plpgsql security invoker set search_path='' as $$ begin
 perform public.zb_fulfill6_require_test();return coalesce((select jsonb_agg(v) from (select jsonb_build_object('id',j.id,'request_id',e.request_id) v from public.zb_fulfillment_jobs j join public.zb_payment_verified_events e on e.id=j.event_id where j.state in ('queued','failed') and j.next_attempt_at<=clock_timestamp() order by e.created_at,e.id limit 20)t),'[]');
end $$;
create function public.zb_fulfill6_recheck_failed(p_job uuid) returns jsonb language plpgsql security invoker set search_path='' as $$ declare j public.zb_fulfillment_jobs;begin
 perform public.zb_fulfill6_require_test();select * into j from public.zb_fulfillment_jobs where id=p_job;if not found then raise exception 'FULFILLMENT_NOT_FOUND';end if;
 perform pg_advisory_xact_lock(hashtextextended('fulfill6:'||j.user_id::text,0));select * into j from public.zb_fulfillment_jobs where id=p_job for update;
 if j.state='succeeded' then return jsonb_build_object('state','succeeded','reused',true);end if;
 if j.state='held' or j.next_attempt_at>clock_timestamp() then return jsonb_build_object('state',j.state,'deferred',true);end if;
 perform set_config('wuxu.fulfill6_write','on',true);update public.zb_fulfillment_jobs set state=case when attempts+1>=8 then 'held' else 'failed' end,attempts=least(8,attempts+1),error_code='PAYMENT_REVALIDATION_FAILED',last_attempt_at=clock_timestamp(),next_attempt_at=clock_timestamp()+least(3600,15*power(2,attempts))::int*interval '1 second' where id=j.id;
 insert into public.zb_fulfillment_events6(job_id,order_id,event_type,detail) values(j.id,j.order_id,'failed','{"error_code":"PAYMENT_REVALIDATION_FAILED"}');return '{"state":"failed","error_code":"PAYMENT_REVALIDATION_FAILED"}';
end $$;

-- Backend-only tables. No browser role receives direct read/write or worker invocation.
do $$ declare t text;p record;begin
 foreach t in array array['zb_fulfillment_jobs','zb_purchases6','zb_membership_periods6','zb_fulfillment_events6','zb_rights_cases6','zb_notifications6'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
  execute format('grant select,insert,update on public.%I to service_role',t);
  execute format('create trigger fulfillment6_controlled_write before insert or update or delete on public.%I for each row execute function public.zb_fulfill6_guard()',t);
 end loop;
 revoke update on public.zb_fulfillment_events6 from service_role;
 for p in select oid::regprocedure signature from pg_proc where pronamespace='public'::regnamespace and (proname like 'zb_fulfill6_%' or proname='zb_order4_view_before_fulfill6') loop execute format('revoke all on function %s from public,anon,authenticated',p.signature);execute format('grant execute on function %s to service_role',p.signature);end loop;
end $$;
commit;
