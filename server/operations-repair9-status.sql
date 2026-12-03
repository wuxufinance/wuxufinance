begin;
do $$ declare d text;begin d:=pg_get_functiondef('public.zb_ops7_read(uuid,uuid,text,jsonb)'::regprocedure);d:=replace(d,'''live_transactions'',false','''live_transactions'',public.zb_payment8_enabled()');execute d;end $$;
commit;
