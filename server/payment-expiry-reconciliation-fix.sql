begin;
CREATE OR REPLACE FUNCTION public.zb_payment8_due()
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ declare result jsonb;begin
 perform public.zb_payment5_require_test();perform set_config('wuxu.payment5_write','on',true);

 -- Expire unobserved requests locally without losing their provider linkage or late-arrival polling.
 update public.zb_payment_requests set state='expired',state_reason='payment_deadline_elapsed',updated_at=clock_timestamp()
 where environment='live' and provider='nowpayments' and state='pending'
 and least(expires_at,coalesce(provider_expires_at,expires_at))<=clock_timestamp();
 with due as(select id from public.zb_payment_requests where environment='live' and provider='nowpayments' and provider_payment_id is not null and recipient_address is not null and ((state in ('pending','confirming','insufficient') and coalesce(last_checked_at,created_at)<clock_timestamp()-interval '1 minute') or (state in ('expired','cancelled','superseded') and created_at>clock_timestamp()-interval '7 days' and coalesce(last_checked_at,created_at)<clock_timestamp()-interval '1 hour')) order by coalesce(last_checked_at,created_at),id for update skip locked limit 5),marked as(update public.zb_payment_requests p set last_checked_at=clock_timestamp() from due where p.id=due.id returning p.id) select coalesce(jsonb_agg(id),'[]') into result from marked;return result;
end $function$
;
commit;

