-- Phase 4: backend-only orders. No payment or entitlement mutations.
begin;
insert into public.zb_release_snapshots(release_key,content)
select 'before-orders-stage4-20261130',jsonb_build_object('constraints',(select jsonb_agg(jsonb_build_object('name',conname,'definition',pg_get_constraintdef(oid))) from pg_constraint where conrelid='public.zb_orders'::regclass),'orders',(select count(*) from public.zb_orders),'settings',(select value from public.zb_settings where key='orders_stage4')) on conflict do nothing;
insert into public.zb_settings(key,value) values('orders_stage4','{"version":4,"enabled":false,"payments_enabled":false,"ttl_minutes":30,"terms_version":"2026-11-30-order-info-v1"}') on conflict do nothing;
alter table public.zb_orders drop constraint zb_orders_currency_check;
alter table public.zb_orders add constraint zb_orders_currency_check check(currency in ('CNY','GBP','USD','EUR','USDT'));
alter table public.zb_orders drop constraint zb_orders_status_check;
alter table public.zb_orders add constraint zb_orders_status_check check(status in ('pending','paid','cancelled','closed','refunded','expired'));
alter table public.zb_orders add column order_system_version smallint not null default 0,
 add column order_number text unique,
 add column catalog_snapshot jsonb,
 add column expires_at timestamptz,
 add column status_changed_at timestamptz,
 add column cancelled_at timestamptz,
 add column cancellation_source text,
 add column cancellation_reason text,
 add column cancelled_by uuid references public.zb_profiles(id),
 add column expired_at timestamptz,
 add column expiry_reason text,
 add column order_source text;
alter table public.zb_orders add constraint zb_orders_stage4_boundary check(order_system_version=0 or (
 order_system_version=4 and currency='USDT' and status in ('pending','cancelled','expired')
 and order_number is not null and order_number ~ '^WX-[A-F0-9]{24}$'
 and expires_at is not null and expires_at=created_at+interval '30 minutes'
 and catalog_snapshot is not null and jsonb_typeof(catalog_snapshot)='object'
 and catalog_snapshot->>'amount_atomic'=price_minor::text and catalog_snapshot->>'currency'='USDT'
 and catalog_snapshot->>'amount_scale'='6' and catalog_snapshot->>'product_id'=product_id::text
 and catalog_snapshot->>'kind' in ('lesson','series','monthly_membership')
 and status_changed_at is not null and order_source='web'
 and payment_provider is null and payment_reference is null and confirmed_at is null and confirmed_by is null
 and refunded_at is null and refunded_by is null and not settlement_verified and membership_id is null
 and catalog_snapshot->'scope'=scope and catalog_snapshot->>'name'=product_name
 and catalog_snapshot->>'list_price_atomic'=price_minor::text
 and price_minor<=1000000000000 and (catalog_snapshot->>'product_revision')::int>0 and length(catalog_snapshot->>'terms_version') between 1 and 100
 and ((status='pending' and cancelled_at is null and expired_at is null) or (status='cancelled' and cancelled_at is not null and cancellation_source in ('user','admin') and length(cancellation_reason)>0) or (status='expired' and expired_at is not null and expiry_reason='deadline_elapsed'))
 and catalog_snapshot ?& array['product_revision','terms_version','sku','membership_days']
 and ((catalog_snapshot->>'kind'='monthly_membership' and validity_days=30 and catalog_snapshot->>'membership_days'='30') or (catalog_snapshot->>'kind'<>'monthly_membership' and validity_days is null and catalog_snapshot->'membership_days'='null'::jsonb))) is true);
