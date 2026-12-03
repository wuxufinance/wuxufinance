begin;
do $patch$ declare d text;begin
 d:=pg_get_functiondef('public.zb_payment5_view(public.zb_payment_requests)'::regprocedure);
 d:=replace(d,'p.expires_at','least(p.expires_at,coalesce(p.provider_expires_at,p.expires_at))');execute d;
 d:=pg_get_functiondef('public.zb_payment5_worker(text,jsonb)'::regprocedure);
 d:=replace(d,'t.block_time>o.expires_at','t.block_time>least(o.expires_at,coalesce(p.provider_expires_at,o.expires_at))');
 d:=replace(d,'provider_expires_at=(p_data->>''expires_at'')::timestamptz','provider_expires_at=case when public.zb_payment8_environment()=''live'' then (p_data->>''provider_expires_at'')::timestamptz else (p_data->>''expires_at'')::timestamptz end');execute d;
 d:=pg_get_functiondef('public.zb_payment5_command(uuid,uuid,text,jsonb)'::regprocedure);
 d:=replace(d,'perform set_config(''wuxu.payment5_write'',''on'',true);','perform set_config(''wuxu.payment5_write'',''on'',true); update public.zb_payment_requests set state=''expired'',state_reason=''provider_deadline_elapsed'',updated_at=clock_timestamp() where order_id=o.id and state in (''creating'',''pending'',''confirming'',''insufficient'') and provider_expires_at<=clock_timestamp();');execute d;
d:=pg_get_functiondef('public.zb_fulfill6_process(uuid)'::regprocedure);d:=replace(d,'t.block_time>o.expires_at','t.block_time>least(o.expires_at,coalesce(p.provider_expires_at,o.expires_at))');execute d;
 d:=pg_get_functiondef('public.zb_public_pricing_catalog()'::regprocedure);
 d:=replace(d,'''first_lesson_free'',true,''purchasable'',false','''first_lesson_free'',true,''purchasable'',public.zb_payment8_enabled() and not (s->>''free'')::boolean and coalesce(catalog_enabled,false)');
 d:=replace(d,'''purchasable'',false) order by c.id','''purchasable'',public.zb_payment8_enabled() and coalesce(p.catalog_enabled,false)) order by c.id');
 d:=replace(d,'''enabled'',catalog_enabled,''purchasable'',false','''enabled'',catalog_enabled,''purchasable'',public.zb_payment8_enabled() and catalog_enabled');execute d;
end $patch$;
commit;
