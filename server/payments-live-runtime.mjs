import {createNowpaymentsLiveAdapter} from './nowpayments-live.mjs';
import {createTransferReader} from './payment-chain.mjs';
import {createPaymentService} from './payment-service.mjs';
import {createFulfillmentService} from './fulfillment-service.mjs';
import {createStage5Handlers} from './payment-api.mjs';
import {createFulfillmentHandler} from './fulfillment-api.mjs';
export function createLiveRuntime({url,key,apiKey,ipnSecret,ethereumUrl,tronUrl,tronKey,fetcher=fetch,waitUntil=()=>{}}){
 const remote=async(path,body)=>{const r=await fetcher(url+path,{method:body===undefined?'GET':'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('BACKEND_UNAVAILABLE');const raw=await r.text();return raw?JSON.parse(raw):null;};
 const rpc=(name,data)=>remote('/rest/v1/rpc/'+name,data);
 const reader=createTransferReader({ethereumUrl,tronUrl,tronKey,fetcher});
 const adapter=createNowpaymentsLiveAdapter({key:apiKey,ipnSecret,reader,fetcher,callbackUrl:'https://rplkepzclatvshvzjejz.supabase.co/functions/v1/stage5-payment-webhook',recordAllocation:(p_id,p_payment)=>rpc('zb_payment8_allocate',{p_id,p_payment})});
 const payment=createPaymentService({rpc,adapter,environment:'live'}),fulfillment=createFulfillmentService({rpc,environment:'live',revalidate:payment.synchronize});
 const status=async()=>{const rows=await remote('/rest/v1/zb_settings?key=eq.payments_stage5&select=value');const c=rows[0]?.value||{},live=c.deployment_environment==='production'&&c.mode==='live'&&c.provider==='nowpayments'&&c.merchant_verified===true&&c.live_authorized===true&&!!apiKey&&!!ipnSecret;return {service:'WUXU FINANCE payment-service',mode:live?'live':'off',live_payments:live};};
 const handlers=createStage5Handlers({url,key,fetcher,adapter,environment:'live',status});
 const run=async()=>{try{await payment.drain();const due=await rpc('zb_payment8_due',{});for(const id of due){try{await payment.synchronize(id);}catch{/* preserve exceptions for review */}}await fulfillment.drain();}catch{/* Durable jobs remain for a bounded later retry. */}};
 const api=async req=>{const result=await handlers.api(req);if(req.method==='POST'&&result.ok)waitUntil(run());return result;};
 const webhook=async req=>{const result=await handlers.webhook(req);if(req.method==='POST'&&result.status===202)waitUntil(run());return result;};
 const fulfillmentHandler=createFulfillmentHandler({url,key,fetcher,environment:'live',status:async()=>{const s=await status();return {...s,service:'WUXU FINANCE fulfillment-service',production_authorization:s.live_payments};}});
 const reconcile=async req=>{
  if(req.method!=='POST'||await req.text()!=='{}')return new Response(null,{status:400});
  const timestamp=req.headers.get('x-wuxu-timestamp'),signature=req.headers.get('x-wuxu-signature');
  if(!/^[0-9]{10}$/.test(timestamp||'')||!/^[0-9a-f]{64}$/.test(signature||''))return new Response(null,{status:401});
  if(Math.abs(Date.now()/1000-Number(timestamp))>120)return new Response(null,{status:401});
  const authRate=await rpc('zb_auth_rate',{p_buckets:['payment8:worker-auth'],p_limits:[30],p_seconds:[60]});if(!authRate.allowed)return new Response(null,{status:429});
  const authorized=await rpc('zb_payment8_worker_authorize',{p_timestamp:timestamp,p_signature:signature});
  if(authorized!==true)return new Response(null,{status:401});
  const rate=await rpc('zb_auth_rate',{p_buckets:['payment8:reconcile'],p_limits:[1],p_seconds:[60]});if(!rate.allowed)return new Response(null,{status:429});
  waitUntil(run());return Response.json({accepted:true},{status:202,headers:{'Cache-Control':'no-store'}});
 };
 return {api,webhook,fulfillment:async req=>{const r=await fulfillmentHandler(req);if(req.method==='POST'&&r.ok)waitUntil(run());return r;},reconcile};
}