alter table public.zb_orders add constraint zb_orders_usdt_v4_only check(currency<>'USDT' or order_system_version=4);
create index zb_orders_stage4_expiry on public.zb_orders(expires_at) where order_system_version=4 and status='pending';
create table public.zb_order_requests(user_id uuid not null references public.zb_profiles(id),request_key uuid not null,product_id uuid not null references public.zb_products(id),order_id uuid not null references public.zb_orders(id),created_at timestamptz not null default now(),primary key(user_id,request_key));
create table public.zb_order_events(id uuid primary key default gen_random_uuid(),order_id uuid not null references public.zb_orders(id),old_status text,new_status text not null check(new_status in ('pending','cancelled','expired')),source text not null check(source in ('user','admin','system')),actor uuid references public.zb_profiles(id),reason text not null,created_at timestamptz not null default clock_timestamp());
create index zb_order_events_order on public.zb_order_events(order_id,created_at,id);
alter table public.zb_order_requests enable row level security;
alter table public.zb_order_events enable row level security;
revoke all on public.zb_order_requests,public.zb_order_events from public,anon,authenticated;
grant select,insert on public.zb_order_requests,public.zb_order_events to service_role;
create function public.zb_order4_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='DELETE' then if old.order_system_version=4 then raise exception 'ORDER_IMMUTABLE';end if;return old;end if;
 if tg_op='UPDATE' and old.order_system_version=4 then
  if (to_jsonb(new)-array['status','updated_at','status_changed_at','cancelled_at','cancelled_by','cancellation_source','cancellation_reason','expired_at','expiry_reason']) is distinct from (to_jsonb(old)-array['status','updated_at','status_changed_at','cancelled_at','cancelled_by','cancellation_source','cancellation_reason','expired_at','expiry_reason']) then raise exception 'ORDER_IMMUTABLE';end if;
  if current_setting('wuxu.order4_transition',true) is distinct from 'on' or old.status<>'pending' or new.status not in ('cancelled','expired') then raise exception 'ORDER_TRANSITION_FORBIDDEN';end if;
  if new.status='expired' and old.expires_at>clock_timestamp() then raise exception 'ORDER_NOT_EXPIRED';end if;
 end if;
 if tg_op='INSERT' and new.order_system_version=4 then
  if current_setting('wuxu.order4_transition',true) is distinct from 'on' or new.status<>'pending' then raise exception 'ORDER_TRANSITION_FORBIDDEN';end if;
 end if;
 if tg_op='UPDATE' and old.order_system_version<>new.order_system_version then raise exception 'ORDER_IMMUTABLE';end if;
 return new;
end $$;
create trigger zb_orders_stage4_guard before insert or update or delete on public.zb_orders for each row execute function public.zb_order4_guard();
create function public.zb_order4_event() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.order_system_version=4 then
  insert into public.zb_order_events(order_id,old_status,new_status,source,actor,reason) values(new.id,case when tg_op='UPDATE' then old.status end,new.status,case when new.status='expired' then 'system' when new.status='pending' then 'user' else new.cancellation_source end,case when new.status='pending' then new.user_id else new.cancelled_by end,case when new.status='pending' then 'order_created' when new.status='expired' then new.expiry_reason else new.cancellation_reason end);
 end if;return new;
end $$;
create trigger zb_orders_stage4_event after insert or update on public.zb_orders for each row execute function public.zb_order4_event();
create function public.zb_order4_view(o public.zb_orders) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',o.id,'number',o.order_number,'snapshot',o.catalog_snapshot,'amount_atomic',o.price_minor::text,'currency',o.currency,'status',case when o.status='pending' and o.expires_at<=clock_timestamp() then 'expired' else o.status end,'created_at',o.created_at,'expires_at',o.expires_at,'cancelled_at',o.cancelled_at,'cancellation_reason',o.cancellation_reason,'expiry_reason',case when o.status='pending' and o.expires_at<=clock_timestamp() then 'deadline_elapsed' else o.expiry_reason end,'remaining_seconds',greatest(0,extract(epoch from o.expires_at-clock_timestamp())),'can_cancel',o.status='pending' and o.expires_at>clock_timestamp());
$$;
create function public.zb_order4_expire(p_user uuid) returns void language plpgsql security invoker set search_path='' as $$
begin
 perform set_config('wuxu.order4_transition','on',true);
 update public.zb_orders set status='expired',expired_at=clock_timestamp(),expiry_reason='deadline_elapsed',status_changed_at=clock_timestamp(),updated_at=clock_timestamp() where user_id=p_user and order_system_version=4 and status='pending' and expires_at<=clock_timestamp();
 perform set_config('wuxu.order4_transition','off',true);
