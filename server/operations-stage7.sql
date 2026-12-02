-- Stage 7: incremental operations console; no payment activation or funds movement.
begin;
insert into public.zb_release_snapshots(release_key,content) values('before-operations7-20261202',jsonb_build_object('profiles_hash',(select md5(coalesce(string_agg(to_jsonb(t)::text,'' order by id),'')) from public.zb_profiles t),'products_hash',(select md5(coalesce(string_agg(to_jsonb(t)::text,'' order by id),'')) from public.zb_products t),'settings',(select jsonb_object_agg(key,value) from public.zb_settings where key in ('orders_stage4','payments_stage5','fulfillment_stage6')),'functions',(select jsonb_object_agg(p.oid::regprocedure::text,pg_get_functiondef(p.oid)) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('zb_command','zb_order4_command','zb_payment5_command','zb_fulfill6_command'))));
insert into public.zb_settings(key,value) values('operations_stage7','{"version":7,"mode":"read_only","audit_retention_days":365,"export_limit":500}') on conflict do nothing;
create table public.zb_ops7_permissions(user_id uuid not null references public.zb_profiles(id),capability text not null check(capability in ('users','internal','courses','catalog','finance','rights','refunds','reports','notifications','audit','security','export_pii')),primary key(user_id,capability));
insert into public.zb_ops7_permissions select id,c from public.zb_profiles cross join unnest(array['users','internal','courses','catalog','finance','rights','refunds','reports','notifications','audit','security','export_pii']) c where role='admin' and status='active';
create table public.zb_ops7_audit(id uuid primary key default gen_random_uuid(),actor uuid not null references public.zb_profiles(id),session_id uuid not null,request_id uuid not null,action text not null,target text,reason text not null,before_state jsonb,after_state jsonb,result text not null,created_at timestamptz not null default clock_timestamp(),unique(actor,request_id));
create index zb_ops7_audit_time on public.zb_ops7_audit(created_at desc,id);
create table public.zb_ops7_prices(id uuid primary key default gen_random_uuid(),product_id uuid not null references public.zb_products(id),old_atomic bigint not null,new_atomic bigint not null,version int not null,actor uuid not null references public.zb_profiles(id),reason text not null,created_at timestamptz not null default clock_timestamp());
create table public.zb_ops7_notes(id uuid primary key default gen_random_uuid(),module text not null,target text not null,note text not null check(length(note) between 3 and 1000),actor uuid not null references public.zb_profiles(id),created_at timestamptz not null default clock_timestamp());
create index zb_ops7_notes_target on public.zb_ops7_notes(module,target,created_at desc);
create table public.zb_ops7_refunds(id uuid primary key default gen_random_uuid(),order_id uuid not null references public.zb_orders(id),amount_atomic bigint not null check(amount_atomic>0),kind text not null check(kind in ('full','partial','excess')),reason text not null,state text not null default 'pending' check(state in ('pending','reviewing','approved','rejected','awaiting_execution')),actor uuid not null references public.zb_profiles(id),reviewed_by uuid references public.zb_profiles(id),reviewed_at timestamptz,created_at timestamptz not null default clock_timestamp());
create table public.zb_ops7_announcements(id uuid primary key default gen_random_uuid(),title text not null check(length(title) between 1 and 100),body text not null check(length(body) between 1 and 2000),audience text not null check(audience in ('all','members','internal')),published boolean not null default false,actor uuid not null references public.zb_profiles(id),created_at timestamptz not null default clock_timestamp());
create table public.zb_ops7_drafts(id uuid primary key default gen_random_uuid(),course_id int references public.zb_courses(id),series_id text not null check(series_id in ('foundations','fund-management','valuation-modeling','global-macro','personal-wealth')),lesson int not null check(lesson between 1 and 40),title text not null check(length(title) between 1 and 120),description text not null check(length(description)<=2000),actor uuid not null references public.zb_profiles(id),created_at timestamptz not null default clock_timestamp());
create function public.zb_ops7_history_guard() returns trigger language plpgsql security invoker set search_path='' as $$ begin raise exception 'OPERATIONS_HISTORY_IMMUTABLE';end $$;
create trigger zb_ops7_audit_immutable before update or delete on public.zb_ops7_audit for each row execute function public.zb_ops7_history_guard();
create trigger zb_ops7_prices_immutable before update or delete on public.zb_ops7_prices for each row execute function public.zb_ops7_history_guard();
create trigger zb_ops7_notes_immutable before update or delete on public.zb_ops7_notes for each row execute function public.zb_ops7_history_guard();
create function public.zb_ops7_last_admin() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if old.role='admin' and old.status='active' and (tg_op='DELETE' or new.role<>'admin' or new.status<>'active') then
  perform pg_advisory_xact_lock(hashtextextended('ops7:administrators',0));
  if not exists(select 1 from public.zb_profiles p join public.zb_ops7_permissions a on a.user_id=p.id and a.capability='security' where p.id<>old.id and p.role='admin' and p.status='active') then raise exception 'KEEP_LAST_ADMIN';end if;
 end if;if tg_op='DELETE' then return old;end if;return new;end $$;
create trigger zb_ops7_last_admin before update or delete on public.zb_profiles for each row execute function public.zb_ops7_last_admin();
create function public.zb_ops7_authorize(p_actor uuid,p_session uuid,p_cap text) returns void language plpgsql security invoker set search_path='' as $$ begin
 perform public.zb_auth_session(p_actor,p_session,'check',false);
 perform 1 from public.zb_profiles where id=p_actor and role='admin' and status='active' for share;if not found then raise exception 'ADMIN_REQUIRED';end if;
 if not exists(select 1 from public.zb_ops7_permissions where user_id=p_actor and capability=p_cap) then raise exception 'CAPABILITY_REQUIRED';end if;
