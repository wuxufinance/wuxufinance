begin;
-- pgsql-http does not expose CURLOPT_FOLLOWLOCATION as a runtime option.
-- The fixed first-party endpoint returns 202/401/429 directly; reject every redirect status.
do $$ declare d text;begin
 d:=pg_get_functiondef('public.zb_payment8_enqueue_worker()'::regprocedure);
 d:=replace(d,'perform extensions.http_set_curlopt(''CURLOPT_FOLLOWLOCATION'',''0'');','');execute d;
end $$;
commit;