end $$;
create function public.zb_order4_command(p_actor uuid,p_session uuid,p_action text,p_data jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$
declare cfg jsonb;product public.zb_products;o public.zb_orders;r public.zb_order_requests;scope_n jsonb;snap jsonb;key_n uuid;now_n timestamptz;result jsonb;admin_n boolean;reason_n text;keys_n text[];owner_n uuid;count_n int;
begin
 perform public.zb_auth_session(p_actor,p_session,'check',false);
 select role='admin' into admin_n from public.zb_profiles where id=p_actor and status='active';
 select value into cfg from public.zb_settings where key='orders_stage4';
 if p_data is null or jsonb_typeof(p_data)<>'object' then raise exception 'INVALID_ORDER_REQUEST';end if;
 keys_n:=case p_action when 'create' then array['sku','request_key'] when 'list' then array['status','offset'] when 'get' then array['number'] when 'cancel' then array['number'] when 'config' then array[]::text[] when 'admin_list' then array['status','offset','number','user_id'] when 'admin_get' then array['number'] when 'admin_cancel' then array['number','reason'] when 'admin_cancel_product' then array['sku','reason'] else null end;
 if keys_n is null or exists(select 1 from jsonb_object_keys(p_data) k where not k=any(keys_n)) then raise exception 'INVALID_ORDER_REQUEST';end if;
 if p_action like 'admin_%' and not coalesce(admin_n,false) then raise exception 'ADMIN_REQUIRED';end if;
 if p_action='config' then return jsonb_build_object('creation_enabled',coalesce((cfg->>'enabled')::boolean,false),'payments_enabled',false,'ttl_minutes',30,'server_time',clock_timestamp());end if;
 if p_action='create' then
  if coalesce((cfg->>'enabled')::boolean,false) is not true then raise exception 'ORDERING_CLOSED';end if;
  if coalesce(p_data->>'request_key','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or length(coalesce(p_data->>'sku','')) not between 1 and 120 then raise exception 'INVALID_ORDER_REQUEST';end if;
  key_n:=(p_data->>'request_key')::uuid;
  perform pg_advisory_xact_lock(hashtextextended('orders4:'||p_actor::text,0));
  perform public.zb_auth_session(p_actor,p_session,'check',false);
  perform public.zb_order4_expire(p_actor);
  select * into product from public.zb_products where catalog_sku=p_data->>'sku' for share;
  if not found then raise exception 'PRODUCT_NOT_AVAILABLE';end if;
  select * into r from public.zb_order_requests where user_id=p_actor and request_key=key_n;
  if found then
   if r.product_id<>product.id then raise exception 'IDEMPOTENCY_CONFLICT';end if;
   select * into o from public.zb_orders where id=r.order_id;
   return jsonb_build_object('order',public.zb_order4_view(o),'reused',true,'payments_enabled',false,'server_time',clock_timestamp());
  end if;
  if not product.catalog_enabled or product.currency<>'USDT' or product.amount_scale<>6 or product.price_minor<=0 or product.catalog_kind not in ('lesson','series','monthly_membership') then raise exception 'PRODUCT_NOT_AVAILABLE';end if;
  if product.catalog_kind='lesson' and not exists(select 1 from public.zb_courses c where c.id=product.catalog_course_id and c.published and c.payload->>'series'=product.catalog_series_id and (c.payload->>'lesson')::int between 2 and 30 and product.catalog_series_id in ('fund-management','valuation-modeling','global-macro','personal-wealth')) then raise exception 'COURSE_NOT_PUBLISHED';end if;
  if product.catalog_kind='series' and product.catalog_series_id not in ('fund-management','valuation-modeling','global-macro','personal-wealth') then raise exception 'PRODUCT_NOT_AVAILABLE';end if;
  if product.catalog_kind='monthly_membership' and (product.membership_days is distinct from 30 or product.catalog_sku<>'membership:site-monthly') then raise exception 'PRODUCT_NOT_AVAILABLE';end if;
  scope_n:=public.zb_scope_normalize(case product.catalog_kind when 'lesson' then jsonb_build_object('type','course','course_ids',jsonb_build_array(product.catalog_course_id),'series_ids','[]'::jsonb,'include_future',false) when 'series' then jsonb_build_object('type','series','course_ids','[]'::jsonb,'series_ids',jsonb_build_array(product.catalog_series_id),'include_future',true) else jsonb_build_object('type','all','course_ids','[]'::jsonb,'series_ids','[]'::jsonb,'include_future',true) end);
  if exists(select 1 from public.zb_entitlements e where e.user_id=p_actor and e.starts_at<=clock_timestamp() and e.expires_at is null and e.revoked_at is null and e.access_kind<>'membership' and (e.source in ('manual','internal') or (e.source='purchase' and exists(select 1 from public.zb_orders own where own.id=e.order_id and own.user_id=p_actor and own.status='paid'))) and (case when product.catalog_kind='lesson' then public.zb_scope_contains(e.scope,product.catalog_course_id) when product.catalog_kind='series' then coalesce((e.scope->>'include_future')::boolean,false) and (e.scope->>'type'='all' or e.scope->'series_ids' ? product.catalog_series_id) else e.source='internal' and e.scope->>'type'='all' and coalesce((e.scope->>'include_future')::boolean,false) end)) then raise exception 'ALREADY_OWNED';end if;
  select * into o from public.zb_orders where user_id=p_actor and product_id=product.id and status='pending' and order_system_version=4 and expires_at>clock_timestamp() for update;
  if not found then
   select count(*) into count_n from public.zb_orders where user_id=p_actor and created_at>clock_timestamp()-interval '1 hour';if count_n>=20 then raise exception 'ORDER_RATE_LIMIT';end if;
   now_n:=clock_timestamp();
   snap:=jsonb_build_object('product_id',product.id,'sku',product.catalog_sku,'name',product.name,'kind',product.catalog_kind,'series_id',product.catalog_series_id,'course_id',product.catalog_course_id,'lesson_number',(select (payload->>'lesson')::int from public.zb_courses where id=product.catalog_course_id),'lesson_title',(select title from public.zb_courses where id=product.catalog_course_id),'series_name',(select x->>'name' from jsonb_array_elements(public.zb_public_pricing_catalog()->'series') x where x->>'id'=product.catalog_series_id),'list_price_atomic',product.price_minor::text,'amount_atomic',product.price_minor::text,'currency','USDT','amount_scale',6,'membership_days',case when product.catalog_kind='monthly_membership' then 30 end,'scope',scope_n,'product_revision',product.revision,'terms_version',cfg->>'terms_version','planned_lessons',case when product.catalog_kind='series' then 30 end,'published_lessons',(select count(*) from public.zb_courses c where c.published and c.payload->>'series'=product.catalog_series_id));
   perform set_config('wuxu.order4_transition','on',true);
   insert into public.zb_orders(user_id,product_id,request_key,product_name,scope,price_minor,currency,validity_days,order_system_version,order_number,catalog_snapshot,created_at,updated_at,expires_at,status_changed_at,order_source) values(p_actor,product.id,key_n,product.name,scope_n,product.price_minor,'USDT',case when product.catalog_kind='monthly_membership' then 30 end,4,'WX-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,24)),snap,now_n,now_n,now_n+interval '30 minutes',now_n,'web') returning * into o;
   perform set_config('wuxu.order4_transition','off',true);
  end if;
  insert into public.zb_order_requests(user_id,request_key,product_id,order_id) values(p_actor,key_n,product.id,o.id);
  return jsonb_build_object('order',public.zb_order4_view(o),'payments_enabled',false,'server_time',clock_timestamp());
 end if;
 if p_action in ('list','get','cancel') then perform public.zb_order4_expire(p_actor);end if;
 if p_action in ('list','admin_list') then
  if p_data ? 'status' and p_data->>'status' not in ('all','pending','cancelled','expired') then raise exception 'INVALID_ORDER_REQUEST';end if;
  if coalesce(p_data->>'offset','0') !~ '^\d{1,6}$' then raise exception 'INVALID_ORDER_REQUEST';end if;
  select coalesce(jsonb_agg(v),'[]') into result from (select public.zb_order4_view(x)||case when p_action='admin_list' then jsonb_build_object('user_id',x.user_id) else '{}'::jsonb end v from public.zb_orders x where order_system_version=4 and (p_action='admin_list' or user_id=p_actor) and (coalesce(p_data->>'status','all')='all' or public.zb_order4_view(x)->>'status'=p_data->>'status') and (not p_data ? 'number' or order_number=p_data->>'number') and (not p_data ? 'user_id' or user_id::text=p_data->>'user_id') order by created_at desc,id limit 50 offset coalesce((p_data->>'offset')::int,0)) q;
  return jsonb_build_object('orders',result,'server_time',clock_timestamp(),'creation_enabled',coalesce((cfg->>'enabled')::boolean,false),'payments_enabled',false,'limit',50);
 end if;
 if p_action='admin_cancel_product' then
  reason_n:=trim(p_data->>'reason');if coalesce(length(reason_n),0) not between 3 and 300 then raise exception 'REASON_REQUIRED';end if;
  perform set_config('wuxu.order4_transition','on',true);
  update public.zb_orders x set status=case when expires_at<=clock_timestamp() then 'expired' else 'cancelled' end,expired_at=case when expires_at<=clock_timestamp() then clock_timestamp() end,expiry_reason=case when expires_at<=clock_timestamp() then 'deadline_elapsed' end,cancelled_at=case when expires_at>clock_timestamp() then clock_timestamp() end,cancelled_by=p_actor,cancellation_source='admin',cancellation_reason=reason_n,status_changed_at=clock_timestamp(),updated_at=clock_timestamp() where order_system_version=4 and status='pending' and product_id in (select id from public.zb_products where catalog_sku=p_data->>'sku');
  get diagnostics count_n=row_count;perform set_config('wuxu.order4_transition','off',true);
  insert into public.zb_audit(actor,action,target,detail) values(p_actor,'order4_emergency_cancel',p_data->>'sku',jsonb_build_object('reason',reason_n,'count',count_n));return jsonb_build_object('affected',count_n);
 end if;
 select * into o from public.zb_orders where order_system_version=4 and order_number=p_data->>'number' and (p_action like 'admin_%' or user_id=p_actor) for update;
 if not found then raise exception 'ORDER_NOT_FOUND';end if;
 if p_action in ('cancel','admin_cancel') then
  if o.status='pending' and o.expires_at<=clock_timestamp() then perform public.zb_order4_expire(o.user_id);
  elsif o.status='pending' then
   reason_n:=case when p_action='cancel' then 'user_cancelled' else trim(p_data->>'reason') end;
   if coalesce(length(reason_n),0) not between 3 and 300 then raise exception 'REASON_REQUIRED';end if;
   perform set_config('wuxu.order4_transition','on',true);
   update public.zb_orders set status='cancelled',cancelled_at=clock_timestamp(),cancelled_by=p_actor,cancellation_source=case when p_action='cancel' then 'user' else 'admin' end,cancellation_reason=reason_n,status_changed_at=clock_timestamp(),updated_at=clock_timestamp() where id=o.id;
   perform set_config('wuxu.order4_transition','off',true);
   if p_action='admin_cancel' then insert into public.zb_audit(actor,action,target,detail) values(p_actor,'order4_admin_cancel',o.id::text,jsonb_build_object('reason',reason_n));end if;
  end if;
  select * into o from public.zb_orders where id=o.id;
 end if;
 return jsonb_build_object('order',public.zb_order4_view(o),'server_time',clock_timestamp(),'payments_enabled',false,'events',case when p_action like 'admin_%' then (select coalesce(jsonb_agg(to_jsonb(e)-'actor' order by created_at,id),'[]') from public.zb_order_events e where order_id=o.id) else '[]'::jsonb end);
end $$;
revoke all on function public.zb_order4_guard(),public.zb_order4_event(),public.zb_order4_view(public.zb_orders),public.zb_order4_expire(uuid),public.zb_order4_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.zb_order4_guard(),public.zb_order4_event(),public.zb_order4_view(public.zb_orders),public.zb_order4_expire(uuid),public.zb_order4_command(uuid,uuid,text,jsonb) to service_role;
commit;
