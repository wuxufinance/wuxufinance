CREATE OR REPLACE FUNCTION public.zb_admin_delete_user(p_actor uuid, p_session uuid, p_device text, p_target uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare t public.zb_profiles%rowtype; f record; found_ref boolean;
begin
perform public.zb_command(p_actor,p_session,p_device,'admin_check','{}'::jsonb);
if p_actor=p_target then raise exception 'KEEP_OWN_ACCESS'; end if;
select * into t from public.zb_profiles where id=p_target for update;
if not found then raise exception 'USER_NOT_FOUND'; end if;
if t.role is distinct from 'student' then raise exception 'KEEP_OWN_ACCESS'; end if;
-- Only on explicit admin confirmation. Locks prevent a concurrent balance change.
perform 1 from public.zb_wallets where user_id=p_target for update;
perform 1 from public.zb_entitlements where user_id=p_target for update;
if exists(select 1 from public.zb_wallets where user_id=p_target and balance_minor is distinct from 0)
or exists(select 1 from public.zb_entitlements where user_id=p_target and
(source is null or source not in ('manual','internal') or order_id is not null or access_kind is null or access_kind='membership' or business_ref like 'stage6:%'))
then raise exception 'DELETE_LINKED_ACCOUNT'; end if;
-- All other foreign keys, including journals, subscriptions, orders and purchases, block deletion.
for f in select n.nspname as ns,c.relname as tbl,a.attname as col from pg_catalog.pg_constraint k join pg_catalog.pg_class c on c.oid=k.conrelid join pg_catalog.pg_namespace n on n.oid=c.relnamespace join pg_catalog.pg_attribute a on a.attrelid=c.oid and a.attnum=k.conkey[1] where k.contype='f' and k.confrelid='public.zb_profiles'::regclass and not (n.nspname='public' and c.relname in ('zb_devices','zb_learning','zb_attempts','zb_account_sessions','zb_login_logs','zb_wallets','zb_entitlements') and a.attname='user_id')
and not (n.nspname='public' and c.relname='zb_audit' and a.attname='actor') loop
execute format('select exists(select 1 from %I.%I where %I=$1)',f.ns,f.tbl,f.col) into found_ref using p_target;
if found_ref then raise exception 'DELETE_LINKED_ACCOUNT'; end if;
end loop;
delete from public.zb_entitlements where user_id=p_target and source in ('manual','internal') and order_id is null and access_kind<>'membership';
delete from public.zb_wallets where user_id=p_target and balance_minor=0;
delete from public.zb_audit where actor=p_target or target=p_target::text;
delete from public.zb_attempts where user_id=p_target;
delete from public.zb_account_sessions where user_id=p_target;
delete from public.zb_login_logs where user_id=p_target;
delete from auth.users where id=p_target;
if not found then raise exception 'USER_NOT_FOUND'; end if;
return jsonb_build_object('ok',true);
end;$function$;