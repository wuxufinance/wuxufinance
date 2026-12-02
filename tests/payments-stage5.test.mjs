import assert from 'node:assert/strict';
import {paymentDatabase} from './helpers/payment-db.mjs';
import {isolatedPaymentAdapter} from './helpers/payment-mock.mjs';
import {createPaymentService,PAYMENT_NETWORKS,atomicText} from '../server/payment-service.mjs';
import {createStage5Handlers} from '../server/payment-api.mjs';
let checks=0;const ok=(v,m)=>{assert.ok(v,m);checks++;},fails=async(fn,re)=>{await assert.rejects(fn,re);checks++;};
let ctx;
try{
 ctx=await paymentDatabase({production:true});let {db,people,scalar,rpc}=ctx;
 const command=(who,action,data={})=>rpc('zb_payment5_command',{p_actor:people[who]?.id||null,p_session:people[who]?.sid||null,p_action:action,p_data:data});
 ok((await command('alice','config')).mode==='off','production default off');
 await fails(()=>command('alice','create',{number:'WX-'+ 'A'.repeat(24),network:'TRC20',request_key:crypto.randomUUID()}),/PAYMENTS_CLOSED/);
 await fails(()=>rpc('zb_payment5_worker',{p_action:'lookup',p_data:{id:crypto.randomUUID()}}),/PAYMENTS_CLOSED/);
 for(const [key,path]of [['payments_stage5','mode'],['payments_stage5','deployment_environment'],['orders_stage4','enabled'],['usdt_finance','enabled']])await fails(()=>db.query('update public.zb_settings set value=jsonb_set(value,$1,$2::jsonb) where key=$3',[[path],path==='mode'?'"isolated_test"':path==='deployment_environment'?'"isolated_test"':'true',key]),/LIVE_PAYMENTS_NOT_APPROVED|PAYMENT_ENVIRONMENT_IMMUTABLE/);
 ok(await scalar('select count(*)::int from public.zb_payment_requests')===0,'production never creates simulated rows');
 for(const role of ['anon','authenticated']){await db.exec('set role '+role);for(const table of ['zb_payment_requests','zb_payment_request_keys','zb_token_transfers','zb_payment_callbacks','zb_payment_exceptions','zb_payment5_events','zb_payment_verified_events']){await fails(()=>db.query('select * from public.'+table),/permission denied/);await fails(()=>db.query('delete from public.'+table),/permission denied/);}await fails(()=>command('alice','list'),/permission denied/);await fails(()=>rpc('zb_payment5_worker',{p_action:'observe',p_data:{}}),/permission denied/);await db.exec('reset role');}
 const prodHandlers=createStage5Handlers({url:'https://isolated.invalid',key:'not-real',fetcher:async()=>{throw Error('must not connect');}});
 ok((await prodHandlers.webhook(new Request('https://isolated.invalid',{method:'POST',body:'{}'}))).status===503,'production rejects mock/real callback processing before any RPC');
 ok((await prodHandlers.api(new Request('https://isolated.invalid'))).headers.get('Cache-Control').includes('no-store'),'private response cache disabled');
 const actor=people.alice,token='isolated.'+Buffer.from(JSON.stringify({sub:actor.id,session_id:actor.sid,role:'admin'})).toString('base64url')+'.not-real';
 const remote=async(url,opts)=>{if(url.endsWith('/auth/v1/user'))return Response.json({id:actor.id,is_anonymous:false});const b=JSON.parse(opts.body);if(url.endsWith('zb_auth_rate'))return Response.json({allowed:true});try{return Response.json(await rpc(url.split('/').at(-1),b));}catch(e){return Response.json({message:e.message},{status:400});}};
 const liveApi=createStage5Handlers({url:'https://isolated.invalid',key:'not-a-real-key',fetcher:remote});
 const post=body=>liveApi.api(new Request('https://isolated.invalid',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)}));
 ok((await post({action:'create',data:{number:'WX-'+'A'.repeat(24),network:'TRC20',request_key:crypto.randomUUID()}})).status===503,'authenticated production API cannot bypass closed mode');
 ok((await post({action:'list',data:{}})).status===200,'own empty payment list works while payments closed');
 ok((await post({action:'admin_list',data:{}})).status===403,'forged admin JWT metadata ignored');
 ok((await post({action:'observe',data:{state:'confirmed'}})).status===400,'no client financial-write action');
 ok((await post({action:'config',environment:'isolated_test',data:{}})).status===400,'client cannot select server environment');
 const foreign=(await post({action:'get',data:{id:crypto.randomUUID()}}));ok(foreign.status===404&&!JSON.stringify(await foreign.json()).includes('SELECT'),'sanitized missing payment error');

 await db.close();ctx=await paymentDatabase({real:process.env.PAYMENT_REAL_POSTGRES==='1'});({db,people,scalar,rpc}=ctx);
 await db.exec("update public.zb_settings set value=jsonb_set(value,'{enabled}','true') where key='orders_stage4'");
 const adapter=isolatedPaymentAdapter(),service=createPaymentService({rpc,adapter,environment:'isolated_test'});
 const cmd=(who,action,data={})=>service.command(people[who]?.id||null,people[who]?.sid||null,action,data);
 const work=(action,data)=>rpc('zb_payment5_worker',{p_action:action,p_data:data});
 const create=async(who,sku='lesson:1002',network='TRC20')=>{const order=(await ctx.order(who,sku)).order;const r=await cmd(who,'create',{number:order.number,network,request_key:crypto.randomUUID()});return {order,p:r.payment};};
 const makeEvent=(p,amount=p.amount_atomic,overrides={})=>({network:p.network,tx_hash:(p.network==='ERC20'?'0x':'')+crypto.randomUUID().replaceAll('-','').repeat(2),event_index:0,contract:PAYMENT_NETWORKS[p.network].contract,recipient:p.address,amount_atomic:amount,decimals:6,success:true,block_number:100,block_hash:'isolated-block',block_time:new Date().toISOString(),canonical:true,finalized:true,finality:PAYMENT_NETWORKS[p.network].finality,...overrides});
 const settle=async(p,amount=p.amount_atomic,changes={})=>{const r=adapter.payments.get(p.id);r.state='finished';r.gross_atomic=amount;r.fee_atomic=changes.fee_atomic||'0';r.settled_atomic=(BigInt(amount)-BigInt(r.fee_atomic)).toString();const event=makeEvent(p,amount,changes.event||{});r.events=[event];await service.synchronize(p.id);return {p:(await cmd('admin','admin_get',{id:p.id})).payment,event};};
 await fails(()=>cmd(null,'create',{}),/AUTH_REQUIRED/);
 const first=await create('alice');ok(first.p.amount_atomic==='9900000','payment uses order USDT snapshot');ok(first.p.environment==='isolated_test'&&first.p.address.startsWith('TEST_ONLY_'),'unspendable simulation address only');ok(first.p.expires_at===first.order.expires_at,'payment never extends original order');
 await fails(()=>cmd('bob','create',{number:first.order.number,network:'TRC20',request_key:crypto.randomUUID()}),/ORDER_NOT_FOUND/);
 await fails(()=>cmd('alice','create',{number:first.order.number,network:'BEP20',request_key:crypto.randomUUID()}),/INVALID_PAYMENT_REQUEST/);
 await fails(()=>cmd('alice','create',{number:first.order.number,network:'TRC20',request_key:crypto.randomUUID(),amount_atomic:'1'}),/INVALID_PAYMENT_REQUEST/);
 const key=crypto.randomUUID();ok((await cmd('alice','create',{number:first.order.number,network:'TRC20',request_key:key})).payment.id===first.p.id,'double click reuses existing request');ok(adapter.creates===1,'provider not called again on reuse');
 await fails(()=>cmd('alice','create',{number:first.order.number,network:'ERC20',request_key:key}),/IDEMPOTENCY_CONFLICT/);
 const retry=await cmd('alice','create',{number:first.order.number,network:'TRC20',request_key:key});ok(retry.payment.id===first.p.id,'retry stable');
 const switched=(await cmd('alice','create',{number:first.order.number,network:'ERC20',request_key:crypto.randomUUID()})).payment;
 ok(switched.id!==first.p.id&&switched.network==='ERC20'&&switched.address!==first.p.address,'network switch gets independent address');ok(switched.expires_at===first.order.expires_at,'switch cannot reset deadline');ok((await cmd('alice','get',{id:first.p.id})).payment.state==='superseded','old network request retained');
 const oldSettlement=await settle(first.p);ok(oldSettlement.p.state==='exception','funds to old network request preserved for review');
 const settled=await settle(switched,switched.amount_atomic,{fee_atomic:'100000'});ok(settled.p.state==='confirmed','exact gross amount confirms despite merchant-side fee');ok(settled.p.confirmed_atomic==='9900000','gross and settlement net are distinct');
 ok(await scalar('select count(*)::int from public.zb_payment_verified_events where order_id=$1',[first.order.id])===1,'one future-consumption confirmation event');
 await service.synchronize(switched.id);ok(await scalar('select count(*)::int from public.zb_token_transfers where request_id=$1',[switched.id])===1,'same event never counted twice');
 await fails(()=>scalar('select public.zb_order4_command($1,$2,$3,$4)',[people.alice.id,people.alice.sid,'cancel',JSON.stringify({number:first.order.number})]),/PAYMENT_AWAITING_AUTHORIZATION/);
 ok((await scalar('select public.zb_order4_command($1,$2,$3,$4)',[people.alice.id,people.alice.sid,'get',JSON.stringify({number:first.order.number})])).order.status==='payment_received','order displays payment received and no fulfillment');
 await fails(()=>cmd('alice','create',{number:first.order.number,network:'TRC20',request_key:crypto.randomUUID()}),/PAYMENT_ALREADY_VERIFIED/);
 await fails(()=>cmd('bob','get',{id:switched.id}),/PAYMENT_NOT_FOUND/);await fails(()=>cmd('bob','admin_get',{id:switched.id}),/ADMIN_REQUIRED/);
 const partial=await create('alice','series:personal-wealth');const under=await settle(partial.p,'198000000');ok(under.p.state==='insufficient','underpayment not success');
 const underDetail=await cmd('alice','get',{id:partial.p.id});ok(underDetail.exceptions.some(e=>e.kind==='UNDERPAID'&&e.difference_atomic==='-1000000'),'underpayment difference exact');
 const extra=await create('alice','membership:site-monthly','ERC20');ok((await settle(extra.p,'80000000')).p.state==='overpaid','overpayment held for review');
 ok(await scalar('select count(*)::int from public.zb_payment_verified_events where order_id=$1',[extra.order.id])===0,'overpayment does not automatically confirm business');
 const cancelled=await create('bob');await scalar('select public.zb_order4_command($1,$2,$3,$4)',[people.bob.id,people.bob.sid,'cancel',JSON.stringify({number:cancelled.order.number})]);ok((await settle(cancelled.p)).p.state==='exception','cancelled order funds preserved');
 const c=await create('bob','series:personal-wealth');const good=makeEvent(c.p);adapter.payments.get(c.p.id).events=[good];adapter.payments.get(c.p.id).state='finished';adapter.payments.get(c.p.id).gross_atomic=c.p.amount_atomic;adapter.payments.get(c.p.id).settled_atomic=c.p.amount_atomic;
 // Callback supplies no financial authority; only a re-query plus verified event can confirm.
 const callback=await adapter.sign({event_key:'event-one',request_id:c.p.id,provider_payment_id:'sim-'+c.p.id});
 await fails(()=>service.callback(callback.raw,new Headers({'x-wuxu-test-signature':'0'.repeat(64)})),/INVALID_PAYMENT_SIGNATURE/);
 const stale=await adapter.sign({event_key:'event-stale',request_id:c.p.id,provider_payment_id:'sim-'+c.p.id},{timestamp:Math.floor(Date.now()/1000)-1000});await fails(()=>service.callback(stale.raw,stale.headers),/INVALID_PAYMENT_SIGNATURE/);
 ok((await service.callback(callback.raw,callback.headers)).accepted,'valid signed isolated callback durably queued');ok((await service.callback(callback.raw,callback.headers)).reused,'duplicate callback idempotent');
 const drain=await service.drain();ok(drain.done===1,'callback triggers server query and evidence validation');ok((await cmd('bob','get',{id:c.p.id})).payment.state==='confirmed','callback plus chain evidence confirmed');
 ok((await service.drain()).claimed===0,'already processed callback not processed twice');
 const retryCallback=await adapter.sign({event_key:'safe-retry',request_id:c.p.id,provider_payment_id:'sim-'+c.p.id});await service.callback(retryCallback.raw,retryCallback.headers);
 const originalQuery=adapter.query;adapter.query=async()=>{throw Error('PROVIDER_QUERY_FAILED');};const failedDrain=await service.drain();ok(failedDrain.done===0,'failed provider query leaves durable callback for retry');adapter.query=originalQuery;
 ok(await scalar("select state from public.zb_payment_callbacks where event_key='safe-retry'")==='queued','callback failure remains queued');
 await db.exec("begin;select set_config('wuxu.payment5_write','on',true);update public.zb_payment_callbacks set next_attempt_at=clock_timestamp() where event_key='safe-retry';commit;");ok((await service.drain()).done===1,'durable callback can safely retry');

 const reorg={...good,canonical:false,finalized:false};adapter.payments.get(c.p.id).events=[reorg];await service.synchronize(c.p.id);ok((await cmd('bob','get',{id:c.p.id})).payment.state==='exception','reorg cannot silently remain accepted');
 const invalid=await create('alice','series:global-macro');adapter.payments.get(invalid.p.id).events=[makeEvent(invalid.p,{},{contract:'fake'})];await fails(()=>service.synchronize(invalid.p.id),/INVALID_CHAIN_EVIDENCE/);
 const confirming=await create('bob','series:global-macro');ok((await settle(confirming.p,confirming.p.amount_atomic,{event:{finalized:false}})).p.state==='confirming','insufficient finality stays confirming');
 const multi=adapter.payments.get(partial.p.id);multi.events.push(makeEvent(partial.p,'1000000'));multi.gross_atomic=partial.p.amount_atomic;multi.settled_atomic=partial.p.amount_atomic;await service.synchronize(partial.p.id);ok((await cmd('alice','get',{id:partial.p.id})).payment.state==='exception','multiple partial transfers never automatically aggregate to success');
 const notes=await cmd('admin','admin_get',{id:partial.p.id});await cmd('admin','admin_note',{exception_id:notes.exceptions[0].id,note:'Isolated operator review; no refund or authorization'});ok((await cmd('admin','admin_get',{id:partial.p.id})).exceptions.some(e=>e.state==='reviewed'),'admin note recorded without marking funds received');
 await fails(()=>cmd('admin','admin_note',{exception_id:notes.exceptions[0].id,note:'x',state:'confirmed'}),/INVALID_PAYMENT_REQUEST/);
 if(process.env.PAYMENT_REAL_POSTGRES==='1'){
  const parallel=await create('alice','series:valuation-modeling');const event=makeEvent(parallel.p);const clients=await Promise.all(Array.from({length:12},()=>ctx.connect()));
  const reserveOrder=(await ctx.order('admin','series:personal-wealth')).order;
  const reserves=await Promise.all(clients.map(client=>client.query('select public.zb_payment5_command($1,$2,$3,$4) result',[people.admin.id,people.admin.sid,'create',JSON.stringify({number:reserveOrder.number,network:'TRC20',request_key:crypto.randomUUID()})])));
  ok(new Set(reserves.map(r=>r.rows[0].result.payment.id)).size===1,'12 devices reserve one active payment request');
  ok(reserves.filter(r=>r.rows[0].result.create_claim).length===1,'only one concurrent request may allocate provider address');
  await Promise.all(clients.map(client=>client.query('select public.zb_payment5_worker($1,$2)', ['observe',JSON.stringify({id:parallel.p.id,environment:'isolated_test',merchant_id:'isolated-merchant',provider_payment_id:'sim-'+parallel.p.id,provider_state:'finished',provider_gross_atomic:parallel.p.amount_atomic,event})])));
  ok(await scalar('select count(*)::int from public.zb_token_transfers where request_id=$1',[parallel.p.id])===1,'12 real parallel callback/query observations count one transfer');ok(await scalar('select count(*)::int from public.zb_payment_verified_events where order_id=$1',[parallel.order.id])===1,'one confirmation event under real concurrency');
 }
 
 const recoverOrder=(await ctx.order('admin','series:valuation-modeling')).order,originalCreate=adapter.create;adapter.create=async data=>{await originalCreate(data);throw Error('network response lost');};
 await fails(()=>cmd('admin','create',{number:recoverOrder.number,network:'ERC20',request_key:crypto.randomUUID()}),/PROVIDER_CREATE_UNCERTAIN/);adapter.create=originalCreate;
 const held=(await cmd('admin','list',{number:recoverOrder.number})).payments[0],createdCount=adapter.creates;
 const recovered=await cmd('admin','check',{id:held.id});ok(recovered.payment.state==='pending'&&recovered.payment.address,'uncertain allocation re-queried and bound safely');ok(adapter.creates===createdCount,'recovery never reallocates an address');
 await fails(()=>cmd('admin','check',{id:held.id}),/PAYMENT_RATE_LIMIT/);
 // Advance only isolated server functions. No production time override exists.
 const defs=(await db.query("select pg_get_functiondef(oid) def from pg_proc where pronamespace='public'::regnamespace and proname in ('zb_payment5_worker','zb_payment5_command','zb_payment5_view')")).rows;
 for(const {def}of defs)await db.exec(def.replaceAll('clock_timestamp()',"(clock_timestamp()+interval '31 minutes')"));
 await fails(()=>cmd('bob','create',{number:confirming.order.number,network:'ERC20',request_key:crypto.randomUUID()}),/ORDER_NOT_PAYABLE/);
 const late=await create('admin','series:fund-management').catch(()=>null); // Creation now must fail as its timestamp cannot pass the advanced server gate.
 ok(late===null,'expired effective server time cannot be extended by fresh browser params');
 adapter.payments.get(confirming.p.id).events=[makeEvent(confirming.p,confirming.p.amount_atomic,{finalized:true})];await service.synchronize(confirming.p.id);ok((await cmd('bob','get',{id:confirming.p.id})).payment.state==='exception','on-time transfer confirmed late held for review');
 ok(await scalar('select count(*)::int from public.zb_entitlements')===0&&await scalar('select count(*)::int from public.zb_memberships')===0,'no course or membership grants in any payment path');
 ok(await scalar("select count(*)::int from public.zb_orders where status='paid'")===0,'payment and business order states remain isolated');
 ok(atomicText('19900000')==='19.9'&&atomicText('1')==='0.000001','six-place exact arithmetic');
 console.log(JSON.stringify({stage5PaymentChecks:checks,isolatedDatabase:true,realConnections:ctx.connections.length,realTransfers:0,productionWrites:false}));
}catch(e){console.error(JSON.stringify({message:e.message,where:e.where,query:e.query,stack:e.stack?.split('\n').slice(0,4)}));process.exitCode=1;}finally{if(ctx)await ctx.db.close();}
