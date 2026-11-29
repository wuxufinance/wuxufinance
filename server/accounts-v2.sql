-- Incremental account upgrade. Apply after the existing access-schema/access-command.
-- No course bodies, revisions, existing learner records or passwords are rewritten.
alter table public.zb_profiles add column email_state text not null default 'unverified' check(email_state in ('unverified','verified'));
alter table public.zb_profiles add column email_verified_at timestamptz;
alter table public.zb_profiles add column terms_version text;
alter table public.zb_profiles add column privacy_version text;
alter table public.zb_profiles add column consented_at timestamptz;
alter table public.zb_profiles add column session_valid_after timestamptz not null default '1970-01-01';
alter table public.zb_profiles add column last_login_at timestamptz;
update public.zb_profiles p set last_login_at=u.last_sign_in_at from auth.users u where u.id=p.id;
grant select(created_at,raw_app_meta_data) on auth.users to service_role;
grant select(created_at) on auth.sessions to service_role;

create table public.zb_auth_limits(bucket text primary key,window_start timestamptz not null,requests integer not null);
create table public.zb_auth_challenges(id uuid primary key,purpose text not null check(purpose in ('register','login','password')),answer_hash text not null check(length(answer_hash)=64),created_at timestamptz not null default now(),expires_at timestamptz not null,consumed_at timestamptz);
create index zb_auth_challenges_expiry on public.zb_auth_challenges(expires_at);
create table public.zb_login_logs(id bigint generated always as identity primary key,user_id uuid references public.zb_profiles(id),session_id uuid,event text not null,success boolean not null,browser text not null default '',device text not null default '',network_hash text not null default '',reason text not null default '',created_at timestamptz not null default now());
create index zb_login_logs_user_time on public.zb_login_logs(user_id,created_at desc);
create index zb_login_logs_time on public.zb_login_logs(created_at desc);
create table public.zb_account_sessions(session_id uuid primary key,user_id uuid not null references public.zb_profiles(id),remember boolean not null default false,expires_at timestamptz not null,revoked_at timestamptz,created_at timestamptz not null default now());
create index zb_account_sessions_user on public.zb_account_sessions(user_id,created_at desc);
alter table public.zb_auth_limits enable row level security;
alter table public.zb_auth_challenges enable row level security;
alter table public.zb_login_logs enable row level security;
alter table public.zb_account_sessions enable row level security;
revoke all on public.zb_auth_limits,public.zb_auth_challenges,public.zb_login_logs from public,anon,authenticated;
revoke all on public.zb_account_sessions from public,anon,authenticated;
grant all on public.zb_auth_limits,public.zb_auth_challenges,public.zb_login_logs to service_role;
grant all on public.zb_account_sessions to service_role;
grant usage,select on sequence public.zb_login_logs_id_seq to service_role;

-- Manual course authorization is distinct from internal free grants and verified purchase.
do $$ declare c record; begin
 for c in select conname from pg_constraint where conrelid='public.zb_entitlements'::regclass and contype='c' and pg_get_constraintdef(oid) like '%source%' loop
  execute format('alter table public.zb_entitlements drop constraint %I',c.conname);
 end loop;
end $$;
alter table public.zb_entitlements add constraint zb_entitlements_source_v2 check(source in ('purchase','internal','manual'));
alter table public.zb_entitlements add constraint zb_entitlements_order_v2 check((source='purchase' and order_id is not null) or (source in ('internal','manual') and order_id is null));

create or replace function public.zb_has_entitlement(p_user uuid,p_course integer) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.zb_entitlements e where e.user_id=p_user and e.revoked_at is null and e.starts_at<=now() and (e.expires_at is null or e.expires_at>now()) and public.zb_scope_contains(e.scope,p_course)
 and (e.source in ('internal','manual') or exists(select 1 from public.zb_orders o where o.id=e.order_id and o.user_id=p_user and o.status='paid')))
$$;

