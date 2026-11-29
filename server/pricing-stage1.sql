-- Stage 1: public prices only. No access rules, orders, payments or memberships
-- are activated. Legacy financial products remain compatible and separate.
alter table public.zb_products add column catalog_sku text;
alter table public.zb_products add column catalog_kind text check(catalog_kind in ('lesson','series','monthly_membership'));
alter table public.zb_products add column catalog_series_id text;
alter table public.zb_products add column catalog_course_id integer references public.zb_courses(id);
alter table public.zb_products add column catalog_enabled boolean not null default false;
alter table public.zb_products add column amount_scale integer not null default 2;
alter table public.zb_products add column unit_price_minor bigint;
alter table public.zb_products add column membership_days integer;
create unique index zb_products_catalog_sku on public.zb_products(catalog_sku) where catalog_sku is not null;
create unique index zb_products_catalog_course on public.zb_products(catalog_course_id) where catalog_course_id is not null;
create unique index zb_products_catalog_series on public.zb_products(catalog_series_id) where catalog_kind='series';
alter table public.zb_products drop constraint zb_products_currency_check;
alter table public.zb_products add constraint zb_products_currency_check check(currency in ('CNY','GBP','USD','EUR','USDT'));
alter table public.zb_products drop constraint zb_products_price_minor_check;
alter table public.zb_products add constraint zb_products_price_minor_check check(price_minor between 1 and case when currency='USDT' then 1000000000000 else 100000000 end);
alter table public.zb_products add constraint zb_products_amount_scale check(
 (currency='USDT' and amount_scale=6) or (currency<>'USDT' and amount_scale=2));
alter table public.zb_products add constraint zb_products_catalog_boundary check(
 (catalog_sku is null and catalog_kind is null and not catalog_enabled and currency<>'USDT')
 or (catalog_sku is not null and catalog_kind is not null and currency='USDT' and not active
   and price_minor is not null
   and ((catalog_kind='lesson' and catalog_course_id is not null and catalog_series_id is not null and product_kind='course' and unit_price_minor is null and membership_days is null)
     or (catalog_kind='series' and catalog_course_id is null and catalog_series_id is not null and product_kind='course' and unit_price_minor is not null and unit_price_minor>0 and membership_days is null)
     or (catalog_kind='monthly_membership' and catalog_sku='membership:site-monthly' and catalog_course_id is null and catalog_series_id is null and product_kind='membership' and membership_days is not null and membership_days=30 and period_unit='day' and period_count=30 and validity_days=30 and unit_price_minor is null))));

-- Reuse the private settings table for the series plan and pricing rules.
insert into public.zb_settings(key,value) values('pricing_catalog_v1',jsonb_build_object(
 'version',1,'stage',1,'currency','USDT','amount_scale',6,'checkout_enabled',false,
 'updated_at',now(),'free_foundations',true,'free_first_lesson',true,
 'series',jsonb_build_array(
   jsonb_build_object('id','foundations','name','金融经济学基础总课程','planned_lessons',40,'free',true,'flagship',false),
   jsonb_build_object('id','fund-management','name','专业基金经理与资产管理实战课程','planned_lessons',30,'free',false,'flagship',true),
   jsonb_build_object('id','valuation-modeling','name','企业估值与并购建模实战课程','planned_lessons',30,'free',false,'flagship',false),
   jsonb_build_object('id','global-macro','name','全球宏观投资研究实战课程','planned_lessons',30,'free',false,'flagship',false),
   jsonb_build_object('id','personal-wealth','name','专业个人投资者与长期财富管理实战课程','planned_lessons',30,'free',false,'flagship',false)
 )));

-- Old USD/CNY admin endpoints must not edit or accidentally activate USDT prices.
create function public.zb_pricing_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if (new.catalog_sku is not null or (tg_op='UPDATE' and old.catalog_sku is not null))
    and current_user='service_role' and current_setting('wuxu.pricing_write',true) is distinct from 'on'
 then raise exception 'PRICING_CATALOG_MANAGED';end if;
 if tg_op='UPDATE' and old.catalog_sku is not null then
  if new.catalog_sku is distinct from old.catalog_sku or new.catalog_kind is distinct from old.catalog_kind or new.catalog_course_id is distinct from old.catalog_course_id then raise exception 'PRICING_ID_IMMUTABLE';end if;
  new.revision:=old.revision+1;new.updated_at:=now();
 end if;
 return new;
