create function public.zb_wallet_post(p_user uuid,p_kind text,p_key text,p_amount bigint,p_order uuid default null) returns uuid
language plpgsql security invoker set search_path='' as $$
declare j public.zb_wallet_journals; balance_n bigint;delta_n bigint;
begin
 if p_kind not in ('topup','purchase','renewal') or p_amount<=0 then raise exception 'INVALID_AMOUNT';end if;
 insert into public.zb_wallets(user_id) values(p_user) on conflict do nothing;
 select balance_minor into balance_n from public.zb_wallets where user_id=p_user for update;
 select * into j from public.zb_wallet_journals where user_id=p_user and request_key=p_key;
 if found then if j.kind<>p_kind or j.amount_minor<>p_amount or j.order_id is distinct from p_order then raise exception 'IDEMPOTENCY_CONFLICT';end if;return j.id;end if;
 delta_n:=case when p_kind='topup' then p_amount else -p_amount end;
 if balance_n+delta_n<0 then raise exception 'INSUFFICIENT_BALANCE';end if;
 insert into public.zb_wallet_journals(user_id,kind,request_key,amount_minor,order_id) values(p_user,p_kind,p_key,p_amount,p_order) returning * into j;
 insert into public.zb_wallet_entries(journal_id,account,delta_minor) values(j.id,'user:'||p_user,delta_n),(j.id,case when p_kind='topup' then 'usdt_clearing' else 'course_revenue' end,-delta_n);
 update public.zb_wallets set balance_minor=balance_n+delta_n,updated_at=now() where user_id=p_user;
 return j.id;
end $$;
create function public.zb_period_end(p_anchor timestamptz,p_unit text,p_count integer,p_cycle integer) returns timestamptz
language plpgsql stable security invoker set search_path='' as $$begin
 if p_count<1 or p_cycle<1 or p_cycle>100000 or p_unit not in ('day','month','year') then raise exception 'INVALID_PERIOD';end if;
 return p_anchor+case p_unit when 'day' then make_interval(days=>p_count*p_cycle) when 'month' then make_interval(months=>p_count*p_cycle) else make_interval(years=>p_count*p_cycle) end;
