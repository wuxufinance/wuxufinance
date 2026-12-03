begin;
-- A provider notification is only a hold, never proof of funds or authorization.
do $patch$ declare d text;begin
 d:=pg_get_functiondef('public.zb_payment5_view(public.zb_payment_requests)'::regprocedure);
 d:=replace(d,'p.state in (''pending'',''creating'',''confirming'',''insufficient'')','p.state in (''pending'',''creating'')');
 d:=replace(d,'''authorization_started'',false','''authorization_started'',false,''payment_detected'',p.state=''confirming'' or exists(select 1 from public.zb_token_transfers t where t.request_id=p.id and t.canonical and t.amount_atomic>0)');execute d;
 d:=pg_get_functiondef('public.zb_payment5_worker(text,jsonb)'::regprocedure);
 d:=replace(d,'if p_action=''lookup'' then',$code$if p_action='provider_progress' then
 if public.zb_payment8_environment()<>'live' or p_data->>'provider_state' not in ('confirming','confirmed','sending','spending','finished','partially_paid') then raise exception 'INVALID_PAYMENT_REQUEST';end if;
 perform set_config('wuxu.payment5_write','on',true);
 update public.zb_payment_requests set state='confirming',state_reason='PROVIDER_AWAITING_CHAIN_EVIDENCE',updated_at=clock_timestamp() where id=p.id and state in ('pending','confirming');
 return '{"recorded":true}'::jsonb;
 end if;
 if p_action='lookup' then$code$);execute d;
 d:=pg_get_functiondef('public.zb_payment5_command(uuid,uuid,text,jsonb)'::regprocedure);
 d:=replace(d,'if exists(select 1 from public.zb_payment_verified_events where order_id=o.id) then',$code$if exists(select 1 from public.zb_payment_requests q where q.order_id=o.id and (q.state='confirming' or exists(select 1 from public.zb_token_transfers t where t.request_id=q.id and t.canonical and t.amount_atomic>0))) then raise exception 'PAYMENT_IN_PROGRESS';end if;
 if exists(select 1 from public.zb_payment_verified_events where order_id=o.id) then$code$);execute d;
 d:=pg_get_functiondef('public.zb_order4_command(uuid,uuid,text,jsonb)'::regprocedure);
 d:=replace(d,'select * into r from public.zb_order_requests where user_id=p_actor and request_key=key_n;',$code$if exists(select 1 from public.zb_orders prior join public.zb_payment_requests q on q.order_id=prior.id where prior.user_id=p_actor and prior.product_id=product.id and prior.status in ('pending','expired','cancelled') and (q.state='confirming' or exists(select 1 from public.zb_token_transfers t where t.request_id=q.id and t.canonical and t.amount_atomic>0)) and not exists(select 1 from public.zb_rights_cases6 c where c.order_id=prior.id and c.kind='full_refund' and c.verified and c.state='applied')) then raise exception 'PAYMENT_IN_PROGRESS';end if;
 select * into r from public.zb_order_requests where user_id=p_actor and request_key=key_n;$code$);execute d;
end $patch$;
commit;