end $$;
create trigger zb_pricing_guard before insert or update on public.zb_products for each row execute function public.zb_pricing_guard();
create function public.zb_pricing_audit() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.catalog_sku is not null then
  insert into public.zb_audit(actor,action,target,detail) values(new.updated_by,'pricing_product_'||lower(tg_op),new.id::text,
    jsonb_build_object('sku',new.catalog_sku,'revision',new.revision,'database_role',current_user,
    'before',case when tg_op='UPDATE' then jsonb_build_object('name',old.name,'price_minor',old.price_minor::text,'unit_price_minor',old.unit_price_minor::text,'currency',old.currency,'scale',old.amount_scale,'enabled',old.catalog_enabled,'membership_days',old.membership_days) else null end,
    'after',jsonb_build_object('name',new.name,'price_minor',new.price_minor::text,'unit_price_minor',new.unit_price_minor::text,'currency',new.currency,'scale',new.amount_scale,'enabled',new.catalog_enabled,'membership_days',new.membership_days)));
 end if;return new;
end $$;
create trigger zb_pricing_audit after insert or update on public.zb_products for each row execute function public.zb_pricing_audit();

insert into public.zb_products(name,description,scope,price_minor,currency,active,product_kind,
 catalog_sku,catalog_kind,catalog_series_id,catalog_enabled,amount_scale,unit_price_minor)
select s.name,'正式定价展示；规划30讲，已发布讲数由课程数据实时统计。购买服务尚未开放。',
 jsonb_build_object('type','series','series_ids',jsonb_build_array(s.id),'course_ids','[]'::jsonb,'include_future',false,'snapshot_ids','[]'::jsonb),
 s.price,'USDT',false,'course','series:'||s.id,'series',s.id,true,6,s.unit_price
from (values
 ('fund-management','专业基金经理与资产管理实战课程',399000000::bigint,19900000::bigint),
 ('valuation-modeling','企业估值与并购建模实战课程',299000000::bigint,14900000::bigint),
 ('global-macro','全球宏观投资研究实战课程',259000000::bigint,12900000::bigint),
 ('personal-wealth','专业个人投资者与长期财富管理实战课程',199000000::bigint,9900000::bigint)
) as s(id,name,price,unit_price);
insert into public.zb_products(name,description,scope,price_minor,currency,active,product_kind,
 catalog_sku,catalog_kind,catalog_enabled,amount_scale,membership_days,period_unit,period_count,validity_days)
values('戊戌全站月度会员','79.9 USDT，30天。当前仅建立商品数据，不购买、不发放会员或处理续费。',
 '{"type":"all","course_ids":[],"series_ids":[],"include_future":false,"snapshot_ids":[]}',79900000,'USDT',false,'membership',
 'membership:site-monthly','monthly_membership',true,6,30,'day',30,30);

-- Only already published, non-preview professional lessons have paid SKUs.
-- Unpublishing hides a SKU without deleting its ID or audit history.
create function public.zb_sync_pricing_lessons(p_course integer default null) returns void
language plpgsql security invoker set search_path='' as $$
declare prior_flag text:=current_setting('wuxu.pricing_write',true);
begin
 perform set_config('wuxu.pricing_write','on',true);
 update public.zb_products p set catalog_enabled=false
 where p.catalog_kind='lesson' and p.catalog_enabled and (p_course is null or p.catalog_course_id=p_course)
 and not exists(select 1 from public.zb_courses c join public.zb_products s
   on s.catalog_kind='series' and s.catalog_series_id=c.payload->>'series' and s.catalog_enabled
   where c.id=p.catalog_course_id and c.published and coalesce((c.payload->>'lesson')::integer,c.id)>1);
 insert into public.zb_products(name,description,scope,price_minor,currency,active,product_kind,
   catalog_sku,catalog_kind,catalog_series_id,catalog_course_id,catalog_enabled,amount_scale)
 select c.title,'已发布单讲正式价格；购买服务尚未开放。',
   jsonb_build_object('type','course','course_ids',jsonb_build_array(c.id),'series_ids','[]'::jsonb,'include_future',false,'snapshot_ids',jsonb_build_array(c.id)),
   s.unit_price_minor,'USDT',false,'course','lesson:'||c.id,'lesson',s.catalog_series_id,c.id,true,6
 from public.zb_courses c join public.zb_products s on s.catalog_kind='series' and s.catalog_series_id=c.payload->>'series' and s.catalog_enabled
 where c.published and coalesce((c.payload->>'lesson')::integer,c.id)>1 and (p_course is null or c.id=p_course)
 on conflict(catalog_sku) where catalog_sku is not null do update
   set name=excluded.name,price_minor=excluded.price_minor,catalog_series_id=excluded.catalog_series_id,catalog_enabled=true
   where (zb_products.name,zb_products.price_minor,zb_products.catalog_series_id,zb_products.catalog_enabled)
     is distinct from (excluded.name,excluded.price_minor,excluded.catalog_series_id,true);
 perform set_config('wuxu.pricing_write',coalesce(prior_flag,''),true);