end $$;
create function public.zb_ops7_source(p_module text) returns text language plpgsql security invoker set search_path='' as $$ begin
 return case p_module
 when 'users' then $q$select u.id,u.email,u.display_name,u.role,u.status,u.internal_account,u.email_state,u.created_at,u.last_login_at,exists(select 1 from public.zb_purchases6 p where p.user_id=u.id and p.environment='live') commercial_user,case when exists(select 1 from public.zb_membership_periods6 m join public.zb_purchases6 p on p.id=m.purchase_id and p.environment='live' where m.user_id=u.id and m.revoked_at is null and m.starts_at<=clock_timestamp() and m.ends_at>clock_timestamp()) then 'active' when exists(select 1 from public.zb_membership_periods6 m join public.zb_purchases6 p on p.id=m.purchase_id and p.environment='live' where m.user_id=u.id and m.ends_at<=clock_timestamp()) then 'expired' else 'none' end membership_status from public.zb_profiles u$q$
 when 'internal' then $q$select id,email,display_name,status,internal_account,created_at from public.zb_profiles where internal_account$q$
 when 'courses' then $q$select x->>'id' id,x->>'name' name,(x->>'planned_lessons')::int planned_lessons,(x->>'flagship')::boolean flagship,(select count(*) from public.zb_courses c where coalesce(c.payload->>'series','foundations')=x->>'id' and c.published) published_lessons from public.zb_settings s cross join jsonb_array_elements(s.value->'series') x where s.key='pricing_catalog_v1'$q$
 when 'lessons' then $q$select id,title,published,revision,updated_at created_at,coalesce(payload->>'series','foundations') series_id,coalesce(payload->>'lesson',id::text) lesson,coalesce(payload->>'description','') description,jsonb_array_length(coalesce(payload->'sections','[]')) units,jsonb_array_length(coalesce(payload->'quiz','[]')) questions from public.zb_courses$q$
 when 'products' then $q$select id,name,description,catalog_sku sku,catalog_kind kind,catalog_series_id series_id,catalog_course_id course_id,price_minor::text amount_atomic,unit_price_minor::text unit_atomic,currency,catalog_enabled enabled,revision,membership_days,created_at,updated_at from public.zb_products where catalog_sku is not null$q$
 when 'prices' then $q$select id,product_id,old_atomic::text old_atomic,new_atomic::text new_atomic,version,actor,reason,created_at from public.zb_ops7_prices$q$
 when 'memberships' then $q$select m.id,m.user_id,m.product_name,m.billing_anchor starts_at,m.paid_through expires_at,case when m.paid_through>clock_timestamp() then 'active' else 'expired' end status,m.created_at from public.zb_memberships m where m.fulfillment_version=6 and exists(select 1 from public.zb_purchases6 p where p.membership_id=m.id and p.environment='live')$q$
 when 'periods' then $q$select t.* from public.zb_membership_periods6 t join public.zb_purchases6 p on p.id=t.purchase_id where p.environment='live'$q$
 when 'orders' then $q$select o.id,o.user_id,o.order_number,o.product_name,o.catalog_snapshot,o.price_minor::text amount_atomic,o.currency,case when o.status='pending' and o.expires_at<=clock_timestamp() then 'expired' else o.status end status,o.created_at,o.expires_at,o.cancellation_reason from public.zb_orders o where o.order_system_version=4 and o.order_source='web' and not exists(select 1 from public.zb_payment_requests p where p.order_id=o.id and p.environment<>'live')$q$
 when 'payments' then $q$select id,order_id,user_id,provider,provider_payment_id,network,expected_atomic::text amount_atomic,confirmed_atomic::text confirmed_atomic,merchant_fee_atomic::text fee_atomic,settlement_net_atomic::text settlement_atomic,state status,recipient_address,created_at,expires_at,verified_at from public.zb_payment_requests where environment='live'$q$
 when 'chain' then $q$select id,request_id,network,tx_hash,event_index,token_contract,recipient_address,amount_atomic::text amount_atomic,block_number::text block_number,block_time,finalized,canonical,finality,first_seen_at created_at from public.zb_token_transfers where environment='live'$q$
 when 'exceptions' then $q$select id,order_id,request_id,kind,expected_atomic::text amount_atomic,actual_atomic::text actual_atomic,difference_atomic::text difference_atomic,state status,created_at from public.zb_payment_exceptions where environment='live'$q$
 when 'rights' then $q$select id,user_id,source,scope,access_kind,order_id,starts_at,expires_at,revoked_at,created_at from public.zb_entitlements where source in ('internal','manual') or exists(select 1 from public.zb_purchases6 p where p.entitlement_id=zb_entitlements.id and p.environment='live')$q$
 when 'jobs' then $q$select id,user_id,order_id,state status,attempts,next_attempt_at,last_attempt_at,error_code,created_at from public.zb_fulfillment_jobs where environment='live'$q$
 when 'purchases' then $q$select id,user_id,order_id,snapshot,amount_atomic::text amount_atomic,currency,network,paid_at,granted_at,state status,refund_state,starts_at,expires_at,created_at from public.zb_purchases6 where environment='live'$q$
 when 'refunds' then $q$select r.id,r.order_id,r.amount_atomic::text amount_atomic,r.kind,r.reason,r.state status,r.actor,r.reviewed_by,r.reviewed_at,r.created_at from public.zb_ops7_refunds r where exists(select 1 from public.zb_payment_requests p where p.order_id=r.order_id and p.environment='live')$q$
 when 'rights_cases' then $q$select id,order_id,kind,basis,verified,refund_atomic::text refund_atomic,state status,note,reviewed_by,created_at,processed_at from public.zb_rights_cases6 where environment='live'$q$
 when 'notifications' then $q$select id,title,body,audience,published,actor,created_at from public.zb_ops7_announcements$q$
 when 'notices' then $q$select id,user_id,kind,order_id,created_at,read_at from public.zb_notifications6 where environment='live'$q$
 when 'notes' then $q$select id,module,target,note,actor,created_at from public.zb_ops7_notes$q$
 when 'audit' then $q$select id,actor,action,target,reason,before_state,after_state,result,created_at,request_id from public.zb_ops7_audit$q$
 when 'login_logs' then $q$select id,user_id,event,success,browser,device,reason,created_at from public.zb_login_logs$q$
 when 'callbacks' then $q$select id,request_id,provider,event_key,signature_valid,state status,received_at created_at from public.zb_payment_callbacks where environment='live'$q$
 when 'drafts' then $q$select * from public.zb_ops7_drafts$q$
 when 'permissions' then $q$select p.user_id,p.capability,u.email,u.status,u.role from public.zb_ops7_permissions p join public.zb_profiles u on u.id=p.user_id$q$
 else null end;end $$;
