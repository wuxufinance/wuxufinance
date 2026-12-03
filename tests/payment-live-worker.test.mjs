import assert from 'node:assert/strict';import {createLiveRuntime}from'../server/payments-live-runtime.mjs';
let calls=[],tasks=[],accept=false;const app=createLiveRuntime({url:'https://test.invalid',key:'synthetic-backend-key',apiKey:'synthetic-api-key',ipnSecret:'synthetic-ipn',ethereumUrl:'https://eth.invalid',tronUrl:'https://tron.invalid',waitUntil:p=>tasks.push(p),fetcher:async(url,o)=>{calls.push(url);if(url.endsWith('/zb_auth_rate'))return Response.json({allowed:true});if(url.endsWith('/zb_payment8_worker_authorize'))return Response.json(accept);const action=JSON.parse(o.body||'{}').p_action;if(url.endsWith('/zb_payment5_worker')&&action==='claim_callbacks')return Response.json([]);if(url.endsWith('/zb_payment8_due')||url.endsWith('/zb_fulfill6_due'))return Response.json([]);if(url.endsWith('/zb_fulfill6_notify'))return Response.json(null);throw Error('UNEXPECTED_ROUTE');}});
const req=(h={})=>new Request('https://test.invalid/worker',{method:'POST',headers:h,body:'{}'});
assert.equal((await app.reconcile(req())).status,401);assert.equal(calls.length,0);assert.equal(tasks.length,0);
const headers={'x-wuxu-timestamp':String(Math.floor(Date.now()/1000)),'x-wuxu-signature':'0'.repeat(64)};
assert.equal((await app.reconcile(req(headers))).status,401);assert.equal(tasks.length,0);
accept=true;assert.equal((await app.reconcile(req(headers))).status,202);await Promise.all(tasks);assert.equal(tasks.length,1);
assert(!calls.some(x=>x.startsWith('https://api.nowpayments.io')));console.log(JSON.stringify({signedWorkerChecks:9,unsignedRejected:true,realPayments:0}));
