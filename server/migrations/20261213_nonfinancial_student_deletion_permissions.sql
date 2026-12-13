do $guard$
begin
if exists(select 1 from pg_proc where oid='public.zb_admin_delete_user(uuid,uuid,text,uuid)'::regprocedure and (proconfig is distinct from array['search_path=""'] or pg_get_userbyid(proowner)<>'postgres' or exists(select from aclexplode(coalesce(proacl,acldefault('f',proowner))) a where a.grantee not in (proowner,'service_role'::regrole)))) then raise exception 'unsafe function permissions'; end if;
end;$guard$;
alter function public.zb_admin_delete_user(uuid,uuid,text,uuid) security definer;
