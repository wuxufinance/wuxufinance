begin;
-- Allow authentication round-trips on cold Edge Functions; still bounded below cron interval.
do $$ declare d text;begin
 d:=pg_get_functiondef('public.zb_payment8_enqueue_worker()'::regprocedure);
 d:=replace(d,'''CURLOPT_TIMEOUT_MS'',''5000''','''CURLOPT_TIMEOUT_MS'',''15000''');
 d:=replace(d,'''code'',''WORKER_TRANSPORT_UNAVAILABLE''','''code'',''WORKER_TRANSPORT_UNAVAILABLE'',''sqlstate'',sqlstate');execute d;
end $$;
commit;