create function public.zb_ops7_cap(p_module text) returns text language sql immutable security invoker set search_path='' as $$ select case p_module
 when 'users' then 'users'
 when 'internal' then 'internal'
 when 'courses' then 'courses'
 when 'lessons' then 'courses'
 when 'products' then 'catalog'
 when 'prices' then 'catalog'
 when 'memberships' then 'rights'
 when 'periods' then 'rights'
 when 'orders' then 'finance'
 when 'payments' then 'finance'
 when 'chain' then 'finance'
 when 'exceptions' then 'finance'
 when 'rights' then 'rights'
 when 'jobs' then 'rights'
 when 'purchases' then 'finance'
 when 'refunds' then 'refunds'
 when 'rights_cases' then 'rights'
 when 'notifications' then 'notifications'
 when 'notices' then 'notifications'
 when 'notes' then 'audit'
 when 'audit' then 'audit'
 when 'login_logs' then 'audit'
 when 'callbacks' then 'finance'
 when 'drafts' then 'courses'
 when 'permissions' then 'security'
 else null end $$;

create index if not exists zb_ops7_purchases_paid on public.zb_purchases6(paid_at) where environment='live';
create index if not exists zb_ops7_payments_verified on public.zb_payment_requests(verified_at) where environment='live';
create index if not exists zb_ops7_profiles_created on public.zb_profiles(created_at,id);
create index if not exists zb_ops7_periods_granted on public.zb_membership_periods6(granted_at);
create index if not exists zb_ops7_periods_end on public.zb_membership_periods6(ends_at,user_id);
create function public.zb_ops7_statistics(p_start timestamptz,p_end timestamptz) returns jsonb language sql stable security invoker set search_path='' as $$
 with sales as (select * from public.zb_purchases6 where environment='live' and paid_at>=p_start and paid_at<p_end),
 payments as (select * from public.zb_payment_requests where environment='live' and verified_at>=p_start and verified_at<p_end),
 refunds as (select r.* from public.zb_rights_cases6 r where r.environment='live' and r.verified and r.kind in ('full_refund','partial_refund') and r.state='applied' and r.processed_at>=p_start and r.processed_at<p_end),
 totals as (select (select coalesce(sum(amount_atomic),0) from sales) gross,(select coalesce(sum(refund_atomic),0) from refunds) refunds,(select case when count(*)>0 and count(merchant_fee_atomic)=count(*) then sum(merchant_fee_atomic) end from payments) fees)
 select jsonb_build_object('start',p_start,'end',p_end,'timezone','UTC','currency','USDT','scale',6,
 'users',jsonb_build_object('total',(select count(*) from public.zb_profiles),'new',(select count(*) from public.zb_profiles where created_at>=p_start and created_at<p_end),'verified',(select count(*) from public.zb_profiles where email_state='verified'),'internal',(select count(*) from public.zb_profiles where internal_account),'paid',(select count(distinct user_id) from public.zb_purchases6 where environment='live')),
 'courses',jsonb_build_object('systems',(select jsonb_array_length(value->'series') from public.zb_settings where key='pricing_catalog_v1'),'planned',(select sum((x->>'planned_lessons')::int) from public.zb_settings s cross join jsonb_array_elements(s.value->'series') x where s.key='pricing_catalog_v1'),'published',(select count(*) from public.zb_courses where published),'free',(select count(*) from public.zb_courses where published and (coalesce(payload->>'series','foundations')='foundations' or payload->>'lesson'='1')),'free_foundations',(select count(*) from public.zb_courses where published and coalesce(payload->>'series','foundations')='foundations'),'previews',(select count(*) from public.zb_courses where published and coalesce(payload->>'series','foundations')<>'foundations' and payload->>'lesson'='1'),'paid_published',(select count(*) from public.zb_courses where published and coalesce(payload->>'series','foundations')<>'foundations' and payload->>'lesson'<>'1'),'pending_planned',(select sum((x->>'planned_lessons')::int) from public.zb_settings s cross join jsonb_array_elements(s.value->'series') x where s.key='pricing_catalog_v1')-(select count(*) from public.zb_courses where published),'enabled_products',(select count(*) from public.zb_products where catalog_enabled)),
 'memberships',jsonb_build_object('active',(select count(distinct m.user_id) from public.zb_memberships m where m.fulfillment_version=6 and m.paid_through>clock_timestamp() and exists(select 1 from public.zb_purchases6 p where p.membership_id=m.id and p.environment='live')),'expiring_7d',(select count(*) from public.zb_memberships m where m.fulfillment_version=6 and m.paid_through between clock_timestamp() and clock_timestamp()+interval '7 days' and exists(select 1 from public.zb_purchases6 p where p.membership_id=m.id and p.environment='live')),'expired',(select count(*) from public.zb_memberships m where m.fulfillment_version=6 and m.paid_through<=clock_timestamp() and exists(select 1 from public.zb_purchases6 p where p.membership_id=m.id and p.environment='live')),'period_types',(select coalesce(jsonb_object_agg(b,n),'{}') from (select business_type b,count(*) n from public.zb_membership_periods6 m join public.zb_purchases6 p on p.id=m.purchase_id and p.environment='live' where m.granted_at>=p_start and m.granted_at<p_end group by business_type) x)),
 'money',jsonb_build_object('sales_atomic',gross::text,'refunds_atomic',refunds::text,'fees_atomic',fees::text,'net_atomic',case when fees is not null then (gross-refunds-fees)::text end,'accounting_revenue',null,'profit',null,'definition','归属于正式商业购买的金额；不含内部授权、测试、超额及未分配资金。费用未知则净收款待核实。'),
 'order_states',(select coalesce(jsonb_object_agg(status,n),'{}') from (select case when status='pending' and expires_at<=clock_timestamp() then 'expired' else status end status,count(*) n from public.zb_orders o where order_system_version=4 and order_source='web' and created_at>=p_start and created_at<p_end and not exists(select 1 from public.zb_payment_requests p where p.order_id=o.id and p.environment<>'live') group by 1) x),
 'product_types',(select coalesce(jsonb_object_agg(kind,n),'{}') from (select snapshot->>'kind' kind,count(*) n from sales group by 1) x),
 'course_sales',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select snapshot->>'series_id' series_id,count(*) sales,sum(amount_atomic)::text amount_atomic from sales group by 1) x),
 'networks',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select network,count(*) payments,coalesce(sum(confirmed_atomic),0)::text confirmed_atomic from payments group by network) x),
 'exceptions',(select coalesce(jsonb_object_agg(kind,n),'{}') from (select kind,count(*) n from public.zb_payment_exceptions where environment='live' and created_at>=p_start and created_at<p_end group by kind) x),
 'trends',(select coalesce(jsonb_agg(to_jsonb(x) order by date),'[]') from (select d::date as date,(select count(*) from public.zb_profiles where created_at>=d and created_at<d+interval '1 day') new_users,(select coalesce(sum(amount_atomic),0)::text from sales where paid_at>=d and paid_at<d+interval '1 day') sales_atomic from generate_series(date_trunc('day',p_start),p_end-interval '1 microsecond',interval '1 day') d) x),
 'payment_completion_rate',case when (select count(*) from public.zb_payment_requests where environment='live' and created_at>=p_start and created_at<p_end)>0 then (select count(*)::numeric from public.zb_payment_requests where environment='live' and created_at>=p_start and created_at<p_end and verified_at is not null)/(select count(*) from public.zb_payment_requests where environment='live' and created_at>=p_start and created_at<p_end) end,
 'membership_retention',(select jsonb_build_object('eligible_periods',count(*),'renewed_periods',count(*) filter(where exists(select 1 from public.zb_membership_periods6 n join public.zb_purchases6 np on np.id=n.purchase_id and np.environment='live' where n.user_id=m.user_id and n.starts_at=m.ends_at and n.revoked_at is null and n.business_type='renewal')),'definition','UTC筛选期内已到期且未撤销的商业会员周期；无间断续接下一商业周期计作续费；分母为零时比率不展示') from public.zb_membership_periods6 m join public.zb_purchases6 p on p.id=m.purchase_id and p.environment='live' where m.revoked_at is null and m.ends_at>=p_start and m.ends_at<least(p_end,clock_timestamp())),
 'membership_trends',(select coalesce(jsonb_agg(to_jsonb(q) order by date),'[]') from (select d::date as date,(select count(*) from public.zb_membership_periods6 m join public.zb_purchases6 p on p.id=m.purchase_id and p.environment='live' where m.granted_at>=d and m.granted_at<d+interval '1 day' and m.business_type='first') first,(select count(*) from public.zb_membership_periods6 m join public.zb_purchases6 p on p.id=m.purchase_id and p.environment='live' where m.granted_at>=d and m.granted_at<d+interval '1 day' and m.business_type='renewal') renewals,(select count(distinct m.user_id) from public.zb_membership_periods6 m join public.zb_purchases6 p on p.id=m.purchase_id and p.environment='live' where m.starts_at<d+interval '1 day' and m.ends_at>=d+interval '1 day' and m.revoked_at is null) active_at_day_end,(select count(*) from public.zb_membership_periods6 m join public.zb_purchases6 p on p.id=m.purchase_id and p.environment='live' where m.ends_at>=d and m.ends_at<d+interval '1 day' and m.revoked_at is null) expiring_periods from generate_series(date_trunc('day',p_start),p_end-interval '1 microsecond',interval '1 day') d)q),
 'unallocated_excess_atomic',(select coalesce(sum(greatest(confirmed_atomic-expected_atomic,0)),0)::text from public.zb_payment_requests where environment='live'),
 'jobs',(select coalesce(jsonb_object_agg(state,n),'{}') from (select state,count(*) n from public.zb_fulfillment_jobs where environment='live' group by state) x)) from totals
