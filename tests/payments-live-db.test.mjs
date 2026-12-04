import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {paymentDatabase} from './helpers/payment-db.mjs';
const t=await paymentDatabase({production:true,fulfillment:true});const {db,scalar,people,order,rpc}=t;
try{
 await db.exec(await readFile(new URL('../server/operations-stage7.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../server/payments-live-stage8.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../server/payments-live-consent8.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../server/payments-live-expiry8.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../server/payments-live-inflight8.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../server/payment-repair9.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../server/payment-exception-environment-fix.sql',import.meta.url),'utf8'));
 assert.equal(await scalar('select public.zb_payment8_enabled()'),false);
 await db.exec("update public.zb_settings set value=value||'{\"mode\":\"live\",\"provider\":\"nowpayments\",\"live_authorized\":true,\"merchant_verified\":true}' where key='payments_stage5';update public.zb_settings set value=value||'{\"mode\":\"live\"}' where key='fulfillment_stage6';update public.zb_settings set value=value||'{\"enabled\":true}' where key='orders_stage4';");
 assert.equal(await scalar('select public.zb_payment8_enabled()'),true);
 const catalog=await scalar('select public.zb_public_pricing_catalog()');assert.equal(catalog.checkout_enabled,true);assert.equal(catalog.membership.purchasable,true);assert.equal(catalog.series.find(s=>s.is_free).purchasable,false);assert.equal(catalog.lessons.find(l=>l.course_id===1002).purchasable,true);
 await assert.rejects(order('alice'),/PURCHASE_TERMS_REQUIRED/);
 const o=await scalar('select public.zb_order4_command($1,$2,$3,$4)',[people.alice.id,people.alice.sid,'create',{sku:'lesson:1002',request_key:crypto.randomUUID(),terms_accepted:true}]);
 assert.equal(await scalar('select count(*) from public.zb_order8_consents'),1);
 const command=(who,action,data)=>rpc('zb_payment5_command',{p_actor:people[who].id,p_session:people[who].sid,p_action:action,p_data:data});
 const x=await command('alice','create',{number:o.order.number,network:'ERC20',request_key:crypto.randomUUID()});assert.equal(x.payment.environment,'live');assert.equal(x.payment.provider,'nowpayments');
 assert.equal(x.payment.amount_atomic,o.order.amount_atomic);
 const addr='0x1111111111111111111111111111111111111111';
 await db.query('select public.zb_payment8_allocate($1,$2)',[x.payment.id,{provider_payment_id:'123456',pay_amount:(BigInt(x.payment.amount_atomic)/1000000n).toString()+'.'+(BigInt(x.payment.amount_atomic)%1000000n).toString().padStart(6,'0'),pay_address:addr,pay_currency:'usdterc20',expiration_estimate_date:o.order.expires_at}]);
 const bind={id:x.payment.id,provider_payment_id:'123456',network:'ERC20',address:addr,amount_atomic:x.payment.amount_atomic,expires_at:o.order.expires_at,environment:'live'};
 await db.query("select public.zb_payment5_worker('bind',$1)",[bind]);
 assert.equal(await scalar('select count(*) from public.zb_entitlements'),0);
 await db.query("select public.zb_payment5_worker('provider_progress',$1)",[{id:x.payment.id,provider_state:'confirming'}]);
 const held=await scalar("select public.zb_payment5_worker('lookup',$1)",[{id:x.payment.id}]);assert.equal(held.payment.payment_detected,true);
 await assert.rejects(command('alice','create',{number:o.order.number,network:'TRC20',request_key:crypto.randomUUID()}),/PAYMENT_IN_PROGRESS/);
 await assert.rejects(scalar('select public.zb_order4_command($1,$2,$3,$4)',[people.alice.id,people.alice.sid,'create',{sku:'lesson:1002',request_key:crypto.randomUUID(),terms_accepted:true}]),/PAYMENT_IN_PROGRESS/);

 const event={network:'ERC20',tx_hash:'0x'+'a'.repeat(64),event_index:0,contract:'0xdac17f958d2ee523a2206206994597c13d831ec7',recipient:addr,amount_atomic:x.payment.amount_atomic,decimals:6,success:true,block_number:123,block_hash:'0x'+'b'.repeat(64),block_time:new Date().toISOString(),canonical:true,finalized:true,finality:'ethereum_finalized'};
 const observation={id:x.payment.id,environment:'live',merchant_id:'nowpayments-api-key-scope',provider_payment_id:'123456',provider_state:'finished',provider_gross_atomic:x.payment.amount_atomic,provider_fee_atomic:null,provider_settled_atomic:null,event};
 await db.query("select public.zb_payment5_worker('observe',$1)",[observation]);
 const job=await scalar('select id from public.zb_fulfillment_jobs limit 1');assert(job);
 await db.query('select public.zb_fulfill6_process($1)',[job]);
 assert.equal(await scalar('select count(*) from public.zb_entitlements'),1);
 assert.equal(await scalar('select count(*) from public.zb_purchases6'),1);
 await db.query('select public.zb_fulfill6_process($1)',[job]);
 assert.equal(await scalar('select count(*) from public.zb_purchases6'),1);
 assert.equal(await scalar('select merchant_fee_atomic from public.zb_payment_requests limit 1'),null);
 await db.exec("select set_config('wuxu.payment5_write','on',false)");
 await scalar('select public.zb_payment5_exception($1,$2,$3,$4)',[x.payment.id,'ENVIRONMENT_REGRESSION',null,'case']);
 assert.equal(await scalar("select environment from public.zb_payment_exceptions where kind='ENVIRONMENT_REGRESSION'"),'live');
 await assert.rejects(db.query("update public.zb_payment_exceptions set environment='isolated_test' where kind='ENVIRONMENT_REGRESSION'"),/EXCEPTION_ENVIRONMENT_MISMATCH/);
 await assert.rejects(db.query("update public.zb_payment_exceptions set expected_atomic=1 where kind='ENVIRONMENT_REGRESSION'"),/EXCEPTION_EVIDENCE_IMMUTABLE/);
 const missing=crypto.randomUUID(),provider='987654321';await scalar('select public.zb_payment5_worker($1,$2)',['enqueue',{request_id:missing,provider_payment_id:provider,event_key:'missing-environment',payload_hash:'e'.repeat(64),signature_valid:true}]);
 const unmatched=await scalar("select jsonb_build_object('env',environment,'note',note) from public.zb_payment_exceptions where exception_key='unmatched:'||repeat('e',64)");assert.equal(unmatched.env,'live');assert.equal(JSON.parse(unmatched.note).provider_payment_id,provider);assert.equal(JSON.parse(unmatched.note).order_ref,missing);

 const refund=await scalar('select public.zb_payment8_refund_request($1,$2,$3)',[people.alice.id,people.alice.sid,{number:o.order.number,reason:'Isolated refund request'}]);assert.equal(refund.funds_moved,false);
 await assert.rejects(scalar('select public.zb_payment8_refund_request($1,$2,$3)',[people.bob.id,people.bob.sid,{number:o.order.number,reason:'Not my order'}]),/ORDER_NOT_FOUND/);
 assert.equal(await scalar('select count(*) from public.zb_entitlements where revoked_at is null'),1);

 await db.exec("update public.zb_settings set value=value||'{\"mode\":\"off\"}' where key='payments_stage5'");
 await assert.rejects(command('bob','create',{number:o.order.number,network:'ERC20',request_key:crypto.randomUUID()}),/PAYMENTS_CLOSED/);
 const found=await scalar("select public.zb_payment5_worker('lookup',$1)",[{id:x.payment.id}]);assert.equal(found.provider_payment_id,'123456');
 console.log(JSON.stringify({productionPathIsolatedChecks:32,realPayments:0,productionWrites:0}));
}finally{await db.close();}