create function public.zb_auth_rate(p_buckets text[],p_limits integer[],p_seconds integer[]) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare i integer; n integer; win timestamptz; retry_n integer:=0; allowed_n boolean:=true; first_block boolean:=false;
begin
 if cardinality(p_buckets)<>cardinality(p_limits) or cardinality(p_limits)<>cardinality(p_seconds) or cardinality(p_buckets)>8 then raise exception 'INVALID_RATE'; end if;
 for i in 1..cardinality(p_buckets) loop
  if p_seconds[i]<1 or p_limits[i]<1 then raise exception 'INVALID_RATE'; end if;
  win:=to_timestamp(floor(extract(epoch from now())/p_seconds[i])*p_seconds[i]);
  insert into public.zb_auth_limits(bucket,window_start,requests) values(p_buckets[i],win,1)
   on conflict(bucket) do update set requests=case when public.zb_auth_limits.window_start=win then public.zb_auth_limits.requests+1 else 1 end,window_start=win returning requests into n;
  if n>p_limits[i] then allowed_n:=false;retry_n:=greatest(retry_n,ceil(extract(epoch from win+p_seconds[i]*interval '1 second'-now()))::integer);if n=p_limits[i]+1 then first_block:=true;end if;end if;
 end loop;
 delete from public.zb_auth_limits where window_start<now()-interval '2 days';
 delete from public.zb_auth_challenges where expires_at<now();
 delete from public.zb_login_logs where created_at<now()-interval '30 days';
 return jsonb_build_object('allowed',allowed_n,'retry_after',retry_n,'first_block',first_block);
end $$;
create function public.zb_auth_challenge(p_action text,p_id uuid,p_purpose text,p_hash text default '') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare c public.zb_auth_challenges; ok boolean;
begin
 if p_purpose not in ('register','login','password') or length(p_hash)<>64 then raise exception 'INVALID_CHALLENGE';end if;
 if p_action='issue' then
  insert into public.zb_auth_challenges(id,purpose,answer_hash,expires_at) values(p_id,p_purpose,p_hash,now()+interval '3 minutes');return jsonb_build_object('ok',true);
 end if;
 select * into c from public.zb_auth_challenges where id=p_id for update;
 if not found then return jsonb_build_object('ok',false);end if;
 ok:=c.purpose=p_purpose and c.answer_hash=p_hash and c.expires_at>now() and c.consumed_at is null;
 update public.zb_auth_challenges set consumed_at=now() where id=p_id and consumed_at is null;
 return jsonb_build_object('ok',ok);
