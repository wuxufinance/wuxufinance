begin;
-- Durable jobs to re-query existing allocations. No payment creation, paid event, or authorization.
create function public.zb_payment9_seed_recovery() returns jsonb language plpgsql security invoker set search_path='' as $$declare a record;count_n int:=0;hash_n text;begin
 perform public.zb_payment5_require_test();
 for a in select x.* from public.zb_payment8_allocations x join public.zb_payment_requests p on p.id=x.request_id where p.environment='live' and p.provider='nowpayments' and p.provider_payment_id is null and not exists(select 1 from public.zb_payment9_inbox i where i.event_key='recovery:'||x.provider_payment_id) order by x.received_at limit 5 loop
  -- Identifier-only job hash; it is not a signature or financial proof.
  hash_n:=md5('recovery:'||a.provider_payment_id)||md5(a.request_id::text);
  insert into public.zb_payment9_inbox(event_key,payload_hash,provider_payment_id,order_ref,pay_currency,source,signature_valid) values('recovery:'||a.provider_payment_id,hash_n,a.provider_payment_id,a.request_id::text,a.pay_currency,'provider_query',false) on conflict do nothing;
  count_n:=count_n+1;
 end loop;return jsonb_build_object('queued',count_n);
end $$;
revoke all on function public.zb_payment9_seed_recovery() from public,anon,authenticated;
grant execute on function public.zb_payment9_seed_recovery() to service_role;
commit;
