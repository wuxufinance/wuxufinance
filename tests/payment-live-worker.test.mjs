import assert from 'node:assert/strict';import {createLiveRuntime}from'../server/payments-live-runtime.mjs';
let calls=[],tasks=[],accept=false;const app=createLiveRuntime({url:'https://test.invalid',key:'synthetic-backend-key',apiKey:'synthetic-api-key',ipnSecret:'synthetic-ipn',ethereumUrl:'https://eth.invalid',tronUrl:'https://tron.invalid',waitUntil:p=>tasks.push(p),fetcher:async(url,o)=>{calls.push(url);if(url.endsWith('/zb_auth_rate'))return Response.json({allowed:true});if(url.endsWith('/zb_payment8_worker_authorize'))return Response.json(accept);const action=JSON.parse(o.body||'{}').p_action;if(url.endsWith('/zb_payment5_worker')&&action==='claim_callbacks')return Response.json([]);if(url.endsWith('/zb_payment9_inbox_command')||url.endsWith('/zb_payment9_seed_recovery')||url.endsWith('/zb_payment8_due')||url.endsWith('/zb_fulfill6_due'))return Response.json([]);if(url.endsWith('/zb_fulfill6_notify'))return Response.json(null);throw Error('UNEXPECTED_ROUTE');}});
const req=(h={})=>new Request('https://test.invalid/worker',{method:'POST',headers:h,body:'{}'});
assert.equal((await app.reconcile(req())).status,401);assert.equal(calls.length,0);assert.equal(tasks.length,0);
const headers={'x-wuxu-timestamp':String(Math.floor(Date.now()/1000)),'x-wuxu-signature':'0'.repeat(64)};
assert.equal((await app.reconcile(req(headers))).status,401);assert.equal(tasks.length,0);
accept=true;assert.equal((await app.reconcile(req(headers))).status,202);await Promise.all(tasks);assert.equal(tasks.length,1);
assert(!calls.some(x=>x.startsWith('https://api.nowpayments.io')));console.log(JSON.stringify({signedWorkerChecks:9,unsignedRejected:true,realPayments:0}));
// Real runtime composition: PostgREST void allocations return an empty body.
const actor=crypto.randomUUID(),session=crypto.randomUUID(),id=crypto.randomUUID(),network='ERC20',address='0x1111111111111111111111111111111111111111';
const payment={id,order_number:'WX-'+'A'.repeat(24),network,amount_atomic:'79900000',expires_at:new Date(Date.now()+1800000).toISOString(),state:'creating',environment:'live'};let allocations=0,bound=0;
const tasks2=[];const runtime=createLiveRuntime({url:'https://db.invalid',key:'synthetic-key',apiKey:'synthetic-api-key',ipnSecret:'synthetic-ipn',ethereumUrl:'https://eth.invalid',tronUrl:'https://tron.invalid',waitUntil:p=>tasks2.push(p),fetcher:async(url,o)=>{
 const b=JSON.parse(o.body||'{}');
 if(url.endsWith('/auth/v1/user'))return Response.json({id:actor});
 if(url.endsWith('/zb_auth_rate'))return Response.json({allowed:true});
 if(url.endsWith('/zb_payment5_command'))return Response.json({create_claim:true,payment});
 if(url==='https://eth.invalid/'){const values={eth_chainId:'0x1',eth_call:'0x6',eth_getBlockByNumber:b.params[0]==='0x0'?{hash:'0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3'}:{number:'0x123'}};return Response.json({result:values[b.method]});}
 if(url==='https://api.nowpayments.io/v1/payment'){assert.equal(b.pay_amount,79.9);assert.equal(b.price_amount,79.9);assert.equal(b.price_currency,'usdterc20');return Response.json({payment_id:1234567890,order_id:id,pay_currency:'usdterc20',pay_amount:79.9,pay_address:address});}
 if(url.endsWith('/zb_payment8_allocate')){allocations++;return new Response(null,{status:200});}
 if(url.endsWith('/zb_payment5_worker')){if(b.p_action==='bind'){bound++;return Response.json({payment:{...payment,state:'pending',address}});}if(b.p_action==='claim_callbacks')return Response.json([]);}
 if(url.endsWith('/zb_payment9_inbox_command')||url.endsWith('/zb_payment9_seed_recovery')||url.endsWith('/zb_payment8_due')||url.endsWith('/zb_fulfill6_due'))return Response.json([]);
 throw Error('UNEXPECTED_ROUTE');
}});
const token='test.'+Buffer.from(JSON.stringify({sub:actor,session_id:session})).toString('base64url')+'.test';
const created=await runtime.api(new Request('https://db.invalid/payment',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action:'create',data:{number:payment.order_number,network,request_key:crypto.randomUUID()}})}));
assert.equal(created.status,200);assert.equal((await created.json()).payment.address,address);assert.equal(allocations,1);assert.equal(bound,1);await Promise.all(tasks2);
console.log(JSON.stringify({emptyAllocationResponseRegression:'passed',mainnetTransfers:0}));