$$;
create function public.zb_ops7_command(p_actor uuid,p_session uuid,p_action text,p_data jsonb default '{}',p_reauthenticated boolean default false) returns jsonb language plpgsql security invoker set search_path='' as $$
declare cap text;mod text;src text;result jsonb;before_n jsonb;after_n jsonb;reason_n text;key_n uuid;offset_n int;uid uuid;prod public.zb_products;e public.zb_entitlements;ref public.zb_ops7_refunds;start_n timestamptz;end_n timestamptz;amount_n bigint;v text;
begin
 if p_data is null or jsonb_typeof(p_data)<>'object' or pg_column_size(p_data)>16384 then raise exception 'INVALID_OPERATIONS_REQUEST';end if;
 perform public.zb_auth_session(p_actor,p_session,'check',false);
 if not exists(select 1 from public.zb_profiles where id=p_actor and role='admin' and status='active') then raise exception 'ADMIN_REQUIRED';end if;
 if p_action='session' then
  select coalesce(jsonb_agg(capability order by capability),'[]') into result from public.zb_ops7_permissions where user_id=p_actor;
  if result='[]'::jsonb then raise exception 'CAPABILITY_REQUIRED';end if;
  if p_data->>'record_entry'='true' then insert into public.zb_login_logs(user_id,session_id,event,success,reason) values(p_actor,p_session,'operations7_entry',true,'server_role_verified');end if;
  return jsonb_build_object('capabilities',result,'actor',p_actor,'server_time',clock_timestamp(),'live_transactions',false,'refund_execution',false,'writes_enabled',exists(select 1 from public.zb_settings where key='operations_stage7' and value->>'mode'='admin_enabled'),'mfa_required_before_live',true);
 end if;
 mod:=p_data->>'module';cap:=case p_action when 'dashboard' then 'reports' when 'statistics' then 'reports' when 'config' then 'security' when 'user_set' then 'users' when 'internal_set' then 'internal' when 'grant' then 'internal' when 'revoke_internal' then 'internal' when 'product_set' then 'catalog' when 'price_set' then 'catalog' when 'sync_products' then 'catalog' when 'draft' then 'courses' when 'order_cancel' then 'finance' when 'retry' then 'rights' when 'reverify' then 'finance' when 'refund_request' then 'refunds' when 'refund_review' then 'refunds' when 'announce' then 'notifications' when 'config_set' then 'security' when 'emergency_stop' then 'security' when 'permission_set' then 'security' when 'role_set' then 'security' when 'note' then public.zb_ops7_cap(mod) when 'list' then public.zb_ops7_cap(mod) when 'export' then public.zb_ops7_cap(mod) when 'detail' then public.zb_ops7_cap(mod) else null end;
 if cap is null then raise exception 'INVALID_OPERATIONS_REQUEST';end if;
 perform public.zb_ops7_authorize(p_actor,p_session,cap);
 if p_action in ('dashboard','statistics') then
  start_n:=coalesce((p_data->>'start')::timestamptz,date_trunc('day',clock_timestamp())-interval '29 days');end_n:=coalesce((p_data->>'end')::timestamptz,date_trunc('day',clock_timestamp())+interval '1 day');
  if end_n<=start_n or end_n-start_n>interval '367 days' then raise exception 'INVALID_DATE_RANGE';end if;
  return public.zb_ops7_statistics(start_n,end_n);
 end if;
 if p_action='config' then return jsonb_build_object('orders',(select value->'enabled' from public.zb_settings where key='orders_stage4'),'payments',(select value->>'mode' from public.zb_settings where key='payments_stage5'),'fulfillment',(select value->>'mode' from public.zb_settings where key='fulfillment_stage6'),'provider','NOWPayments：仅初始回调验签通过，诊断返回409，真实到账未验证','mfa','请在正式收款前完成管理员TOTP验证','order_minutes',30,'membership_days',30,'currency','USDT','networks',jsonb_build_array('TRC20','ERC20'),'live_activation_available',false,'refund_execution',false,'email','尚未配置','public_config',(select value from public.zb_settings where key='operations7_public'));end if;
 if p_action in ('list','detail','export') then
  src:=public.zb_ops7_source(mod);if src is null then raise exception 'INVALID_OPERATIONS_REQUEST';end if;
  if length(coalesce(p_data->>'search',''))>200 or coalesce(p_data->>'offset','0') !~ '^\d{1,5}$' then raise exception 'INVALID_OPERATIONS_REQUEST';end if;
  if p_data ? 'filters' and (jsonb_typeof(p_data->'filters')<>'object' or exists(select 1 from jsonb_object_keys(p_data->'filters') k where k not in ('role','email_state','internal_account','network','kind','published','enabled','flagship','source','access_kind','commercial_user','membership_status','payment_status','grant_status'))) then raise exception 'INVALID_OPERATIONS_REQUEST';end if;
  offset_n:=coalesce((p_data->>'offset')::int,0);
  if p_action='export' then
   if not p_reauthenticated or p_data->>'confirm'<>'CONFIRM' then raise exception 'REAUTH_REQUIRED';end if;
   if mod in ('users','internal','permissions') then perform public.zb_ops7_authorize(p_actor,p_session,'export_pii');end if;
  end if;
  -- Static allowlisted source SQL only. All client filters are bound parameters.
  execute format($query$select coalesce(jsonb_agg(j),'[]') from (select to_jsonb(t) j from (%s) t where to_jsonb(t) @> $9 and ($1='' or to_jsonb(t)::text ilike '%%'||$1||'%%') and ($2='' or coalesce(to_jsonb(t)->>'status',to_jsonb(t)->>'state')=$2) and ($3='' or coalesce(to_jsonb(t)->>'user_id',to_jsonb(t)->>'id')=$3) and ($4='' or to_jsonb(t)->>'id'=$4) and ($5 is null or coalesce(to_jsonb(t)->>'created_at',to_jsonb(t)->>'updated_at')::timestamptz >=$5) and ($6 is null or coalesce(to_jsonb(t)->>'created_at',to_jsonb(t)->>'updated_at')::timestamptz <$6) order by to_jsonb(t)->>'created_at' desc nulls last,to_jsonb(t)->>'id',to_jsonb(t)->>'user_id',to_jsonb(t)->>'capability' limit $7 offset $8) q$query$,src)
  into result using coalesce(p_data->>'search',''),coalesce(p_data->>'status',''),coalesce(p_data->>'user_id',''),coalesce(p_data->>'id',''),(p_data->>'start')::timestamptz,(p_data->>'end')::timestamptz,case when p_action='export' then 500 else 50 end,offset_n,coalesce(p_data->'filters','{}');
  if p_action='export' then
   key_n:=(p_data->>'request_id')::uuid;reason_n:=trim(p_data->>'reason');if coalesce(length(reason_n),0)<3 then raise exception 'REASON_REQUIRED';end if;
   insert into public.zb_ops7_audit(actor,session_id,request_id,action,target,reason,after_state,result) values(p_actor,p_session,key_n,'export',mod,reason_n,jsonb_build_object('rows',jsonb_array_length(result),'offset',offset_n),'success');
  end if;
  return jsonb_build_object('rows',result,'limit',case when p_action='export' then 500 else 50 end,'offset',offset_n,'server_time',clock_timestamp(),'environment','live');
 end if;
 if not exists(select 1 from public.zb_settings where key='operations_stage7' and value->>'mode'='admin_enabled') then raise exception 'OPERATIONS_WRITES_CLOSED';end if;
 if not p_reauthenticated or p_data->>'confirm' is distinct from 'CONFIRM' then raise exception 'REAUTH_REQUIRED';end if;
 reason_n:=trim(p_data->>'reason');if coalesce(length(reason_n),0) not between 3 and 300 then raise exception 'REASON_REQUIRED';end if;
 key_n:=(p_data->>'request_id')::uuid;if key_n is null then raise exception 'INVALID_OPERATIONS_REQUEST';end if;
 perform pg_advisory_xact_lock(hashtextextended('ops7:'||p_actor::text,0));
 perform public.zb_ops7_authorize(p_actor,p_session,cap);
 select after_state into result from public.zb_ops7_audit where actor=p_actor and request_id=key_n;
 if found then raise exception 'DUPLICATE_OPERATION';end if;
 before_n:='{}';after_n:='{}';
 if p_action in ('user_set','internal_set','role_set') then
  uid:=(p_data->>'user_id')::uuid;select jsonb_build_object('id',id,'role',role,'status',status,'internal_account',internal_account) into before_n from public.zb_profiles where id=uid for update;
  if before_n is null then raise exception 'NOT_FOUND';end if;
  if p_action='user_set' then
   if uid=p_actor or p_data->>'status' not in ('active','blocked') then raise exception 'KEEP_OWN_ACCESS';end if;
   update public.zb_profiles set status=p_data->>'status',session_valid_after=clock_timestamp() where id=uid;
   update public.zb_account_sessions set revoked_at=clock_timestamp() where user_id=uid and revoked_at is null;
  elsif p_action='internal_set' then
   if jsonb_typeof(p_data->'enabled')<>'boolean' then raise exception 'INVALID_OPERATIONS_REQUEST';end if;
   update public.zb_profiles set internal_account=(p_data->>'enabled')::boolean where id=uid;
   -- Removing the identity does not revoke grants. Each grant needs a separate explicit revocation.
  else
   if uid=p_actor or p_data->>'role' not in ('admin','student') then raise exception 'KEEP_OWN_ACCESS';end if;
   perform pg_advisory_xact_lock(hashtextextended('ops7:administrators',0));
   update public.zb_profiles set role=p_data->>'role',session_valid_after=clock_timestamp() where id=uid;
   update public.zb_account_sessions set revoked_at=clock_timestamp() where user_id=uid and revoked_at is null;
  end if;
  select jsonb_build_object('id',id,'role',role,'status',status,'internal_account',internal_account) into after_n from public.zb_profiles where id=uid;
 elsif p_action='permission_set' then
  uid:=(p_data->>'user_id')::uuid;v:=p_data->>'capability';
  if uid=p_actor or v not in ('users','internal','courses','catalog','finance','rights','refunds','reports','notifications','audit','security','export_pii') or jsonb_typeof(p_data->'enabled')<>'boolean' then raise exception 'KEEP_OWN_ACCESS';end if;
  if not exists(select 1 from public.zb_profiles where id=uid and role='admin' and status='active') then raise exception 'NOT_FOUND';end if;
  perform pg_advisory_xact_lock(hashtextextended('ops7:administrators',0));
  if v='security' and not (p_data->>'enabled')::boolean and not exists(select 1 from public.zb_ops7_permissions a join public.zb_profiles p on p.id=a.user_id where a.capability='security' and p.role='admin' and p.status='active' and p.id<>uid) then raise exception 'KEEP_LAST_ADMIN';end if;
  before_n:=jsonb_build_object('enabled',exists(select 1 from public.zb_ops7_permissions where user_id=uid and capability=v));
  if (p_data->>'enabled')::boolean then insert into public.zb_ops7_permissions values(uid,v) on conflict do nothing;else delete from public.zb_ops7_permissions where user_id=uid and capability=v;end if;
  after_n:=jsonb_build_object('user_id',uid,'capability',v,'enabled',p_data->'enabled');
 elsif p_action='grant' then
  uid:=(p_data->>'user_id')::uuid;if not exists(select 1 from public.zb_profiles where id=uid and internal_account) then raise exception 'INTERNAL_IDENTITY_REQUIRED';end if;
  start_n:=coalesce((p_data->>'starts_at')::timestamptz,clock_timestamp());end_n:=(p_data->>'expires_at')::timestamptz;
  if end_n is not null and end_n<=start_n then raise exception 'INVALID_DATE_RANGE';end if;
  insert into public.zb_entitlements(user_id,source,scope,access_kind,starts_at,expires_at,created_by,updated_by,note) values(uid,'internal',public.zb_scope_normalize(p_data->'scope'),'internal',start_n,end_n,p_actor,p_actor,reason_n) returning jsonb_build_object('id',id,'user_id',user_id,'source',source,'scope',scope,'starts_at',starts_at,'expires_at',expires_at) into after_n;
 elsif p_action='revoke_internal' then
  select * into e from public.zb_entitlements where id=(p_data->>'id')::uuid for update;
  if not found or e.source<>'internal' then raise exception 'COMMERCIAL_RIGHTS_PROTECTED';end if;
  before_n:=to_jsonb(e)-'note';update public.zb_entitlements set revoked_at=clock_timestamp(),revoked_by=p_actor,revocation_reason=reason_n,updated_by=p_actor,updated_at=clock_timestamp() where id=e.id;
  after_n:=jsonb_build_object('id',e.id,'revoked',true);
 elsif p_action in ('price_set','product_set') then
  select * into prod from public.zb_products where catalog_sku=p_data->>'sku' for update;
  if not found or prod.catalog_kind not in ('lesson','series','monthly_membership') then raise exception 'NOT_FOUND';end if;
  if prod.revision is distinct from (p_data->>'revision')::int then raise exception 'REVISION_CONFLICT';end if;
  before_n:=jsonb_build_object('sku',prod.catalog_sku,'amount_atomic',prod.price_minor::text,'enabled',prod.catalog_enabled,'revision',prod.revision);
  perform set_config('wuxu.pricing_write','on',true);
  if p_action='price_set' then
   if coalesce(p_data->>'amount_atomic','') !~ '^[1-9][0-9]{0,11}$' then raise exception 'INVALID_PRICE';end if;
   amount_n:=(p_data->>'amount_atomic')::bigint;
   if prod.catalog_series_id='foundations' or (prod.catalog_kind='lesson' and exists(select 1 from public.zb_courses where id=prod.catalog_course_id and payload->>'lesson'='1')) then raise exception 'FREE_COURSE_PROTECTED';end if;
   update public.zb_products set price_minor=amount_n,updated_by=p_actor where id=prod.id;
   insert into public.zb_ops7_prices(product_id,old_atomic,new_atomic,version,actor,reason) select id,prod.price_minor,price_minor,revision,p_actor,reason_n from public.zb_products where id=prod.id;
  else
   if jsonb_typeof(p_data->'enabled')<>'boolean' or length(coalesce(p_data->>'name',prod.name)) not between 1 and 120 or length(coalesce(p_data->>'description',prod.description,''))>2000 then raise exception 'INVALID_OPERATIONS_REQUEST';end if;
   update public.zb_products set catalog_enabled=(p_data->>'enabled')::boolean,name=coalesce(p_data->>'name',name),description=coalesce(p_data->>'description',description),updated_by=p_actor where id=prod.id;
  end if;perform set_config('wuxu.pricing_write','off',true);
  select jsonb_build_object('sku',catalog_sku,'amount_atomic',price_minor::text,'enabled',catalog_enabled,'revision',revision) into after_n from public.zb_products where id=prod.id;
 elsif p_action='sync_products' then
  perform public.zb_sync_pricing_lessons();after_n:=jsonb_build_object('synchronized',true);
 elsif p_action='draft' then
  if length(trim(p_data->>'title')) not between 1 and 120 or (p_data->>'lesson')::int>(case when p_data->>'series_id'='foundations' then 40 else 30 end) then raise exception 'INVALID_OPERATIONS_REQUEST';end if;
  insert into public.zb_ops7_drafts(course_id,series_id,lesson,title,description,actor) values((p_data->>'course_id')::int,p_data->>'series_id',(p_data->>'lesson')::int,p_data->>'title',coalesce(p_data->>'description',''),p_actor) returning jsonb_build_object('id',id,'state','draft_only','publication','requires_existing_content_and_GitHub_checks') into after_n;
 elsif p_action='order_cancel' then
  perform set_config('wuxu.ops7_context','on',true);after_n:=public.zb_order4_command(p_actor,p_session,'admin_cancel',jsonb_build_object('number',p_data->>'number','reason',reason_n));perform set_config('wuxu.ops7_context','off',true);
 elsif p_action in ('retry','reverify') then
  -- Current stage5/6 production workers intentionally cannot run. Preserve request as a review note.
  if p_action='retry' and not exists(select 1 from public.zb_fulfillment_jobs where id=(p_data->>'id')::uuid) then raise exception 'NOT_FOUND';end if;
  if p_action='retry' and exists(select 1 from public.zb_settings where key='fulfillment_stage6' and value->>'mode'='isolated_test' and value->>'deployment_environment'='isolated_test') then
   perform set_config('wuxu.ops7_context','on',true);after_n:=public.zb_fulfill6_command(p_actor,p_session,'admin_retry',jsonb_build_object('id',p_data->>'id','reason',reason_n));perform set_config('wuxu.ops7_context','off',true);
  end if;
  insert into public.zb_ops7_notes(module,target,note,actor) values(case when p_action='retry' then 'jobs' else 'payments' end,p_data->>'id',reason_n,p_actor);
  after_n:=after_n||jsonb_build_object('requested',true,'executed',false,'reason','Production verification and fulfillment workers remain closed; no authorization created.');
 elsif p_action='refund_request' then
  perform pg_advisory_xact_lock(hashtextextended('ops7:refund:'||coalesce(p_data->>'order_id',''),0));
  select p.amount_atomic into amount_n from public.zb_purchases6 p where p.order_id=(p_data->>'order_id')::uuid;
  if amount_n is null or coalesce(p_data->>'amount_atomic','') !~ '^[1-9][0-9]{0,11}$' or (p_data->>'amount_atomic')::bigint>amount_n then raise exception 'INVALID_REFUND';end if;
  if p_data->>'kind'='full' and (p_data->>'amount_atomic')::bigint<>amount_n then raise exception 'INVALID_REFUND';end if;
  if p_data->>'kind'='excess' then raise exception 'EXCESS_REFUND_REQUIRES_VERIFIED_PROVIDER';end if;
  if coalesce((select sum(amount_atomic) from public.zb_ops7_refunds where order_id=(p_data->>'order_id')::uuid and state<>'rejected'),0)+(p_data->>'amount_atomic')::bigint>amount_n then raise exception 'INVALID_REFUND';end if;
  insert into public.zb_ops7_refunds(order_id,amount_atomic,kind,reason,actor) values((p_data->>'order_id')::uuid,(p_data->>'amount_atomic')::bigint,p_data->>'kind',reason_n,p_actor) returning jsonb_build_object('id',id,'status',state,'funds_moved',false) into after_n;
 elsif p_action='refund_review' then
  select * into ref from public.zb_ops7_refunds where id=(p_data->>'id')::uuid for update;if not found then raise exception 'NOT_FOUND';end if;
  if p_data->>'state' not in ('reviewing','approved','rejected','awaiting_execution') or not ((ref.state='pending' and p_data->>'state' in ('reviewing','rejected')) or (ref.state='reviewing' and p_data->>'state' in ('approved','rejected')) or (ref.state='approved' and p_data->>'state'='awaiting_execution')) then raise exception 'INVALID_REFUND_TRANSITION';end if;
  before_n:=to_jsonb(ref);update public.zb_ops7_refunds set state=p_data->>'state',reviewed_by=p_actor,reviewed_at=clock_timestamp() where id=ref.id;
  after_n:=jsonb_build_object('id',ref.id,'status',p_data->>'state','funds_moved',false,'rights_changed',false);
 elsif p_action='announce' then
  insert into public.zb_ops7_announcements(title,body,audience,published,actor) values(p_data->>'title',p_data->>'body',p_data->>'audience',coalesce((p_data->>'published')::boolean,false),p_actor) returning jsonb_build_object('id',id,'published',published,'email_sent',false) into after_n;
 elsif p_action='note' then
  insert into public.zb_ops7_notes(module,target,note,actor) values(mod,p_data->>'id',reason_n,p_actor) returning jsonb_build_object('id',id,'recorded',true) into after_n;
 elsif p_action='config_set' then
  if p_data->>'key' not in ('brand','maintenance_notice') or length(p_data->>'value')>500 then raise exception 'CORE_CONFIGURATION_LOCKED';end if;
  select value into before_n from public.zb_settings where key='operations7_public';
  insert into public.zb_settings(key,value) values('operations7_public',jsonb_build_object(p_data->>'key',p_data->>'value')) on conflict(key) do update set value=public.zb_settings.value||excluded.value;
  select value into after_n from public.zb_settings where key='operations7_public';
 elsif p_action='emergency_stop' then
  update public.zb_settings set value=jsonb_set(value,'{enabled}','false') where key='orders_stage4';
  update public.zb_settings set value=jsonb_set(value,'{mode}','"off"') where key in ('payments_stage5','fulfillment_stage6');
  after_n:=jsonb_build_object('new_transactions',false,'existing_evidence_preserved',true);
 else raise exception 'INVALID_OPERATIONS_REQUEST';end if;
 insert into public.zb_ops7_audit(actor,session_id,request_id,action,target,reason,before_state,after_state,result) values(p_actor,p_session,key_n,p_action,coalesce(p_data->>'id',p_data->>'user_id',p_data->>'sku',p_data->>'number',mod),reason_n,before_n,after_n,'success');
 return jsonb_build_object('ok',true,'result',after_n,'server_time',clock_timestamp(),'live_transactions',false);
