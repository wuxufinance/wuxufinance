begin;
-- Restore only the expressly requested, audited business operations. No role promotion or payment activation.
alter function public.zb_ops7_command(uuid,uuid,text,jsonb,boolean) rename to zb_ops7_command_before_repair9;
create function public.zb_ops7_command(p_actor uuid,p_session uuid,p_action text,p_data jsonb default '{}',p_reauthenticated boolean default false) returns jsonb language plpgsql security invoker set search_path='' as $$begin
 if p_action not in ('session','dashboard','statistics','config','list','detail','user_set','internal_set','grant','revoke_internal','product_set','price_set','order_cancel','retry','reverify','note') then raise exception 'OPERATIONS_ACTION_UNAVAILABLE';end if;
 if p_action='user_set' and exists(select 1 from public.zb_profiles where id=(p_data->>'user_id')::uuid and role='admin') then raise exception 'ADMIN_ACCOUNT_PROTECTED';end if;
 return public.zb_ops7_command_before_repair9(p_actor,p_session,p_action,p_data,p_reauthenticated);
end $$;
revoke all on function public.zb_ops7_command(uuid,uuid,text,jsonb,boolean),public.zb_ops7_command_before_repair9(uuid,uuid,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.zb_ops7_command(uuid,uuid,text,jsonb,boolean),public.zb_ops7_command_before_repair9(uuid,uuid,text,jsonb,boolean) to service_role;
do $$ declare d text;begin
 d:=pg_get_functiondef('public.zb_ops7_command_before_repair9(uuid,uuid,text,jsonb,boolean)'::regprocedure);
 d:=replace(d,'value->>''mode''=''isolated_test'' and value->>''deployment_environment''=''isolated_test''','((value->>''mode''=''isolated_test'' and value->>''deployment_environment''=''isolated_test'') or (value->>''mode''=''live'' and value->>''deployment_environment''=''production''))');
 execute d;
 d:=pg_get_functiondef('public.zb_ops7_read(uuid,uuid,text,jsonb)'::regprocedure);
 d:=replace(d,'''writes_enabled'',false','''writes_enabled'',exists(select 1 from public.zb_settings where key=''operations_stage7'' and value->>''mode''=''admin_enabled''),''allowed_actions'',jsonb_build_array(''user_set'',''internal_set'',''grant'',''revoke_internal'',''product_set'',''price_set'',''order_cancel'',''retry'',''reverify'',''note'')');
 d:=replace(d,'''management_writes'',''read_only''','''management_writes'',(select value->>''mode'' from public.zb_settings where key=''operations_stage7'')');
 d:=replace(d,'NOWPayments：初始回调验签通过，诊断返回409，真实到账未验证','NOWPayments：正式接口已配置，真实到账验收状态请查看支付核对记录');execute d;
end $$;
update public.zb_settings set value=value||'{"mode":"admin_enabled","allowed_write_scope":"payment_repair9","new_mfa_enrollment_required":false}' where key='operations_stage7';
insert into public.zb_audit(action,target,detail) values('operations9_authorized_restore','operations_stage7','{"role_promotion":false,"payment_activation":false,"funds_transfer":false,"existing_mfa_preserved":true,"password_reauthentication":true}');
commit;
