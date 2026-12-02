-- Apply only after full browser/role acceptance. Does not enable payments.
begin;
-- Retire old unpaginated management calls and direct mutation paths. Learner actions remain intact.
alter function public.zb_command(uuid,uuid,text,text,jsonb) rename to zb_command_before_ops7;
create function public.zb_command(p_actor uuid,p_session uuid,p_device text,p_action text,p_data jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$ begin
 if p_action not in ('session_check','status','courses','state_get','state_save','quiz_submit','access_check','course_download','my_account','account_details','password_changed','admin_check') then raise exception 'USE_OPERATIONS_CONSOLE';end if;
 if p_action='admin_check' then perform public.zb_ops7_authorize(p_actor,p_session,'courses');end if;
 return public.zb_command_before_ops7(p_actor,p_session,p_device,p_action,p_data);end $$;
alter function public.zb_order4_command(uuid,uuid,text,jsonb) rename to zb_order4_command_before_ops7;
create function public.zb_order4_command(p_actor uuid,p_session uuid,p_action text,p_data jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$ begin
 if p_action like 'admin_%' then
  perform public.zb_ops7_authorize(p_actor,p_session,'finance');
  if p_action not in ('admin_list','admin_get','admin_jobs') and current_setting('wuxu.ops7_context',true) is distinct from 'on' then raise exception 'USE_OPERATIONS_CONSOLE';end if;
 end if;
 return public.zb_order4_command_before_ops7(p_actor,p_session,p_action,p_data);end $$;
revoke all on function public.zb_order4_command(uuid,uuid,text,jsonb),public.zb_order4_command_before_ops7(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.zb_order4_command(uuid,uuid,text,jsonb),public.zb_order4_command_before_ops7(uuid,uuid,text,jsonb) to service_role;
alter function public.zb_payment5_command(uuid,uuid,text,jsonb) rename to zb_payment5_command_before_ops7;
create function public.zb_payment5_command(p_actor uuid,p_session uuid,p_action text,p_data jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$ begin
 if p_action like 'admin_%' then
  perform public.zb_ops7_authorize(p_actor,p_session,'finance');
  if p_action not in ('admin_list','admin_get','admin_jobs') and current_setting('wuxu.ops7_context',true) is distinct from 'on' then raise exception 'USE_OPERATIONS_CONSOLE';end if;
 end if;
 return public.zb_payment5_command_before_ops7(p_actor,p_session,p_action,p_data);end $$;
revoke all on function public.zb_payment5_command(uuid,uuid,text,jsonb),public.zb_payment5_command_before_ops7(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.zb_payment5_command(uuid,uuid,text,jsonb),public.zb_payment5_command_before_ops7(uuid,uuid,text,jsonb) to service_role;
alter function public.zb_fulfill6_command(uuid,uuid,text,jsonb) rename to zb_fulfill6_command_before_ops7;
create function public.zb_fulfill6_command(p_actor uuid,p_session uuid,p_action text,p_data jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$ begin
 if p_action like 'admin_%' then
  perform public.zb_ops7_authorize(p_actor,p_session,'rights');
  if p_action not in ('admin_list','admin_get','admin_jobs') and current_setting('wuxu.ops7_context',true) is distinct from 'on' then raise exception 'USE_OPERATIONS_CONSOLE';end if;
 end if;
 return public.zb_fulfill6_command_before_ops7(p_actor,p_session,p_action,p_data);end $$;
revoke all on function public.zb_fulfill6_command(uuid,uuid,text,jsonb),public.zb_fulfill6_command_before_ops7(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.zb_fulfill6_command(uuid,uuid,text,jsonb),public.zb_fulfill6_command_before_ops7(uuid,uuid,text,jsonb) to service_role;

update public.zb_settings set value=jsonb_set(value,'{mode}','"admin_enabled"') where key='operations_stage7';
commit;
