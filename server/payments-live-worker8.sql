-- Authenticated recurring reconciliation. No key values leave the database.
begin;
create extension if not exists pg_net with schema extensions;
revoke all on net.http_request_queue,net._http_response from public,anon,authenticated;
do $$ begin
 if not exists(select 1 from vault.decrypted_secrets where name='wuxu_payment8_worker') then perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'wuxu_payment8_worker','HMAC key for WUXU signed reconciliation',null);end if;
end $$;
revoke all on vault.decrypted_secrets from public,anon,authenticated;
grant usage on schema vault to service_role;
grant select on vault.decrypted_secrets to service_role;
create function public.zb_payment8_worker_authorize(p_timestamp text,p_signature text) returns boolean language plpgsql security invoker set search_path='' as $$ declare k text;begin
 if coalesce(p_timestamp,'') !~ '^[0-9]{10}$' or coalesce(p_signature,'') !~ '^[0-9a-f]{64}$' then return false;end if;
 if abs(extract(epoch from clock_timestamp())-p_timestamp::bigint)>120 then return false;end if;
 select decrypted_secret into k from vault.decrypted_secrets where name='wuxu_payment8_worker';
 return k is not null and p_signature=encode(extensions.hmac('wuxu-payment8-reconcile:'||p_timestamp||':{}',k,'sha256'),'hex');
end $$;
create function public.zb_payment8_enqueue_worker() returns bigint language plpgsql security invoker set search_path='' as $$ declare ts text;k text;sig text;job bigint;begin
 -- A stopped checkout still reconciles historical real payments after authorization.
 if not exists(select 1 from public.zb_settings where key='payments_stage5' and value->>'live_authorized'='true' and value->>'provider'='nowpayments') then return null;end if;
 select decrypted_secret into k from vault.decrypted_secrets where name='wuxu_payment8_worker';if k is null then raise exception 'WORKER_SECRET_NOT_CONFIGURED';end if;
 ts:=floor(extract(epoch from clock_timestamp()))::bigint::text;sig:=encode(extensions.hmac('wuxu-payment8-reconcile:'||ts||':{}',k,'sha256'),'hex');
 select net.http_post(url:='https://rplkepzclatvshvzjejz.supabase.co/functions/v1/payment8-reconcile',body:='{}'::jsonb,headers:=jsonb_build_object('Content-Type','application/json','x-wuxu-timestamp',ts,'x-wuxu-signature',sig),timeout_milliseconds:=5000) into job;return job;
end $$;
create function public.zb_payment8_due() returns jsonb language plpgsql security invoker set search_path='' as $$ declare result jsonb;begin
 perform public.zb_payment5_require_test();perform set_config('wuxu.payment5_write','on',true);
 with due as(select id from public.zb_payment_requests where environment='live' and provider='nowpayments' and provider_payment_id is not null and recipient_address is not null and ((state in ('pending','confirming','insufficient') and coalesce(last_checked_at,created_at)<clock_timestamp()-interval '1 minute') or (state in ('expired','cancelled','superseded') and created_at>clock_timestamp()-interval '7 days' and coalesce(last_checked_at,created_at)<clock_timestamp()-interval '1 hour')) order by coalesce(last_checked_at,created_at),id for update skip locked limit 5),marked as(update public.zb_payment_requests p set last_checked_at=clock_timestamp() from due where p.id=due.id returning p.id) select coalesce(jsonb_agg(id),'[]') into result from marked;return result;
end $$;
revoke all on function public.zb_payment8_worker_authorize(text,text),public.zb_payment8_enqueue_worker(),public.zb_payment8_due() from public,anon,authenticated;
grant execute on function public.zb_payment8_worker_authorize(text,text),public.zb_payment8_enqueue_worker(),public.zb_payment8_due() to service_role;
-- Install inactive; activation is a separate final transaction after deployment verification.
do $$ declare j bigint;begin
 if not exists(select 1 from cron.job where jobname='wuxu-payment8-reconciliation') then
  j:=cron.schedule('wuxu-payment8-reconciliation','* * * * *','select public.zb_payment8_enqueue_worker()');perform cron.alter_job(j,active:=false);
 end if;
end $$;
commit;
