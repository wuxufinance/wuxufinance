create function public.zb_finance_order(p_user uuid,p_product uuid,p_key uuid) returns uuid language plpgsql security invoker set search_path='' as $$
declare p public.zb_products;o public.zb_orders;
begin
 select * into p from public.zb_products where id=p_product and active and currency='USD' and price_minor is not null for share;
 if not found then raise exception 'PRODUCT_NOT_AVAILABLE';end if;
 insert into public.zb_orders(user_id,product_id,request_key,product_name,scope,price_minor,currency,validity_days,billing_snapshot)
 values(p_user,p.id,p_key,p.name,public.zb_scope_normalize(p.scope),p.price_minor,'USD',p.validity_days,jsonb_build_object('product_kind',p.product_kind,'product_revision',p.revision,'period_unit',p.period_unit,'period_count',p.period_count)) returning * into o;
 return o.id;
end $$;
create function public.zb_finance_command(p_actor uuid,p_session uuid,p_action text,p_data jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$
declare me public.zb_profiles;cfg jsonb;i public.zb_crypto_invoices;a public.zb_crypto_addresses;p public.zb_products;o public.zb_orders;m public.zb_memberships;c_id uuid;key_n uuid;amount_n bigint;order_n uuid;rate_n numeric;atomic_n numeric;fingerprint_n jsonb;id_n uuid;
begin
 perform public.zb_auth_session(p_actor,p_session,'check',false);
 select * into me from public.zb_profiles where id=p_actor and status='active';if not found then raise exception 'ACCOUNT_RESTRICTED';end if;
 select value into cfg from public.zb_settings where key='usdt_finance';
 if p_action='finance_account' then
  insert into public.zb_wallets(user_id) values(p_actor) on conflict do nothing;
  return jsonb_build_object('config',jsonb_build_object('enabled',coalesce((cfg->>'enabled')::boolean,false) and coalesce((cfg->>'merchant_verified')::boolean,false),'quote_rate_microusd',cfg->'quote_rate_microusd','quote_expires_at',cfg->'quote_expires_at','topup_min_minor',cfg->'topup_min_minor','topup_max_minor',cfg->'topup_max_minor','policy_version','2026-11-29-crypto-v1'),
   'wallet',(select (to_jsonb(w)-'user_id')||jsonb_build_object('balance_minor',w.balance_minor::text) from public.zb_wallets w where user_id=p_actor),
   'products',(select coalesce(jsonb_agg(to_jsonb(x)-'created_by'-'updated_by' order by name),'[]') from public.zb_products x where active and currency='USD'),
   'invoices',(select coalesce(jsonb_agg((to_jsonb(x)-'user_id'-'request_fingerprint')||jsonb_build_object('usdt_atomic',x.usdt_atomic::text,'rate_microusd',x.rate_microusd::text) order by created_at desc),'[]') from (select * from public.zb_crypto_invoices where user_id=p_actor order by created_at desc limit 100) x),
   'orders',(select coalesce(jsonb_agg(to_jsonb(x)-'user_id'-'request_key'-'confirmed_by'-'confirmation_note'-'refunded_by'-'refund_note' order by created_at desc),'[]') from (select * from public.zb_orders where user_id=p_actor order by created_at desc limit 100) x),
   'ledger',(select coalesce(jsonb_agg(to_jsonb(x) order by created_at desc),'[]') from (select j.id,j.kind,j.amount_minor,j.order_id,j.created_at,coalesce((select e.delta_minor from public.zb_wallet_entries e where e.journal_id=j.id and e.account='user:'||p_actor),0) wallet_delta from public.zb_wallet_journals j where user_id=p_actor order by created_at desc limit 100) x),
   'memberships',(select coalesce(jsonb_agg((to_jsonb(x)-'user_id'-'renewal_consent_id')||jsonb_build_object('active',paid_through>now()) order by created_at desc),'[]') from public.zb_memberships x where user_id=p_actor));
 end if;
 if p_action='finance_invoice_get' then select * into i from public.zb_crypto_invoices where id=(p_data->>'invoice_id')::uuid and user_id=p_actor;if not found then raise exception 'INVOICE_NOT_FOUND';end if;return (to_jsonb(i)-'user_id'-'request_fingerprint')||jsonb_build_object('usdt_atomic',i.usdt_atomic::text,'rate_microusd',i.rate_microusd::text);end if;
 if p_action='finance_invoice_cancel' then
  select * into i from public.zb_crypto_invoices where id=(p_data->>'invoice_id')::uuid and user_id=p_actor for update;if not found then raise exception 'INVOICE_NOT_FOUND';end if;
  if i.state not in ('pending','expired') or i.submitted_txid is not null then raise exception 'INVOICE_STATE';end if;
  update public.zb_crypto_invoices set state='cancelled' where id=i.id;update public.zb_orders set status='cancelled',updated_at=now() where id=i.order_id and status='pending';
  insert into public.zb_audit(actor,action,target) values(p_actor,'crypto_invoice_cancelled',i.id::text);return jsonb_build_object('ok',true);
 end if;
 if p_action='finance_auto_renew' and p_data->>'enabled'='false' then
  update public.zb_memberships set auto_renew=false,updated_at=now() where id=(p_data->>'membership_id')::uuid and user_id=p_actor;
  if not found then raise exception 'INVALID_MEMBERSHIP';end if;insert into public.zb_audit(actor,action,target) values(p_actor,'membership_auto_renew_disabled',p_data->>'membership_id');return jsonb_build_object('ok',true);
 end if;
 if p_action in ('finance_invoice_create','finance_balance_buy','finance_auto_renew') then
  if cfg->>'enabled' is distinct from 'true' or cfg->>'merchant_verified' is distinct from 'true' then raise exception 'PAYMENTS_NOT_CONFIGURED';end if;
  if p_data->>'agreement' is distinct from 'true' or p_data->>'policy_version' is distinct from '2026-11-29-crypto-v1' then raise exception 'CONSENT_REQUIRED';end if;
  if p_action='finance_auto_renew' then
   select * into m from public.zb_memberships where id=(p_data->>'membership_id')::uuid and user_id=p_actor for update;if not found then raise exception 'INVALID_MEMBERSHIP';end if;
   select * into p from public.zb_products where id=m.product_id and active;
   if not found or p.revision<>m.product_revision then raise exception 'PLAN_CHANGED';end if;
   insert into public.zb_payment_consents(user_id,policy_version,context,snapshot) values(p_actor,'2026-11-29-crypto-v1','auto_renew',jsonb_build_object('membership_id',m.id,'product_revision',m.product_revision,'price_minor',m.price_minor,'period_unit',m.period_unit,'period_count',m.period_count,'scope',m.scope,'no_catchup_billing',true)) returning id into c_id;
   update public.zb_memberships set auto_renew=true,renewal_consent_id=c_id,renewal_hold_reason=null,updated_at=now() where id=m.id;
   insert into public.zb_audit(actor,action,target,detail) values(p_actor,'membership_auto_renew_enabled',m.id::text,jsonb_build_object('consent_id',c_id));return jsonb_build_object('ok',true);
  end if;
  key_n:=(p_data->>'request_key')::uuid;perform pg_advisory_xact_lock(hashtextextended('finance:'||p_actor,0));
  if p_data->>'kind'<>'topup' or p_action='finance_balance_buy' then
   select * into p from public.zb_products where id=(p_data->>'product_id')::uuid and active and currency='USD' and price_minor is not null for share;
   if not found then raise exception 'PRODUCT_NOT_AVAILABLE';end if;if p.revision<>(p_data->>'product_revision')::integer then raise exception 'PRODUCT_UPDATED';end if;amount_n:=p.price_minor;
  else amount_n:=(p_data->>'usd_minor')::bigint;if amount_n is null or cfg->>'topup_min_minor' is null or amount_n<(cfg->>'topup_min_minor')::bigint or amount_n>(cfg->>'topup_max_minor')::bigint then raise exception 'INVALID_TOPUP_AMOUNT';end if;end if;
  if p_action='finance_balance_buy' then
   select * into o from public.zb_orders where user_id=p_actor and request_key=key_n;
   if found then if o.product_id<>p.id or o.price_minor<>amount_n or o.payment_provider<>'wallet_usd' then raise exception 'IDEMPOTENCY_CONFLICT';end if;return jsonb_build_object('ok',true,'order_id',o.id,'reused',true);end if;
   insert into public.zb_payment_consents(user_id,policy_version,context,snapshot) values(p_actor,'2026-11-29-crypto-v1','wallet_purchase',jsonb_build_object('product_id',p.id,'product_revision',p.revision,'usd_minor',amount_n)) returning id into c_id;
   order_n:=public.zb_finance_order(p_actor,p.id,key_n);perform public.zb_wallet_post(p_actor,'purchase','order:'||order_n,amount_n,order_n);
   update public.zb_orders set status='paid',payment_provider='wallet_usd',payment_reference=order_n::text,confirmed_at=now(),settlement_verified=true,updated_at=now() where id=order_n;
   perform public.zb_finance_fulfill(order_n);return jsonb_build_object('ok',true,'order_id',order_n);
  end if;
  if p_data->>'network' not in ('TRC20','ERC20') or p_data->>'network' is null then raise exception 'INVALID_NETWORK';end if;
  if p_data->>'kind'<>'topup' and p_data->>'kind' is distinct from p.product_kind then raise exception 'INVALID_PRODUCT_KIND';end if;
  fingerprint_n:=jsonb_build_object('kind',p_data->>'kind','product_id',p.id,'usd_minor',amount_n,'network',p_data->>'network','product_revision',p.revision);
  select * into i from public.zb_crypto_invoices where user_id=p_actor and request_key=key_n;
  if found then if i.request_fingerprint<>fingerprint_n then raise exception 'IDEMPOTENCY_CONFLICT';end if;return (to_jsonb(i)-'user_id'-'request_fingerprint')||jsonb_build_object('usdt_atomic',i.usdt_atomic::text,'rate_microusd',i.rate_microusd::text);end if;
  if (select count(*) from public.zb_crypto_invoices where user_id=p_actor and created_at>now()-interval '1 hour')>=10 or (select count(*) from public.zb_crypto_invoices where user_id=p_actor and state in ('pending','confirming'))>=5 then raise exception 'ORDER_RATE_LIMIT';end if;
  rate_n:=(cfg->>'quote_rate_microusd')::numeric;if rate_n is null or rate_n<=0 or (cfg->>'quote_expires_at')::timestamptz<=now() or cfg->>'quote_expires_at' is null then raise exception 'QUOTE_UNAVAILABLE';end if;
  if p_data->>'chain_checked' is distinct from 'true' or (p_data->>'start_block')::bigint is null then raise exception 'CHAIN_UNAVAILABLE';end if;
  select * into a from public.zb_crypto_addresses where network=p_data->>'network' and allocated_at is null order by created_at,id for update skip locked limit 1;
  if not found then raise exception 'NO_RECEIVING_ADDRESS';end if;
  atomic_n:=ceil(amount_n::numeric*10000000000/rate_n);
  insert into public.zb_payment_consents(user_id,policy_version,context,snapshot) values(p_actor,'2026-11-29-crypto-v1','invoice',fingerprint_n||jsonb_build_object('rate_microusd',rate_n,'usdt_atomic',atomic_n)) returning id into c_id;
  if p_data->>'kind'<>'topup' then order_n:=public.zb_finance_order(p_actor,p.id,key_n);end if;
  id_n:=gen_random_uuid();insert into public.zb_crypto_invoices(id,invoice_no,user_id,kind,product_id,order_id,request_key,request_fingerprint,network,usd_minor,rate_microusd,usdt_atomic,address_id,recipient_address,recipient_hex,token_contract,start_block,consent_id,expires_at)
   values(id_n,'WX-'||replace(id_n::text,'-',''),p_actor,p_data->>'kind',p.id,order_n,key_n,fingerprint_n,a.network,amount_n,rate_n,atomic_n,a.id,a.address,a.address_hex,case a.network when 'TRC20' then 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' else '0xdac17f958d2ee523a2206206994597c13d831ec7' end,(p_data->>'start_block')::bigint,c_id,now()+least(60,greatest(5,(cfg->>'invoice_minutes')::integer))*interval '1 minute') returning * into i;
  update public.zb_crypto_addresses set allocated_at=now() where id=a.id;
  insert into public.zb_audit(actor,action,target,detail) values(p_actor,'crypto_invoice_created',i.id::text,jsonb_build_object('network',i.network,'kind',i.kind,'consent_id',c_id,'usd_minor',amount_n));return (to_jsonb(i)-'user_id'-'request_fingerprint')||jsonb_build_object('usdt_atomic',i.usdt_atomic::text,'rate_microusd',i.rate_microusd::text);
 end if;
 if me.role<>'admin' then raise exception 'ADMIN_REQUIRED';end if;
 if p_action='finance_admin' then return jsonb_build_object('config',cfg,'products',(select coalesce(jsonb_agg(to_jsonb(x) order by updated_at desc),'[]') from public.zb_products x),'pool',(select coalesce(jsonb_agg(jsonb_build_object('network',network,'unused',unused,'allocated',allocated)),'[]') from (select network,count(*) filter(where allocated_at is null) unused,count(*) filter(where allocated_at is not null) allocated from public.zb_crypto_addresses group by network) x),'invoices',(select coalesce(jsonb_agg(to_jsonb(x) order by created_at desc),'[]') from (select * from public.zb_crypto_invoices order by created_at desc limit 200) x),'totals',jsonb_build_object('wallet_liability_minor',(select coalesce(sum(balance_minor),0) from public.zb_wallets),'settlements',(select count(*) from public.zb_chain_settlements),'memberships',(select count(*) from public.zb_memberships),'auto_renewals',(select count(*) from public.zb_memberships where auto_renew)));end if;
 if p_action='finance_pause' then update public.zb_settings set value=value||'{"enabled":false}'::jsonb where key='usdt_finance';insert into public.zb_audit(actor,action,target) values(p_actor,'finance_paused','usdt_finance');return jsonb_build_object('ok',true);end if;
 if p_action='finance_config_save' then
  -- Public admin UI cannot turn on merchant verification or production collection.
  cfg:=cfg||jsonb_build_object('merchant_reference',p_data->>'merchant_reference','quote_rate_microusd',p_data->>'quote_rate_microusd','quote_expires_at',p_data->>'quote_expires_at','topup_min_minor',p_data->'topup_min_minor','topup_max_minor',p_data->'topup_max_minor','invoice_minutes',p_data->'invoice_minutes');
  if (cfg->>'quote_rate_microusd')::numeric<=0 or (cfg->>'topup_min_minor')::bigint<1 or (cfg->>'topup_max_minor')::bigint<(cfg->>'topup_min_minor')::bigint then raise exception 'INVALID_FINANCE_CONFIG';end if;
  update public.zb_settings set value=cfg where key='usdt_finance';insert into public.zb_audit(actor,action,target,detail) values(p_actor,p_action,'usdt_finance',cfg);return jsonb_build_object('ok',true);
 end if;
 if p_action='finance_address_add' then
  if p_data->>'network' not in ('TRC20','ERC20') or p_data->>'address_hex'!~'^[a-f0-9]{40}$' then raise exception 'INVALID_ADDRESS';end if;
  insert into public.zb_crypto_addresses(network,address,address_hex,merchant_reference) values(p_data->>'network',p_data->>'address',p_data->>'address_hex',p_data->>'merchant_reference') on conflict(network,address) do nothing;
  insert into public.zb_audit(actor,action,target,detail) values(p_actor,p_action,p_data->>'network',jsonb_build_object('address',p_data->>'address','merchant_reference',p_data->>'merchant_reference'));return jsonb_build_object('ok',true);
 end if;
 if p_action='finance_product_save' then
  id_n:=coalesce((p_data->>'id')::uuid,gen_random_uuid());select * into p from public.zb_products where id=id_n for update;
  if (found and p.revision<>(p_data->>'expected_revision')::integer) or (not found and (p_data->>'expected_revision')::integer<>0) then raise exception 'PRODUCT_UPDATED';end if;
  insert into public.zb_products(id,name,description,scope,price_minor,currency,validity_days,active,revision,created_by,updated_by,product_kind,period_unit,period_count)
   values(id_n,p_data->>'name',coalesce(p_data->>'description',''),public.zb_scope_normalize(p_data->'scope'),(p_data->>'price_minor')::bigint,'USD',(p_data->>'validity_days')::integer,(p_data->>'active')::boolean,coalesce(p.revision,0)+1,p_actor,p_actor,p_data->>'product_kind',p_data->>'period_unit',(p_data->>'period_count')::integer)
   on conflict(id) do update set name=excluded.name,description=excluded.description,scope=excluded.scope,price_minor=excluded.price_minor,validity_days=excluded.validity_days,active=excluded.active,revision=excluded.revision,updated_by=p_actor,updated_at=now(),product_kind=excluded.product_kind,period_unit=excluded.period_unit,period_count=excluded.period_count;
  insert into public.zb_audit(actor,action,target,detail) values(p_actor,p_action,id_n::text,jsonb_build_object('before',case when p.id is null then null else to_jsonb(p) end,'after',p_data));return jsonb_build_object('ok',true,'id',id_n);
 end if;
 raise exception 'UNKNOWN_ACTION';
end $$;

create function public.zb_crypto_work(p_action text,p_data jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$
declare i public.zb_crypto_invoices;cfg jsonb;result jsonb;m record;
begin
 if p_action='get' then select * into i from public.zb_crypto_invoices where id=(p_data->>'invoice_id')::uuid and user_id=(p_data->>'user_id')::uuid;if not found then raise exception 'INVOICE_NOT_FOUND';end if;return to_jsonb(i)||jsonb_build_object('usdt_atomic',i.usdt_atomic::text,'rate_microusd',i.rate_microusd::text);end if;
 if p_action='observation' then
  select * into i from public.zb_crypto_invoices where id=(p_data->>'invoice_id')::uuid for update;if not found then raise exception 'INVOICE_NOT_FOUND';end if;if i.state in ('paid','cancelled') then return jsonb_build_object('ok',true);end if;
  update public.zb_crypto_invoices set submitted_txid=p_data->>'txid',state=case when p_data->>'state'='review' then 'review' when p_data->>'state'='confirming' then 'confirming' when expires_at<now() then 'expired' else 'pending' end,review_reason=p_data->>'reason',confirmations=coalesce((p_data->>'confirmations')::bigint,0),last_checked_at=now() where id=i.id;return jsonb_build_object('ok',true);
 end if;
 if p_action='pending' then return (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select * from public.zb_crypto_invoices where state in ('pending','confirming','expired') and expires_at>now()-interval '1 day' order by coalesce(last_checked_at,created_at) limit 30) x);end if;
 if p_action='maintenance' then
  update public.zb_crypto_invoices set state='expired' where state='pending' and expires_at<now();
  select value into cfg from public.zb_settings where key='usdt_finance';if cfg->>'enabled' is distinct from 'true' or cfg->>'merchant_verified' is distinct from 'true' then return jsonb_build_object('renewals_enabled',false);end if;
  for m in select id from public.zb_memberships where auto_renew and paid_through<=now() order by paid_through limit 100 loop perform public.zb_membership_renew(m.id);end loop;
  return jsonb_build_object('renewals_enabled',true);
 end if;
 raise exception 'UNKNOWN_ACTION';
end $$;
revoke all on function public.zb_finance_order(uuid,uuid,uuid),public.zb_finance_command(uuid,uuid,text,jsonb),public.zb_crypto_work(text,jsonb) from public,anon,authenticated;
grant execute on function public.zb_finance_order(uuid,uuid,uuid),public.zb_finance_command(uuid,uuid,text,jsonb),public.zb_crypto_work(text,jsonb) to service_role;