end $$;
create function public.zb_finance_fulfill(p_order uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare o public.zb_orders;m public.zb_memberships;until_n timestamptz;
begin
 select * into o from public.zb_orders where id=p_order for update;
 if not found or o.status<>'paid' or not o.settlement_verified then raise exception 'UNVERIFIED_SETTLEMENT';end if;
 if exists(select 1 from public.zb_entitlements where order_id=o.id) then return jsonb_build_object('ok',true,'reused',true);end if;
 if o.billing_snapshot->>'product_kind'='membership' then
  if o.membership_id is null then
   until_n:=public.zb_period_end(now(),o.billing_snapshot->>'period_unit',(o.billing_snapshot->>'period_count')::integer,1);
   insert into public.zb_memberships(user_id,product_id,product_name,product_revision,scope,price_minor,period_unit,period_count,billing_anchor,paid_through)
    values(o.user_id,o.product_id,o.product_name,(o.billing_snapshot->>'product_revision')::integer,o.scope,o.price_minor,o.billing_snapshot->>'period_unit',(o.billing_snapshot->>'period_count')::integer,now(),until_n) returning * into m;
   update public.zb_orders set membership_id=m.id,membership_cycle=0 where id=o.id;
  else
   select * into m from public.zb_memberships where id=o.membership_id and user_id=o.user_id for update;
   if not found then raise exception 'INVALID_MEMBERSHIP';end if;until_n:=m.paid_through;
  end if;
 else until_n:=case when o.validity_days is null then null else now()+o.validity_days*interval '1 day' end;
 end if;
 insert into public.zb_entitlements(user_id,source,order_id,scope,expires_at,note) values(o.user_id,'purchase',o.id,o.scope,until_n,'Verified backend settlement');
 insert into public.zb_audit(actor,action,target,detail) values(null,'verified_purchase_access',o.id::text,jsonb_build_object('user_id',o.user_id,'provider',o.payment_provider,'reference',o.payment_reference,'membership_id',m.id,'expires_at',until_n));
 return jsonb_build_object('ok',true,'membership_id',m.id,'expires_at',until_n);
end $$;
create function public.zb_finance_settle(p_invoice uuid,p_proof jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare i public.zb_crypto_invoices;cfg jsonb;tx text;contract_n text;chain_n text;block_time_n timestamptz;j_id uuid;
begin
 select value into cfg from public.zb_settings where key='usdt_finance';
 if cfg->>'enabled' is distinct from 'true' or cfg->>'merchant_verified' is distinct from 'true' then raise exception 'PAYMENTS_NOT_CONFIGURED';end if;
 select * into i from public.zb_crypto_invoices where id=p_invoice for update;if not found then raise exception 'INVOICE_NOT_FOUND';end if;
 if not exists(select 1 from public.zb_profiles where id=i.user_id and status='active') then raise exception 'ACCOUNT_RESTRICTED';end if;
 tx:=p_proof->>'txid';
 if i.provider_environment<>'live' or (i.provider_payment_id is not null and (p_proof->>'provider_payment_id' is distinct from i.provider_payment_id or p_proof->>'provider_status' is distinct from 'finished')) then raise exception 'UNVERIFIED_PROVIDER_SETTLEMENT';end if;
 if i.state='paid' then if i.confirmed_txid=tx then return jsonb_build_object('ok',true,'reused',true);end if;raise exception 'INVOICE_STATE';end if;
 if jsonb_typeof(p_proof)<>'object' or i.state='cancelled' or p_proof->>'state' is distinct from 'verified' or p_proof->>'finalized' is distinct from 'true' then raise exception 'UNVERIFIED_SETTLEMENT';end if;
 contract_n:=case i.network when 'TRC20' then 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' else '0xdac17f958d2ee523a2206206994597c13d831ec7' end;
 chain_n:=case i.network when 'TRC20' then '00000000000000001ebf88508a03865c71d452e25f4d51194196a1d22b6653dc' else '0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3' end;
 block_time_n:=(p_proof->>'block_time')::timestamptz;
 if p_proof->>'network' is distinct from i.network or p_proof->>'token_contract' is distinct from contract_n or p_proof->>'chain_identity' is distinct from chain_n
 or p_proof->>'recipient_address' is distinct from i.recipient_address or p_proof->>'recipient_hex' is distinct from i.recipient_hex
 or (p_proof->>'atomic_amount')::numeric is distinct from i.usdt_atomic or block_time_n is null or block_time_n<i.created_at or block_time_n>i.expires_at
 or (p_proof->>'block_number') is null or (p_proof->>'block_hash') is null or (p_proof->>'txid') is null or (p_proof->>'block_number')::bigint<i.start_block or coalesce((p_proof->>'confirmations')::integer,0)<1
 or (i.network='ERC20' and (tx!~'^0x[a-f0-9]{64}$' or p_proof->>'finality' is distinct from 'ethereum_finalized' or p_proof->>'block_hash'!~'^0x[a-f0-9]{64}$'))
 or (i.network='TRC20' and (tx!~'^[a-f0-9]{64}$' or p_proof->>'finality' is distinct from 'tron_solidified' or p_proof->>'block_hash'!~'^[a-f0-9]{64}$')) then raise exception 'INVALID_CHAIN_PROOF';end if;
 if exists(select 1 from public.zb_chain_settlements where network=i.network and txid=tx) then raise exception 'TRANSACTION_ALREADY_USED';end if;
 insert into public.zb_chain_settlements(network,txid,invoice_id,proof) values(i.network,tx,i.id,p_proof);
 if i.kind='topup' then perform public.zb_wallet_post(i.user_id,'topup','invoice:'||i.id,i.usd_minor,null);
 else
  update public.zb_orders set status='paid',payment_provider=case i.network when 'TRC20' then 'usdt_trc20' else 'usdt_erc20' end,payment_reference=tx,confirmed_at=now(),settlement_verified=true,updated_at=now() where id=i.order_id and user_id=i.user_id and status='pending';
  if not found then raise exception 'INVOICE_STATE';end if;
  insert into public.zb_wallet_journals(user_id,kind,request_key,amount_minor,order_id) values(i.user_id,'purchase','invoice:'||i.id,i.usd_minor,i.order_id) returning id into j_id;
  insert into public.zb_wallet_entries(journal_id,account,delta_minor) values(j_id,'usdt_clearing',-i.usd_minor),(j_id,'course_revenue',i.usd_minor);
  perform public.zb_finance_fulfill(i.order_id);
 end if;
 update public.zb_crypto_invoices set state='paid',confirmed_txid=tx,submitted_txid=tx,confirmations=(p_proof->>'confirmations')::bigint,finality=p_proof->>'finality',paid_at=now(),last_checked_at=now(),review_reason=null where id=i.id;
 insert into public.zb_audit(actor,action,target,detail) values(null,'usdt_settled',i.id::text,jsonb_build_object('network',i.network,'txid',tx,'usd_minor',i.usd_minor,'usdt_atomic',i.usdt_atomic,'kind',i.kind));
 return jsonb_build_object('ok',true,'invoice_id',i.id);
end $$;
create function public.zb_membership_renew(p_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare m public.zb_memberships;p public.zb_products;o public.zb_orders;balance_n bigint;anchor_n timestamptz;cycle_n integer;until_n timestamptz;cfg jsonb;
begin
 select value into cfg from public.zb_settings where key='usdt_finance';if cfg->>'enabled' is distinct from 'true' or cfg->>'merchant_verified' is distinct from 'true' then return jsonb_build_object('renewed',false,'reason','payments_disabled');end if;
 select * into m from public.zb_memberships where id=p_id for update;
 if not found or not m.auto_renew or m.paid_through>now() then return jsonb_build_object('renewed',false,'reason','not_due');end if;
 if not exists(select 1 from public.zb_profiles where id=m.user_id and status='active') then return jsonb_build_object('renewed',false,'reason','account_restricted');end if;
 if not exists(select 1 from public.zb_payment_consents c where c.id=m.renewal_consent_id and c.user_id=m.user_id and c.context='auto_renew' and c.policy_version='2026-11-29-crypto-v1' and c.snapshot->>'membership_id'=m.id::text and (c.snapshot->>'price_minor')::bigint=m.price_minor) then raise exception 'CONSENT_REQUIRED';end if;
 select * into p from public.zb_products where id=m.product_id;
 if not found or not p.active or p.revision<>m.product_revision or p.price_minor<>m.price_minor then
  update public.zb_memberships set auto_renew=false,renewal_hold_reason='plan_changed',updated_at=now() where id=m.id;
  insert into public.zb_audit(actor,action,target,detail) values(null,'membership_renewal_paused',m.id::text,'{"reason":"plan_changed"}');return jsonb_build_object('renewed',false,'reason','plan_changed');end if;
 insert into public.zb_wallets(user_id) values(m.user_id) on conflict do nothing;select balance_minor into balance_n from public.zb_wallets where user_id=m.user_id for update;
 if balance_n<m.price_minor then update public.zb_memberships set renewal_hold_reason='insufficient_balance',updated_at=now() where id=m.id;return jsonb_build_object('renewed',false,'reason','insufficient_balance');end if;
 -- Do not bill missed periods. A prolonged suspension restarts the period now.
 anchor_n:=case when m.paid_through<now()-interval '5 minutes' then now() else m.billing_anchor end;
 cycle_n:=m.cycle_index+1;
 until_n:=public.zb_period_end(anchor_n,m.period_unit,m.period_count,case when anchor_n=m.billing_anchor then cycle_n-m.anchor_cycle+1 else 1 end);
 insert into public.zb_orders(user_id,product_id,request_key,product_name,scope,price_minor,currency,status,payment_provider,payment_reference,confirmed_at,settlement_verified,billing_snapshot,membership_id,membership_cycle)
 values(m.user_id,m.product_id,gen_random_uuid(),m.product_name,m.scope,m.price_minor,'USD','paid','wallet_usd','membership:'||m.id||':'||(m.cycle_index+1),now(),true,jsonb_build_object('product_kind','membership','product_revision',m.product_revision,'period_unit',m.period_unit,'period_count',m.period_count),m.id,m.cycle_index+1) returning * into o;
 perform public.zb_wallet_post(m.user_id,'renewal','membership:'||m.id||':'||(m.cycle_index+1),m.price_minor,o.id);
 update public.zb_memberships set billing_anchor=anchor_n,cycle_index=cycle_n,anchor_cycle=case when anchor_n=m.billing_anchor then m.anchor_cycle else cycle_n end,paid_through=until_n,renewal_hold_reason=null,updated_at=now() where id=m.id;
 perform public.zb_finance_fulfill(o.id);
 insert into public.zb_audit(actor,action,target,detail) values(null,'membership_balance_renewed',m.id::text,jsonb_build_object('order_id',o.id,'amount_minor',m.price_minor,'paid_through',until_n));
 return jsonb_build_object('renewed',true,'order_id',o.id);
end $$;
revoke all on function public.zb_wallet_post(uuid,text,text,bigint,uuid),public.zb_period_end(timestamptz,text,integer,integer),public.zb_finance_fulfill(uuid),public.zb_finance_settle(uuid,jsonb),public.zb_membership_renew(uuid) from public,anon,authenticated;
grant execute on function public.zb_wallet_post(uuid,text,text,bigint,uuid),public.zb_period_end(timestamptz,text,integer,integer),public.zb_finance_fulfill(uuid),public.zb_finance_settle(uuid,jsonb),public.zb_membership_renew(uuid) to service_role;
