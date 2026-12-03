-- Keep signed request headers out of pg_net's shared extension queues.
begin;
create extension if not exists http with schema extensions;
create or replace function public.zb_payment8_enqueue_worker() returns bigint language plpgsql security invoker set search_path='' as $$ declare ts text;k text;sig text;status_n int;begin
 if not exists(select 1 from public.zb_settings where key='payments_stage5' and value->>'live_authorized'='true' and value->>'provider'='nowpayments') then return null;end if;
 select decrypted_secret into k from vault.decrypted_secrets where name='wuxu_payment8_worker';if k is null then raise exception 'WORKER_SECRET_NOT_CONFIGURED';end if;
 ts:=floor(extract(epoch from clock_timestamp()))::bigint::text;sig:=encode(extensions.hmac('wuxu-payment8-reconcile:'||ts||':{}',k,'sha256'),'hex');
 perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS','5000');
 perform extensions.http_set_curlopt('CURLOPT_FOLLOWLOCATION','0');
 select status into status_n from extensions.http(('POST','https://rplkepzclatvshvzjejz.supabase.co/functions/v1/payment8-reconcile',array[extensions.http_header('x-wuxu-timestamp',ts),extensions.http_header('x-wuxu-signature',sig)],'application/json','{}')::extensions.http_request);
 if status_n not in (202,429) then insert into public.zb_audit(action,target,detail) values('payment8_worker_http_failed','reconcile',jsonb_build_object('http_status',status_n));end if;
 return status_n;
exception when others then
 insert into public.zb_audit(action,target,detail) values('payment8_worker_http_failed','reconcile',jsonb_build_object('code','WORKER_TRANSPORT_UNAVAILABLE'));return null;
end $$;
revoke all on function public.zb_payment8_enqueue_worker() from public,anon,authenticated;
grant execute on function public.zb_payment8_enqueue_worker() to service_role;
commit;