end $$;
select public.zb_sync_pricing_lessons();
create function public.zb_pricing_course_sync() returns trigger language plpgsql security invoker set search_path='' as $$
begin perform public.zb_sync_pricing_lessons(new.id);return new;end $$;
create trigger zb_pricing_course_sync after insert or update of title,published,payload on public.zb_courses
 for each row execute function public.zb_pricing_course_sync();

-- Deliberately return only public fields. Browser roles still cannot read the
-- underlying private tables, owner IDs or permission scopes.
create function public.zb_public_pricing_catalog() returns jsonb
language sql stable security invoker set search_path='' as $$
with cfg as(select value from public.zb_settings where key='pricing_catalog_v1'),
series_rows as(
 select s,ord,p.id,p.catalog_enabled,p.price_minor,p.unit_price_minor,
  (select count(*) from public.zb_courses c where c.published and coalesce(c.payload->>'series','foundations')=s->>'id') as published_lessons
 from cfg,jsonb_array_elements(value->'series') with ordinality as a(s,ord)
 left join public.zb_products p on p.catalog_kind='series' and p.catalog_series_id=s->>'id'
)
select jsonb_build_object('version',1,'stage',1,'currency','USDT','amount_scale',6,'checkout_enabled',false,
 'updated_at',(select greatest((value->>'updated_at')::timestamptz,(select max(updated_at) from public.zb_products where catalog_sku is not null)) from cfg),
 'series',(select jsonb_agg(jsonb_build_object('id',s->>'id','name',s->>'name',
   'planned_lessons',(s->>'planned_lessons')::integer,'published_lessons',published_lessons,
   'is_free',(s->>'free')::boolean,'flagship',(s->>'flagship')::boolean,
   'product_id',id,'enabled',coalesce(catalog_enabled,(s->>'free')::boolean),
   'lesson_price_atomic',case when (s->>'free')::boolean then '0' else unit_price_minor::text end,
   'series_price_atomic',case when (s->>'free')::boolean then '0' else price_minor::text end,
   'first_lesson_free',true,'purchasable',false) order by ord) from series_rows),
 'lessons',(select coalesce(jsonb_agg(jsonb_build_object('course_id',c.id,'series_id',coalesce(c.payload->>'series','foundations'),
   'lesson',coalesce((c.payload->>'lesson')::integer,c.id),'name',c.title,'published',c.published,
   'pricing_class',case when coalesce(c.payload->>'series','foundations')='foundations' then 'free' when coalesce((c.payload->>'lesson')::integer,c.id)=1 then 'preview' else 'paid' end,
   'price_atomic',case when coalesce(c.payload->>'series','foundations')='foundations' or coalesce((c.payload->>'lesson')::integer,c.id)=1 then '0' else p.price_minor::text end,
   'product_id',p.id,'enabled',case when coalesce(c.payload->>'series','foundations')='foundations' or coalesce((c.payload->>'lesson')::integer,c.id)=1 then true else coalesce(p.catalog_enabled,false) end,
   'purchasable',false) order by c.id),'[]')
   from public.zb_courses c left join public.zb_products p on p.catalog_course_id=c.id and p.catalog_kind='lesson'
   where c.published and exists(select 1 from series_rows s where s.s->>'id'=coalesce(c.payload->>'series','foundations'))),
 'products',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'sku',p.catalog_sku,'name',p.name,
   'type',p.catalog_kind,'series_id',p.catalog_series_id,'course_id',p.catalog_course_id,
   'price_atomic',p.price_minor::text,'currency',p.currency,'amount_scale',p.amount_scale,'is_free',false,
   'enabled',p.catalog_enabled,'checkout_enabled',false,'membership_days',p.membership_days,
   'created_at',p.created_at,'updated_at',p.updated_at,'revision',p.revision) order by p.catalog_sku),'[]')
   from public.zb_products p where p.catalog_sku is not null and p.catalog_enabled
   and (p.catalog_kind<>'lesson' or exists(select 1 from public.zb_courses c where c.id=p.catalog_course_id and c.published and coalesce((c.payload->>'lesson')::integer,c.id)>1 and c.payload->>'series'=p.catalog_series_id))),
 'membership',(select jsonb_build_object('id',id,'name',name,'price_atomic',price_minor::text,'currency',currency,'days',membership_days,'enabled',catalog_enabled,'purchasable',false) from public.zb_products where catalog_sku='membership:site-monthly'))
$$;
revoke all on function public.zb_pricing_guard(),public.zb_pricing_audit(),public.zb_sync_pricing_lessons(integer),
 public.zb_pricing_course_sync(),public.zb_public_pricing_catalog() from public,anon,authenticated;
grant execute on function public.zb_pricing_guard(),public.zb_pricing_audit(),public.zb_sync_pricing_lessons(integer),
 public.zb_pricing_course_sync(),public.zb_public_pricing_catalog() to service_role;
-- Existing RLS and service-only grants on products/settings/courses/audit remain.