end $$;
create function public.zb_auth_profile(p_user uuid,p_name text,p_terms text default null,p_privacy text default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare u record;p public.zb_profiles;
begin
 select id,email,created_at from auth.users where id=p_user and deleted_at is null into u;
 if not found then raise exception 'AUTH_REQUIRED';end if;
 if not exists(select 1 from public.zb_profiles where id=p_user) and (p_terms is null or p_privacy is null) then raise exception 'AGREEMENT_REQUIRED';end if;
 insert into public.zb_profiles(id,email,display_name,role,status,signup_source,device_approval_required,email_state,terms_version,privacy_version,consented_at,created_at)
 values(u.id,lower(trim(u.email)),left(coalesce(nullif(trim(p_name),''),'学习者'),80),'student','active','self_signup',false,'unverified',p_terms,p_privacy,case when p_terms is not null and p_privacy is not null then now() else null end,u.created_at)
 on conflict(id) do nothing;
 select * into p from public.zb_profiles where id=p_user;
 insert into public.zb_learning(user_id) values(p_user) on conflict do nothing;
 return jsonb_build_object('id',p.id,'email_state',p.email_state,'status',p.status);
end $$;
create function public.zb_auth_log(p_user uuid,p_session uuid,p_event text,p_success boolean,p_browser text,p_device text,p_network text,p_reason text default '') returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 insert into public.zb_login_logs(user_id,session_id,event,success,browser,device,network_hash,reason)
 values(p_user,p_session,left(p_event,40),p_success,left(p_browser,30),left(p_device,30),left(p_network,64),left(p_reason,80));return jsonb_build_object('ok',true);
end $$;
create function public.zb_auth_session(p_user uuid,p_session uuid,p_action text,p_remember boolean default false) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare p public.zb_profiles;
begin
 select * into p from public.zb_profiles where id=p_user;
 if not found then raise exception 'AUTH_REQUIRED';end if;
 if p_action='logout' then
  insert into public.zb_account_sessions(session_id,user_id,expires_at,revoked_at) values(p_session,p_user,now(),now()) on conflict(session_id) do update set revoked_at=now() where public.zb_account_sessions.user_id=p_user;
  return jsonb_build_object('ok',true);
 end if;
 if p.status<>'active' then raise exception 'ACCOUNT_RESTRICTED';end if;
 if not exists(select 1 from auth.sessions where id=p_session and user_id=p_user and created_at>p.session_valid_after and (not_after is null or not_after>now())) then raise exception 'SESSION_EXPIRED';end if;
 insert into public.zb_account_sessions(session_id,user_id,remember,expires_at) values(p_session,p_user,p_remember,now()+case when p_remember then interval '7 days' else interval '12 hours' end) on conflict do nothing;
 if exists(select 1 from public.zb_account_sessions where session_id=p_session and (user_id<>p_user or revoked_at is not null or expires_at<=now())) then raise exception 'SESSION_EXPIRED';end if;
 if p_action='login' then update public.zb_profiles set last_login_at=now() where id=p_user;end if;
 return jsonb_build_object('ok',true,'expires_at',(select expires_at from public.zb_account_sessions where session_id=p_session));
end $$;

create function public.zb_account_command(p_actor uuid,p_session uuid,p_action text,p_data jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare p public.zb_profiles;t public.zb_profiles;e public.zb_entitlements;uid uuid;ids uuid[];scope_n jsonb;until_n timestamptz;result jsonb;key_n uuid;role_n text;status_n text;
begin
 select * into p from public.zb_profiles where id=p_actor and status='active';
 if not found then raise exception 'ACCOUNT_RESTRICTED';end if;
 if p_action='account_details' then
  return jsonb_build_object('profile',to_jsonb(p)-'session_valid_after','learning_revision',(select revision from public.zb_learning where user_id=p_actor),
   'attempts',(select coalesce(jsonb_agg(to_jsonb(a)-'user_id'-'answers' order by created_at desc),'[]') from public.zb_attempts a where user_id=p_actor),
   'security',(select coalesce(jsonb_agg(jsonb_build_object('event',event,'success',success,'browser',browser,'device',device,'created_at',created_at) order by created_at desc),'[]') from (select * from public.zb_login_logs where user_id=p_actor and created_at>now()-interval '30 days' order by created_at desc limit 20) l));
 end if;
 if p_action='password_changed' then
  update public.zb_profiles set session_valid_after=now() where id=p_actor;
  insert into public.zb_audit(actor,action,target) values(p_actor,'password_changed',p_actor::text);return jsonb_build_object('ok',true);
 end if;
 if p.role<>'admin' then raise exception 'ADMIN_REQUIRED';end if;
 if p_action='account_overview' then
  return jsonb_build_object('users',(select count(*) from public.zb_profiles),'ordinary',(select count(*) from public.zb_profiles where role='student'),
   'manual_users',(select count(distinct user_id) from public.zb_entitlements where source in ('manual','purchase') and revoked_at is null and (expires_at is null or expires_at>now())),
   'internal_users',(select count(distinct user_id) from public.zb_entitlements where source='internal' and revoked_at is null and (expires_at is null or expires_at>now())),
   'blocked',(select count(*) from public.zb_profiles where status='blocked'),'new_7d',(select count(*) from public.zb_profiles where created_at>now()-interval '7 days'),
   'learners',(select count(*) from public.zb_learning where revision>0),'active_7d',(select count(*) from public.zb_profiles where last_seen_at>now()-interval '7 days'),
   'grants',(select count(*) from public.zb_entitlements),'active_grants',(select count(*) from public.zb_entitlements where revoked_at is null and starts_at<=now() and (expires_at is null or expires_at>now())),
   'course_access',(select coalesce(jsonb_agg(to_jsonb(a) order by course_id),'[]') from public.zb_course_access a),
   'series',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title) order by id),'[]') from (select public.zb_series(id) id,coalesce(max(payload->>'series_title'),public.zb_series(id)) title from public.zb_courses where published group by public.zb_series(id)) s));
 end if;
 if p_action='users_query' then
   return jsonb_build_object('users',(select coalesce(jsonb_agg(to_jsonb(x) order by created_at desc),'[]') from (select u.id,u.email,u.display_name,u.role,u.status,u.email_state,u.created_at,u.last_seen_at,u.last_login_at,
   (select count(*) from public.zb_entitlements ent_row where ent_row.user_id=u.id and ent_row.revoked_at is null and (ent_row.expires_at is null or ent_row.expires_at>now())) grants
   from public.zb_profiles u where (coalesce(p_data->>'query','')='' or u.id::text ilike '%'||(p_data->>'query')||'%' or u.email ilike '%'||(p_data->>'query')||'%' or u.display_name ilike '%'||(p_data->>'query')||'%')
   and (coalesce(p_data->>'role','')='' or u.role=p_data->>'role') and (coalesce(p_data->>'status','')='' or u.status=p_data->>'status')
   order by u.created_at desc limit 200 offset coalesce((p_data->>'offset')::integer,0)) x),'limit',200);
 end if;
 if p_action='user_permissions' then
  uid:=(p_data->>'user_id')::uuid;
  if not exists(select 1 from public.zb_profiles where id=uid) then raise exception 'USER_NOT_FOUND';end if;
  return jsonb_build_object('profile',(select to_jsonb(u)-'session_valid_after' from public.zb_profiles u where id=uid),
   'entitlements',(select coalesce(jsonb_agg(to_jsonb(ent_row) order by created_at desc),'[]') from public.zb_entitlements ent_row where user_id=uid),
   'access',(select coalesce(jsonb_agg(jsonb_build_object('course_id',id,'title',title,'full',public.zb_can_learn(uid,id)) order by id),'[]') from public.zb_courses where published));
 end if;
 if p_action='security_logs' then
  return jsonb_build_object('logs',(select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'user_id',l.user_id,'event',l.event,'success',l.success,'browser',l.browser,'device',l.device,'reason',l.reason,'created_at',l.created_at,
    'session_active',exists(select 1 from auth.sessions s join public.zb_profiles u on u.id=s.user_id where s.id=l.session_id and s.user_id=l.user_id and u.status='active' and s.created_at>u.session_valid_after and (s.not_after is null or s.not_after>now()) and not exists(select 1 from public.zb_account_sessions a where a.session_id=s.id and (a.revoked_at is not null or a.expires_at<=now())))) order by l.created_at desc),'[]')
    from (select * from public.zb_login_logs where created_at>now()-interval '30 days' and (coalesce(p_data->>'user_id','')='' or user_id=(p_data->>'user_id')::uuid) order by created_at desc limit 200) l));
 end if;
 if p_action in ('user_status_set','user_role_set') then
  perform pg_advisory_xact_lock(hashtextextended('account-admin-roles',0));
  uid:=(p_data->>'user_id')::uuid;select * into t from public.zb_profiles where id=uid for update;
  if not found then raise exception 'USER_NOT_FOUND';end if;
  if uid=p_actor then raise exception 'KEEP_OWN_ACCESS';end if;
  if p_action='user_role_set' then
   role_n:=p_data->>'role';if role_n not in ('student','admin') or p_data->>'reauthenticated'<>'true' then raise exception 'REAUTH_REQUIRED';end if;
   if t.role='admin' and role_n<>'admin' and (select count(*) from public.zb_profiles where role='admin' and status='active')<=1 then raise exception 'KEEP_OWN_ACCESS';end if;
   update public.zb_profiles set role=role_n,session_valid_after=now() where id=uid;
  else
   status_n:=p_data->>'status';if status_n not in ('active','blocked') then raise exception 'INVALID_ACCOUNT';end if;
   update public.zb_profiles set status=status_n,session_valid_after=now() where id=uid;
  end if;
  insert into public.zb_audit(actor,action,target,detail) values(p_actor,p_action,uid::text,jsonb_build_object('before_role',t.role,'before_status',t.status,'role',role_n,'status',status_n,'note',p_data->>'note'));
  return jsonb_build_object('ok',true);
 end if;
 if p_action='entitlement_batch' then
  select array_agg(distinct value::uuid) into ids from jsonb_array_elements_text(p_data->'user_ids');
  if cardinality(ids) is null or cardinality(ids)<1 or cardinality(ids)>100 or p_data->>'source' not in ('manual','internal') then raise exception 'INVALID_GRANT';end if;
  if exists(select 1 from unnest(ids) x where not exists(select 1 from public.zb_profiles where id=x)) then raise exception 'USER_NOT_FOUND';end if;
  scope_n:=public.zb_scope_normalize(p_data->'scope');until_n:=(p_data->>'expires_at')::timestamptz;
  if until_n is not null and until_n<=now() then raise exception 'INVALID_EXPIRY';end if;
  key_n:=(p_data->>'request_key')::uuid;
  perform pg_advisory_xact_lock(hashtextextended(key_n::text,0));
  select detail into result from public.zb_audit where actor=p_actor and action='entitlement_batch' and target=key_n::text;
  if found then return jsonb_build_object('ok',true,'reused',true);end if;
  foreach uid in array ids loop
   insert into public.zb_entitlements(user_id,source,scope,expires_at,created_by,updated_by,note) values(uid,p_data->>'source',scope_n,until_n,p_actor,p_actor,coalesce(p_data->>'note',''));
  end loop;
  insert into public.zb_audit(actor,action,target,detail) values(p_actor,p_action,key_n::text,jsonb_build_object('user_ids',ids,'source',p_data->>'source','scope',scope_n,'expires_at',until_n,'note',p_data->>'note'));
  return jsonb_build_object('ok',true,'users',cardinality(ids));
 end if;
 if p_action='entitlement_revoke_batch' then
  select array_agg(distinct value::uuid order by value::uuid) into ids from jsonb_array_elements_text(p_data->'entitlement_ids');
  if cardinality(ids) is null or cardinality(ids)<1 or cardinality(ids)>100 then raise exception 'INVALID_GRANT';end if;
  if exists(select 1 from unnest(ids) item where not exists(select 1 from public.zb_entitlements ent_row where ent_row.id=item and ent_row.source in ('manual','internal'))) then raise exception 'INVALID_GRANT';end if;
  foreach uid in array ids loop perform public.zb_account_command(p_actor,p_session,'entitlement_revoke',jsonb_build_object('entitlement_id',uid,'note',p_data->>'note'));end loop;
  return jsonb_build_object('ok',true,'grants',cardinality(ids));
 end if;
 if p_action in ('entitlement_extend','entitlement_revoke') then
  select * into e from public.zb_entitlements where id=(p_data->>'entitlement_id')::uuid for update;
  if not found or e.source not in ('manual','internal') then raise exception 'INVALID_GRANT';end if;
  if p_action='entitlement_revoke' then
   if e.revoked_at is not null then return jsonb_build_object('ok',true);end if;
   update public.zb_entitlements set revoked_at=now(),updated_at=now(),updated_by=p_actor where id=e.id;
  else
   until_n:=(p_data->>'expires_at')::timestamptz;
   if e.revoked_at is not null or e.expires_at is null or (until_n is not null and until_n<=greatest(now(),e.expires_at)) then raise exception 'INVALID_EXPIRY';end if;
   update public.zb_entitlements set expires_at=until_n,updated_at=now(),updated_by=p_actor where id=e.id;
  end if;
  insert into public.zb_audit(actor,action,target,detail) values(p_actor,p_action,e.id::text,jsonb_build_object('before',to_jsonb(e),'expires_at',until_n,'note',p_data->>'note'));
  return jsonb_build_object('ok',true);
 end if;
 raise exception 'UNKNOWN_ACTION';
