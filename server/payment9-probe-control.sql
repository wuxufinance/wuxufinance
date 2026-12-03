begin;
create function public.zb_payment9_probe_record(p_network text,p_result jsonb default null) returns jsonb language plpgsql security invoker set search_path='' as $$begin
 if p_network not in ('TRC20','ERC20') then raise exception 'INVALID_NETWORK';end if;
 perform pg_advisory_xact_lock(hashtextextended('payment9:probe:'||p_network,0));
 if p_result is null then
  if exists(select 1 from public.zb_audit where action='payment9_probe_claim' and target=p_network) then return '{"allowed":false}'::jsonb;end if;
  insert into public.zb_audit(action,target,detail) values('payment9_probe_claim',p_network,'{"owner_authorized":true,"funds_transfer":false,"business_order":false}');return '{"allowed":true}'::jsonb;
 end if;
 if pg_column_size(p_result)>4000 then raise exception 'INVALID_REQUEST';end if;
 insert into public.zb_audit(action,target,detail) values('payment9_probe_result',p_network,p_result);return '{"recorded":true}'::jsonb;
end $$;
revoke all on function public.zb_payment9_probe_record(text,jsonb) from public,anon,authenticated;
grant execute on function public.zb_payment9_probe_record(text,jsonb) to service_role;
-- The first authorised TRC20 request returned an unparseable response; do not repeat it blindly.
select public.zb_payment9_probe_record('TRC20');
select public.zb_payment9_probe_record('TRC20','{"result":"unparseable_response","provider_id_unknown":true,"retry_performed":false}');
commit;
