-- Minimal return-value adapter. Preserve the existing implementation without redeploying commercial code.
-- No order, refund, price-edit or collection-setting mutation is enabled by this stage.
alter function public.zb_commerce(uuid,text,jsonb) rename to zb_commerce_before_access2;
create function public.zb_commerce(p_actor uuid,p_action text,p_data jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 if p_action in ('order_create','order_confirm','order_close','order_refund','product_save','email_delivery_update') then
  raise exception 'FEATURE_DISABLED';
 end if;
 result:=public.zb_commerce_before_access2(p_actor,p_action,p_data);
 if p_action='my_account' then
  result:=jsonb_set(result,'{entitlements}',
   coalesce((select jsonb_agg(e-'revoked_by'-'revocation_reason'-'business_ref') from jsonb_array_elements(result->'entitlements') e),'[]'));
 end if;
 return result;
end $$;
revoke all on function public.zb_commerce(uuid,text,jsonb),public.zb_commerce_before_access2(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.zb_commerce(uuid,text,jsonb),public.zb_commerce_before_access2(uuid,text,jsonb) to service_role;