end $$;
create function public.zb_ops7_announcements_for_user(p_actor uuid,p_session uuid) returns jsonb language plpgsql security invoker set search_path='' as $$ begin
 perform public.zb_auth_session(p_actor,p_session,'check',false);
 return jsonb_build_object('announcements',coalesce((select jsonb_agg(v) from (select jsonb_build_object('id',a.id,'title',a.title,'body',a.body,'created_at',a.created_at) v from public.zb_ops7_announcements a where a.published and (a.audience='all' or (a.audience='internal' and exists(select 1 from public.zb_profiles p where p.id=p_actor and p.internal_account)) or (a.audience='members' and exists(select 1 from public.zb_membership_periods6 m join public.zb_purchases6 p on p.id=m.purchase_id and p.environment='live' where m.user_id=p_actor and m.revoked_at is null and m.starts_at<=clock_timestamp() and m.ends_at>clock_timestamp()))) order by a.created_at desc,a.id limit 50)q),'[]'),'email_sent',false);
end $$;
do $$ declare t text;f record;begin
 foreach t in array array['zb_ops7_permissions','zb_ops7_audit','zb_ops7_prices','zb_ops7_notes','zb_ops7_refunds','zb_ops7_announcements','zb_ops7_drafts'] loop
  execute format('alter table public.%I enable row level security',t);execute format('revoke all on public.%I from public,anon,authenticated',t);execute format('grant select,insert,update,delete on public.%I to service_role',t);
 end loop;
 revoke update,delete on public.zb_ops7_audit,public.zb_ops7_prices,public.zb_ops7_notes from service_role;
 for f in select oid::regprocedure sig from pg_proc where pronamespace='public'::regnamespace and (proname like 'zb_ops7_%' or proname in ('zb_command','zb_command_before_ops7')) loop
  execute format('revoke all on function %s from public,anon,authenticated',f.sig);execute format('grant execute on function %s to service_role',f.sig);
 end loop;
end $$;
commit;
