-- Incremental stage two. No prices, course payloads, learning records or existing grants are rewritten.
-- Activation is a separate, guarded operation after public artifacts have been verified.
-- Private model backups use an unexposed schema and a dedicated RLS table, never general settings.
create schema wuxu_private;
revoke all on schema wuxu_private from public,anon,authenticated;
grant usage on schema wuxu_private to service_role;
create table wuxu_private.course_assets(course_id integer primary key references public.zb_courses(id),model_source text not null,source_sha256 text not null,created_at timestamptz not null default now());
alter table wuxu_private.course_assets enable row level security;
revoke all on wuxu_private.course_assets from public,anon,authenticated;
grant select,insert on wuxu_private.course_assets to service_role;
alter table public.zb_profiles add column internal_account boolean not null default false;
alter table public.zb_entitlements add column access_kind text not null default 'legacy'
 check(access_kind in ('legacy','lesson','series','membership','internal'));
alter table public.zb_entitlements add column business_ref text;
alter table public.zb_entitlements add column revoked_by uuid references public.zb_profiles(id);
alter table public.zb_entitlements add column revocation_reason text;
alter table public.zb_entitlements add constraint zb_membership_access_30_days check(
 access_kind<>'membership' or (expires_at is not null and expires_at=starts_at+interval '30 days'
 and scope->>'type'='all' and scope->>'include_future'='true'));
create unique index zb_entitlements_business_ref on public.zb_entitlements(business_ref) where business_ref is not null;
insert into public.zb_settings(key,value) values('access_stage2',
 '{"version":2,"enforced":false,"membership_days":30,"checkout_enabled":false}') on conflict do nothing;

create function public.zb_access_class(p_course integer) returns text
language sql stable security invoker set search_path='' as $$
 select case
 when coalesce(payload->>'series','foundations')='foundations'
   and coalesce((payload->>'lesson')::integer,id) between 1 and 40 then 'free'
 when payload->>'series' in ('fund-management','valuation-modeling','global-macro','personal-wealth')
   and (payload->>'lesson')::integer=1 then 'preview'
 when payload->>'series' in ('fund-management','valuation-modeling','global-macro','personal-wealth') then 'paid'
 else 'configured' end from public.zb_courses where id=p_course
$$;
create function public.zb_access_enforced() returns boolean
language sql stable security invoker set search_path='' as $$
 select coalesce((select (value->>'enforced')::boolean from public.zb_settings where key='access_stage2'),false)
$$;

create or replace function public.zb_has_entitlement(p_user uuid,p_course integer) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.zb_entitlements e where e.user_id=p_user
 and e.revoked_at is null and e.starts_at<=now() and (e.expires_at is null or e.expires_at>now())
 and public.zb_scope_contains(e.scope,p_course)
 and (e.source in ('internal','manual') or exists(select 1 from public.zb_orders o
 where o.id=e.order_id and o.user_id=p_user and o.status='paid')))
$$;
create or replace function public.zb_can_learn(p_user uuid,p_course integer) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.zb_courses c left join public.zb_course_access a on a.course_id=c.id
 where c.id=p_course and c.published and
 (case when public.zb_access_enforced() then
  public.zb_access_class(c.id) in ('free','preview') or
  (public.zb_access_class(c.id)='configured' and a.mode='public_free') or
  (p_user is not null and exists(select 1 from public.zb_profiles p where p.id=p_user and p.status='active'
    and (p.role='admin' or public.zb_has_entitlement(p_user,c.id)
    or (public.zb_access_class(c.id)='configured' and coalesce(a.mode,'login_free')='login_free'))))
 else a.mode='public_free' or (p_user is not null and exists(select 1 from public.zb_profiles p
 where p.id=p_user and p.status='active' and (p.role='admin' or coalesce(a.mode,'login_free')='login_free'
 or public.zb_has_entitlement(p_user,p_course)))) end))
$$;