end $$;
revoke all on function public.zb_auth_rate(text[],integer[],integer[]),public.zb_auth_challenge(text,uuid,text,text),public.zb_auth_profile(uuid,text,text,text),public.zb_auth_log(uuid,uuid,text,boolean,text,text,text,text),public.zb_auth_session(uuid,uuid,text,boolean),public.zb_account_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.zb_auth_rate(text[],integer[],integer[]),public.zb_auth_challenge(text,uuid,text,text),public.zb_auth_profile(uuid,text,text,text),public.zb_auth_log(uuid,uuid,text,boolean,text,text,text,text),public.zb_auth_session(uuid,uuid,text,boolean),public.zb_account_command(uuid,uuid,text,jsonb) to service_role;

create or replace function public.zb_scope_normalize(p_scope jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare t text:=p_scope->>'type'; ids integer[]; series text[]; future boolean; snapshot integer[];
begin
 if jsonb_typeof(p_scope)<>'object' or t is null or t not in ('course','series','bundle','all')
   or jsonb_typeof(p_scope->'include_future')<>'boolean' then raise exception 'INVALID_SCOPE'; end if;
 if jsonb_typeof(coalesce(p_scope->'course_ids','[]'))<>'array'
   or jsonb_typeof(coalesce(p_scope->'series_ids','[]'))<>'array' then raise exception 'INVALID_SCOPE'; end if;
 select coalesce(array_agg(distinct value::integer),'{}') into ids
   from jsonb_array_elements_text(coalesce(p_scope->'course_ids','[]'));
 select coalesce(array_agg(distinct value),'{}') into series
   from jsonb_array_elements_text(coalesce(p_scope->'series_ids','[]'));
 future:=(p_scope->>'include_future')::boolean;
 if cardinality(ids)>500 or cardinality(series)>20
   or exists(select 1 from unnest(ids) x where not exists(select 1 from public.zb_courses where id=x and published))
   or exists(select 1 from unnest(series) x where not exists(select 1 from public.zb_courses sc where sc.published and public.zb_series(sc.id)=x))
   or (t='course' and (cardinality(ids)<>1 or cardinality(series)<>0 or future))
   or (t='series' and (cardinality(series)<>1 or cardinality(ids)<>0))
   or (t='bundle' and cardinality(ids)+cardinality(series)=0)
   or (t='all' and cardinality(ids)+cardinality(series)<>0) then raise exception 'INVALID_SCOPE'; end if;
 select coalesce(array_agg(id order by id),'{}') into snapshot from public.zb_courses
 where published and (t='all' or id=any(ids) or public.zb_series(id)=any(series));
 if cardinality(snapshot)=0 then raise exception 'INVALID_SCOPE'; end if;
 return jsonb_build_object('type',t,'course_ids',ids,'series_ids',series,'include_future',future,'snapshot_ids',snapshot);
end $$;
