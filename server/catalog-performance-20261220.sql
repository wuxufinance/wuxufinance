-- Opt-in compact catalog; existing callers retain their exact response.
create function public.zb_course_catalog_item(p_course integer,p_user uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare c public.zb_courses;a public.zb_course_access;status jsonb;
begin
 select * into c from public.zb_courses where id=p_course and published;
 if not found then raise exception 'COURSE_NOT_FOUND';end if;
 select * into a from public.zb_course_access where course_id=p_course;
 status:=public.zb_access_status(p_user,p_course);
 return jsonb_build_object('id',c.id,'title',c.title,'subtitle',coalesce(c.payload->'subtitle','""'::jsonb),
 'series',coalesce(c.payload->>'series','foundations'),'series_title',c.payload->'series_title',
 'lesson',coalesce((c.payload->>'lesson')::integer,c.id),'category',c.payload->'category','description',c.payload->'description',
 'minutes',c.payload->'minutes','keywords',coalesce(c.payload->'keywords','[]'::jsonb),'calculator',c.payload->'calculator',
 'sections',(select coalesce(jsonb_agg(jsonb_build_object('id',s->'id','title',s->'title','body','','formula','','meaning','') order by ord),'[]') from jsonb_array_elements(c.payload->'sections') with ordinality as x(s,ord)),
 'cases','[]'::jsonb,'quiz','[]'::jsonb,'downloads','[]'::jsonb,'catalog_only',true,
 'revision',c.revision,'locked',not (status->>'full')::boolean,'section_count',jsonb_array_length(c.payload->'sections'),
 'question_count',jsonb_array_length(c.payload->'quiz'),'access',status||jsonb_build_object('mode',case when public.zb_access_enforced() and status->>'class' in ('free','preview') then 'public_free' when public.zb_access_enforced() and status->>'class'='paid' then 'paid' else coalesce(a.mode,'login_free') end,
 'preview_sections',coalesce(a.preview_sections,'{}')));
end $$;
revoke all on function public.zb_course_catalog_item(integer,uuid) from public,anon,authenticated;
grant execute on function public.zb_course_catalog_item(integer,uuid) to service_role;

CREATE OR REPLACE FUNCTION public.zb_course_view(p_course integer, p_user uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare c public.zb_courses;a public.zb_course_access;full_access boolean;data jsonb;status jsonb;
begin
 select * into c from public.zb_courses where id=p_course and published;
 if not found then raise exception 'COURSE_NOT_FOUND';end if;
 select * into a from public.zb_course_access where course_id=p_course;
 status:=public.zb_access_status(p_user,p_course);full_access:=(status->>'full')::boolean;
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
end $function$
;
CREATE OR REPLACE FUNCTION public.zb_access_command(p_actor uuid, p_session uuid, p_action text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare me public.zb_profiles;target public.zb_profiles;c public.zb_courses;g public.zb_entitlements;
 uid uuid;cid integer;scope_n jsonb;start_n timestamptz;until_n timestamptz;key_n uuid;result jsonb;q jsonb;answers jsonb;score_n integer:=0;total_n integer:=0;
begin
 if p_actor is not null then
  perform public.zb_auth_session(p_actor,p_session,'check',false);
  select * into me from public.zb_profiles where id=p_actor and status='active';
  if not found then raise exception 'ACCOUNT_RESTRICTED';end if;
 end if;
 if p_action='catalog' then return jsonb_build_object('courses',
  (select coalesce(jsonb_agg(case when p_data->>'format'='metadata-v1' then public.zb_course_catalog_item(id,p_actor) else public.zb_course_view(id,p_actor) end order by id),'[]') from public.zb_courses where published),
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
   and (e.source in ('manual','internal') or public.zb_fulfill6_purchase_valid(e.order_id,p_actor)),
   'purchase_valid',public.zb_fulfill6_purchase_valid(e.order_id,p_actor),'remaining_seconds',case when e.expires_at is not null then greatest(0,floor(extract(epoch from e.expires_at-now()))) else null end) order by e.created_at desc),'[]') from public.zb_entitlements e where e.user_id=p_actor));end if;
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
end $function$
;