-- Only validated stable series IDs are accepted. Planned series can be granted before publication.
create or replace function public.zb_scope_normalize(p_scope jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare t text:=p_scope->>'type';ids integer[];series text[];future boolean;snapshot integer[];
begin
 if jsonb_typeof(p_scope)<>'object' or t is null or t not in ('course','series','bundle','all')
 or jsonb_typeof(p_scope->'include_future')<>'boolean' or
 jsonb_typeof(coalesce(p_scope->'course_ids','[]'))<>'array' or jsonb_typeof(coalesce(p_scope->'series_ids','[]'))<>'array'
 then raise exception 'INVALID_SCOPE';end if;
 select coalesce(array_agg(distinct value::integer),'{}') into ids from jsonb_array_elements_text(coalesce(p_scope->'course_ids','[]'));
 select coalesce(array_agg(distinct value),'{}') into series from jsonb_array_elements_text(coalesce(p_scope->'series_ids','[]'));
 future:=(p_scope->>'include_future')::boolean;
 if cardinality(ids)>500 or cardinality(series)>20 or
 exists(select 1 from unnest(ids) item where not exists(select 1 from public.zb_courses where id=item and published)) or
 exists(select 1 from unnest(series) item where item not in ('fund-management','valuation-modeling','global-macro','personal-wealth','foundations')
 and not exists(select 1 from public.zb_courses where public.zb_series(id)=item)) or
 (t='course' and (cardinality(ids)<>1 or cardinality(series)<>0 or future)) or
 (t='series' and (cardinality(series)<>1 or cardinality(ids)<>0)) or
 (t='bundle' and cardinality(ids)+cardinality(series)=0) or
 (t='all' and cardinality(ids)+cardinality(series)<>0) then raise exception 'INVALID_SCOPE';end if;
 select coalesce(array_agg(id order by id),'{}') into snapshot from public.zb_courses
 where published and (t='all' or id=any(ids) or public.zb_series(id)=any(series));
 if cardinality(snapshot)=0 and not future then raise exception 'INVALID_SCOPE';end if;
 return jsonb_build_object('type',t,'course_ids',ids,'series_ids',series,'include_future',future,'snapshot_ids',snapshot);
end $$;

create or replace function public.zb_scope_contains(p_scope jsonb,p_course integer) returns boolean
language sql stable security invoker set search_path='' as $$
 select coalesce(((p_scope->'snapshot_ids' @> to_jsonb(array[p_course]))
 or ((p_scope->>'include_future')::boolean and
 (p_scope->>'type'='all' or p_scope->'course_ids' @> to_jsonb(array[p_course])
 or p_scope->'series_ids' @> to_jsonb(array[public.zb_series(p_course)]))))
 and (p_scope->>'type'<>'series' or public.zb_series(p_course) not in ('fund-management','valuation-modeling','global-macro','personal-wealth')
 or exists(select 1 from public.zb_courses where id=p_course and (payload->>'lesson')::integer between 1 and 30)),false)
$$;

create function public.zb_access_status(p_user uuid,p_course integer) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare c public.zb_courses;kind text;ok boolean;reason text;expiry timestamptz;g public.zb_entitlements;
begin
 select * into c from public.zb_courses where id=p_course and published;
 if not found then raise exception 'COURSE_NOT_FOUND';end if;
 kind:=public.zb_access_class(p_course);ok:=public.zb_can_learn(p_user,p_course);
 if kind='free' then reason:='free';elsif kind='preview' then reason:='preview';
 elsif p_user is not null and exists(select 1 from public.zb_profiles where id=p_user and role='admin' and status='active') then reason:='admin';
 else
  select * into g from public.zb_entitlements e where e.user_id=p_user and public.zb_scope_contains(e.scope,p_course)
   and e.revoked_at is null and e.starts_at<=now() and (e.expires_at is null or e.expires_at>now())
   and (e.source in ('internal','manual') or exists(select 1 from public.zb_orders o where o.id=e.order_id and o.user_id=p_user and status='paid'))
   order by e.expires_at desc nulls first,e.created_at limit 1;
  if found then reason:=case when g.access_kind='membership' then 'membership' when g.source='internal' then 'internal' else 'entitlement' end;expiry:=g.expires_at;
  elsif p_user is not null and exists(select 1 from public.zb_entitlements e where e.user_id=p_user and public.zb_scope_contains(e.scope,p_course) and e.revoked_at is null and e.expires_at<=now()) then reason:='expired';
  else reason:='unavailable';end if;
 end if;
 return jsonb_build_object('full',ok,'class',kind,'reason',reason,'expires_at',expiry,'server_time',now(),'checkout_enabled',false,
 'currency','USDT','price_atomic',case when kind in ('free','preview') then '0' else
 (select price_minor::text from public.zb_products where catalog_course_id=p_course and catalog_enabled) end);
end $$;

create or replace function public.zb_course_view(p_course integer,p_user uuid default null) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare c public.zb_courses;a public.zb_course_access;full_access boolean;data jsonb;status jsonb;
begin
 select * into c from public.zb_courses where id=p_course and published;
 if not found then raise exception 'COURSE_NOT_FOUND';end if;
 select * into a from public.zb_course_access where course_id=p_course;
 full_access:=public.zb_can_learn(p_user,p_course);status:=public.zb_access_status(p_user,p_course);
 if full_access then data:=c.payload;
 else data:=jsonb_build_object('id',c.id,'title',c.title,'subtitle',c.payload->'subtitle','series',coalesce(c.payload->>'series','foundations'),
 'lesson',coalesce((c.payload->>'lesson')::integer,c.id),'category',c.payload->'category','description',c.payload->'description',
 'minutes',c.payload->'minutes','keywords',c.payload->'keywords','calculator',c.payload->'calculator',
 'sections',(select coalesce(jsonb_agg(case when s->>'id'=any(coalesce(a.preview_sections,'{}')) then s else
 jsonb_build_object('id',s->'id','title',s->'title','body','','formula','','meaning','') end),'[]') from jsonb_array_elements(c.payload->'sections') s),
 'cases','[]'::jsonb,'quiz','[]'::jsonb,'downloads','[]'::jsonb);end if;
 -- Guest questions are delivered without answers. Stateless grading is still checked by the backend.
 if p_user is null then data:=data||jsonb_build_object('quiz',case when full_access then
 (select coalesce(jsonb_agg(q-'correct'-'explain'),'[]') from jsonb_array_elements(coalesce(c.payload->'quiz','[]')) q) else '[]'::jsonb end);end if;
 return data||jsonb_build_object('revision',c.revision,'locked',not full_access,'section_count',jsonb_array_length(c.payload->'sections'),
 'question_count',jsonb_array_length(c.payload->'quiz'),'access',status||jsonb_build_object('mode',case when public.zb_access_enforced() and status->>'class' in ('free','preview') then 'public_free' when public.zb_access_enforced() and status->>'class'='paid' then 'paid' else coalesce(a.mode,'login_free') end,
 'preview_sections',coalesce(a.preview_sections,'{}')));
end $$;

-- Backend-only dispatcher: identity comes from verified Auth /user, never p_data.user_id.
create function public.zb_access_command(p_actor uuid,p_session uuid,p_action text,p_data jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare me public.zb_profiles;target public.zb_profiles;c public.zb_courses;g public.zb_entitlements;
 uid uuid;cid integer;scope_n jsonb;start_n timestamptz;until_n timestamptz;key_n uuid;result jsonb;q jsonb;answers jsonb;score_n integer:=0;total_n integer:=0;
begin
 if p_actor is not null then
  perform public.zb_auth_session(p_actor,p_session,'check',false);
  select * into me from public.zb_profiles where id=p_actor and status='active';
  if not found then raise exception 'ACCOUNT_RESTRICTED';end if;
 end if;
 if p_action='catalog' then return jsonb_build_object('courses',
  (select coalesce(jsonb_agg(public.zb_course_view(id,p_actor) order by id),'[]') from public.zb_courses where published),
  'sources',coalesce((select value from public.zb_settings where key='sources'),'[]'),'server_time',now());end if;
 if p_action in ('course','download','labs','grade') then
  cid:=(p_data->>'course_id')::integer;
  select * into c from public.zb_courses where id=cid and published;
  if not found then raise exception 'COURSE_NOT_FOUND';end if;
  if p_action='course' then return public.zb_course_view(cid,p_actor);end if;
  if not public.zb_can_learn(p_actor,cid) then raise exception 'COURSE_ACCESS_REQUIRED';end if;
  if p_action='download' then
   if p_data->>'file_id' is distinct from 'workbook' or not exists(select 1 from jsonb_array_elements(coalesce(c.payload->'downloads','[]')) x where x->>'id'='workbook') then raise exception 'FILE_NOT_AVAILABLE';end if;
   select value into result from public.zb_settings where key='course_workbook_'||cid;
   if result is null then raise exception 'FILE_NOT_AVAILABLE';end if;return result;
  end if;
  if p_action='labs' then return jsonb_build_object('course_id',cid,'allowed',true);end if;
  if p_actor is not null then
   return public.zb_command(p_actor,p_session,'stage2:'||p_session::text,'quiz_submit',p_data);
  end if;
  if c.revision<>(p_data->>'course_revision')::integer then raise exception 'COURSE_UPDATED';end if;
  answers:=p_data->'answers';
  for q in select * from jsonb_array_elements(c.payload->'quiz') loop
   total_n:=total_n+1;
   if jsonb_typeof(answers->(q->>'id')) is distinct from 'number' or
    (answers->>(q->>'id'))::numeric<>trunc((answers->>(q->>'id'))::numeric) or
    (answers->>(q->>'id'))::numeric<0 or (answers->>(q->>'id'))::numeric>=jsonb_array_length(q->'options') then raise exception 'QUIZ_INCOMPLETE';end if;
   if (answers->>(q->>'id'))::integer=(q->>'correct')::integer then score_n:=score_n+1;end if;
  end loop;
  return jsonb_build_object('score',score_n,'total',total_n,'feedback',
   (select coalesce(jsonb_agg(jsonb_build_object('id',item->'id','correct',item->'correct','explain',item->'explain')),'[]') from jsonb_array_elements(c.payload->'quiz') item));
 end if;
 if p_actor is null then raise exception 'AUTH_REQUIRED';end if;
 if p_action='summary' then return jsonb_build_object('server_time',now(),'internal_account',me.internal_account,
  'entitlements',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'scope',e.scope,'source',e.source,'access_kind',e.access_kind,
   'starts_at',e.starts_at,'expires_at',e.expires_at,'revoked_at',e.revoked_at,
   'active',e.revoked_at is null and e.starts_at<=now() and (e.expires_at is null or e.expires_at>now())
   and (e.source in ('manual','internal') or exists(select 1 from public.zb_orders o where o.id=e.order_id and o.user_id=p_actor and status='paid')),
   'remaining_seconds',case when e.expires_at is not null then greatest(0,floor(extract(epoch from e.expires_at-now()))) else null end) order by e.created_at desc),'[]') from public.zb_entitlements e where e.user_id=p_actor));end if;
 if me.role<>'admin' then raise exception 'ADMIN_REQUIRED';end if;
 if p_action='users' then return jsonb_build_object('users',(select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]') from
  (select id,email,display_name,role,status,internal_account,created_at from public.zb_profiles where
  coalesce(p_data->>'query','')='' or id::text=trim(p_data->>'query') or email ilike '%'||left(trim(p_data->>'query'),120)||'%' or display_name ilike '%'||left(trim(p_data->>'query'),120)||'%' order by created_at desc limit 100) x));end if;
 if p_action='audit' then return jsonb_build_object('logs',(select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]') from
  (select audit_row.id,audit_row.actor,audit_row.action,audit_row.target,audit_row.detail,audit_row.created_at from public.zb_audit audit_row where audit_row.action like 'access2_%'
   and (coalesce(p_data->>'user_id','')='' or audit_row.target=p_data->>'user_id' or audit_row.detail->>'user_id'=p_data->>'user_id') order by created_at desc limit 100) x));end if;
 if p_action='revoke' then
  select * into g from public.zb_entitlements where id=(p_data->>'entitlement_id')::uuid for update;
  if not found or g.source<>'internal' then raise exception 'INVALID_GRANT';end if;
  if length(trim(coalesce(p_data->>'reason','')))<1 then raise exception 'CONFIRMATION_REQUIRED';end if;
  if g.revoked_at is not null then return jsonb_build_object('ok',true,'reused',true);end if;
  update public.zb_entitlements set revoked_at=now(),revoked_by=p_actor,revocation_reason=left(p_data->>'reason',1000),updated_by=p_actor,updated_at=now() where id=g.id;
  insert into public.zb_audit(actor,action,target,detail) values(p_actor,'access2_revoke',g.id::text,jsonb_build_object('user_id',g.user_id,'reason',left(p_data->>'reason',1000),'scope',g.scope));
  return jsonb_build_object('ok',true);
 end if;
 uid:=(p_data->>'user_id')::uuid;
 select * into target from public.zb_profiles where id=uid for update;
 if not found then raise exception 'USER_NOT_FOUND';end if;
 if p_action='user' then return jsonb_build_object('profile',jsonb_build_object('id',target.id,'email',target.email,'display_name',target.display_name,'role',target.role,'status',target.status,'internal_account',target.internal_account),
  'entitlements',(select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at desc),'[]') from public.zb_entitlements e where user_id=uid),
  'access',(select coalesce(jsonb_agg(jsonb_build_object('course_id',id,'title',title,'status',public.zb_access_status(uid,id)) order by id),'[]') from public.zb_courses where published));end if;
 if length(trim(coalesce(p_data->>'reason','')))<1 then raise exception 'CONFIRMATION_REQUIRED';end if;
 if p_action='internal_set' then
  if target.role='admin' or jsonb_typeof(p_data->'enabled') is distinct from 'boolean' then raise exception 'INVALID_GRANT';end if;
  update public.zb_profiles set internal_account=(p_data->>'enabled')::boolean where id=uid;
  insert into public.zb_audit(actor,action,target,detail) values(p_actor,'access2_internal_set',uid::text,jsonb_build_object('enabled',p_data->'enabled','reason',left(p_data->>'reason',1000)));
  return jsonb_build_object('ok',true);
 end if;
 if p_action='grant' then
  scope_n:=public.zb_scope_normalize(p_data->'scope');
  if scope_n->>'type' not in ('course','series','all') then raise exception 'INVALID_SCOPE';end if;
  if scope_n->>'type'='series' and scope_n->>'include_future'<>'true' then raise exception 'INVALID_SCOPE';end if;
  start_n:=coalesce((p_data->>'starts_at')::timestamptz,now());until_n:=(p_data->>'expires_at')::timestamptz;
  if until_n is not null and (until_n<=start_n or until_n<=now()) then raise exception 'INVALID_EXPIRY';end if;
  key_n:=(p_data->>'request_key')::uuid;if key_n is null then raise exception 'INVALID_GRANT';end if;
  perform pg_advisory_xact_lock(hashtextextended('access2:'||key_n,0));
  select a.detail into result from public.zb_audit a where a.actor=p_actor and a.action='access2_grant' and a.target=key_n::text;
  if found then
   if result->>'user_id'<>uid::text or result->'scope'<>scope_n or result->>'expires_at' is distinct from p_data->>'expires_at' then raise exception 'INVALID_GRANT';end if;
   return jsonb_build_object('ok',true,'entitlement_id',result->'entitlement_id','reused',true);
  end if;
  insert into public.zb_entitlements(user_id,source,scope,starts_at,expires_at,created_by,updated_by,note,access_kind)
   values(uid,'internal',scope_n,start_n,until_n,p_actor,p_actor,left(p_data->>'reason',1000),'internal') returning * into g;
  insert into public.zb_audit(actor,action,target,detail) values(p_actor,'access2_grant',key_n::text,
   jsonb_build_object('user_id',uid,'entitlement_id',g.id,'scope',scope_n,'starts_at',start_n,'expires_at',p_data->>'expires_at','reason',left(p_data->>'reason',1000)));
  return jsonb_build_object('ok',true,'entitlement_id',g.id);
 end if;
 raise exception 'UNKNOWN_ACTION';
end $$;

-- Browser roles have neither table access nor privileged RPC execution. All calls go through verified Edge code.
revoke all on function public.zb_access_class(integer),public.zb_access_enforced(),public.zb_access_status(uuid,integer),public.zb_access_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.zb_access_class(integer),public.zb_access_enforced(),public.zb_access_status(uuid,integer),public.zb_access_command(uuid,uuid,text,jsonb) to service_role;
revoke all on public.zb_entitlements,public.zb_profiles,public.zb_courses,public.zb_settings,public.zb_course_access from public,anon,authenticated;
alter table public.zb_entitlements enable row level security;
alter table public.zb_profiles enable row level security;

