import {decimalToUnits,addressFor,txidFor,NETWORKS,chainReader} from './usdt-chain.mjs';
export const NP_CURRENCIES=Object.freeze({TRC20:'usdttrc20',ERC20:'usdterc20'});
const statuses=new Set(['waiting','confirming','confirmed','sending','partially_paid','finished','failed','refunded','expired','spending']);
export function canonicalJSON(value){
 if(Array.isArray(value))return '['+value.map(canonicalJSON).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonicalJSON(value[k])).join(',')+'}';
 return JSON.stringify(value);
}
const error=code=>{throw Object.assign(Error(code),{code});};
const identifier=v=>{if((typeof v!=='string'&&typeof v!=='number')||(typeof v==='number'&&!Number.isSafeInteger(v))||!/^\d{1,30}$/.test(String(v)))error('INVALID_PROVIDER_ID');return String(v);};
const networkOf=currency=>{const n=Object.keys(NP_CURRENCIES).find(n=>NP_CURRENCIES[n]===currency);if(!n)error('UNSUPPORTED_PAYMENT_CURRENCY');return n;};
const units=(v,places)=>{if(typeof v!=='string'&&typeof v!=='number')error('INVALID_PROVIDER_AMOUNT');return decimalToUnits(String(v),places);};
export async function verifyIPN(secret,body,signature){
 if(!secret||typeof signature!=='string'||!/^[a-f0-9]{128}$/i.test(signature))return false;
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret.trim()),{name:'HMAC',hash:'SHA-512'},false,['verify']);
 return crypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g),x=>parseInt(x,16)),new TextEncoder().encode(canonicalJSON(body)));
}
export function ipnIdentity(body){
 if(!body||Array.isArray(body)||typeof body!=='object')error('INVALID_IPN');
 const network=networkOf(body.pay_currency);if(!statuses.has(body.payment_status)||body.price_currency!=='usd')error('INVALID_IPN');
 const id=identifier(body.payment_id);if(typeof body.order_id!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(body.order_id))error('INVALID_MERCHANT_ORDER');
 return {payment_id:id,merchant_order_id:body.order_id,network,currency:body.pay_currency,status:body.payment_status,usd_minor:units(body.price_amount,2),usdt_atomic:units(body.pay_amount,6)};
}
export function validateProviderPayment(invoice,payment,{requireFinished=false}={}){
 const identity=ipnIdentity(payment);
 if(identity.merchant_order_id!==invoice.id||identity.network!==invoice.network||identity.usd_minor!==String(invoice.usd_minor))error('PROVIDER_ORDER_MISMATCH');
 if(invoice.provider_payment_id&&identity.payment_id!==invoice.provider_payment_id)error('PROVIDER_ORDER_MISMATCH');
 if(invoice.usdt_atomic&&identity.usdt_atomic!==String(invoice.usdt_atomic))error('PROVIDER_QUOTE_MISMATCH');
 if(invoice.recipient_address&&(invoice.network==='TRC20'?payment.pay_address!==invoice.recipient_address:payment.pay_address?.toLowerCase()!==invoice.recipient_address.toLowerCase()))error('PROVIDER_ADDRESS_MISMATCH');
 if(requireFinished){if(payment.payment_status!=='finished')error('PROVIDER_NOT_FINISHED');if(units(payment.actually_paid,6)!==String(invoice.usdt_atomic))error('PROVIDER_AMOUNT_MISMATCH');}
 return identity;
}
export function nowpaymentsClient({key,fetcher=fetch,mode='live'}={}){
 const base=mode==='sandbox'?'https://api-sandbox.nowpayments.io/v1':'https://api.nowpayments.io/v1';
 async function request(path,body){if(!key)error('PROVIDER_NOT_CONFIGURED');const r=await fetcher(base+path,{method:body?'POST':'GET',headers:{'x-api-key':key,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});let d;try{d=await r.json();}catch{error('PROVIDER_UNAVAILABLE');}if(!r.ok)error('PROVIDER_UNAVAILABLE');return d;}
 return {get:id=>request('/payment/'+identifier(id)),create:({id,usd_minor,network,callback})=>request('/payment',{price_amount:(Number(usd_minor)/100).toFixed(2),price_currency:'usd',pay_currency:NP_CURRENCIES[network],order_id:id,order_description:'WUXU FINANCE '+id,ipn_callback_url:callback,is_fixed_rate:true,is_fee_paid_by_user:false})};
}
export function nowpaymentsWorker({rpc,key,fetcher=fetch,settings={},reader=chainReader({fetcher,tronUrl:settings.tronUrl,tronKey:settings.tronKey,ethereumUrl:settings.ethereumUrl})}){
 const client=nowpaymentsClient({key,fetcher,mode:settings.providerMode||'live'});
 const live=()=>settings.mode==='live'&&settings.merchantReady===true&&settings.providerMode!=='sandbox';
 async function bind(invoice,payment){
  const identity=validateProviderPayment(invoice,payment),address=await addressFor(invoice.network,payment.pay_address);
  return rpc('zb_nowpayments_bind',{p_invoice:invoice.id,p_payment:{...identity,recipient_address:address.address,recipient_hex:address.hex,environment:settings.providerMode||'live'}});
 }
 async function create(invoice){if(!live())error('PAYMENTS_NOT_CONFIGURED');const payment=await client.create({id:invoice.id,usd_minor:invoice.usd_minor,network:invoice.network,callback:settings.callbackUrl});return bind(invoice,payment);}
 async function process(event){
  if(!live())return {state:'held',reason:'PAYMENTS_NOT_CONFIGURED'};
  const payment=await client.get(event.payment_id);const identity=ipnIdentity(payment);
  if(identity.merchant_order_id!==event.merchant_order_id||identity.payment_id!==event.payment_id||identity.network!==event.network)error('PROVIDER_ORDER_MISMATCH');
  let invoice=await rpc('zb_nowpayments_lookup',{p_payment:identity.payment_id,p_invoice:identity.merchant_order_id});if(!invoice)return {state:'ignored',reason:'UNKNOWN_MERCHANT_ORDER'};
  if(!invoice.provider_payment_id)invoice=await bind(invoice,payment);
  validateProviderPayment(invoice,payment);
  if(payment.payment_status==='refunded')return {state:'held',reason:'PROVIDER_REFUND_REQUIRES_REVIEW'};
  if(invoice.state==='paid')return {state:'done',reused:true};
  if(['failed','expired','partially_paid'].includes(payment.payment_status))return {state:'held',reason:'PROVIDER_'+payment.payment_status.toUpperCase()};
  if(payment.payment_status!=='finished')return {state:'queued',reason:'PROVIDER_NOT_FINISHED'};
  validateProviderPayment(invoice,payment,{requireFinished:true});
  const candidates=payment.payin_hash?[txidFor(invoice.network,payment.payin_hash)]:await reader.discover(invoice);
  for(const tx of candidates){const proof=await reader.verify(invoice,tx);if(proof.state==='verified'){await rpc('zb_finance_settle',{p_invoice:invoice.id,p_proof:{...proof,provider_payment_id:identity.payment_id,provider_status:'finished'}});return {state:'done'};}}
  return {state:'queued',reason:'AWAITING_FINAL_CHAIN_RECEIPT'};
 }
 async function run(){if(!live())return {enabled:false,processed:0};const jobs=await rpc('zb_nowpayments_jobs',{p_action:'claim',p_data:{}});let done=0;for(const job of jobs){try{const r=await process(job);await rpc('zb_nowpayments_jobs',{p_action:'complete',p_data:{id:job.id,lock_token:job.lock_token,...r}});if(r.state==='done')done++;}catch(e){await rpc('zb_nowpayments_jobs',{p_action:'complete',p_data:{id:job.id,lock_token:job.lock_token,state:'queued',reason:/^[A-Z_]+$/.test(e.message)?e.message:'PROVIDER_UNAVAILABLE'}});}}return {enabled:true,processed:jobs.length,done};}
 return {create,process,run,bind};
}
export function createPaymentWebhook({url,serviceKey,ipnSecret,live=false,fetcher=fetch,waitUntil,onQueued}={}){
 const reply=(status,value)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 return async req=>{
  if(req.method==='GET'){let enabled=false;if(live&&url&&serviceKey){try{const r=await fetcher(url+'/rest/v1/rpc/zb_nowpayments_jobs',{method:'POST',headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'},body:JSON.stringify({p_action:'health',p_data:{}}),signal:AbortSignal.timeout(1200)});if(r.ok)enabled=(await r.json()).enabled===true;}catch{}}return reply(200,{service:'WUXU FINANCE payment-webhook',mode:'signature-and-durable-queue',live_payments:live&&enabled});}
  if(req.method!=='POST')return reply(405,{code:'METHOD_NOT_ALLOWED'});
  const signature=req.headers.get('x-nowpayments-sig')||'';if(!/^[a-f0-9]{128}$/i.test(signature))return reply(401,{code:'INVALID_SIGNATURE'});
  if(!ipnSecret||!url||!serviceKey)return reply(503,{code:'PAYMENT_CONFIGURATION_UNAVAILABLE'});
  try{
   const reader=req.body?.getReader();if(!reader)return reply(400,{code:'INVALID_IPN'});const chunks=[];let size=0;for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>65536){await reader.cancel();return reply(413,{code:'BODY_TOO_LARGE'});}chunks.push(value);}const data=new Uint8Array(size);let at=0;for(const c of chunks){data.set(c,at);at+=c.length;}
   const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
   if(!await verifyIPN(ipnSecret,body,signature))return reply(401,{code:'INVALID_SIGNATURE'});
   const identity=ipnIdentity(body),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonicalJSON(body)))),x=>x.toString(16).padStart(2,'0')).join('');
   const r=await fetcher(url+'/rest/v1/rpc/zb_nowpayments_enqueue',{method:'POST',headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'},body:JSON.stringify({p_event:{...identity,event_hash:hash,live,payload:{...identity,payin_hash:body.payin_hash||null}}}),signal:AbortSignal.timeout(1800)});
   if(!r.ok)return reply(503,{code:'QUEUE_UNAVAILABLE'});const result=await r.json();
   if(result.live_enabled&&waitUntil&&onQueued)waitUntil(Promise.resolve().then(onQueued).catch(()=>{}));
   // A durable acknowledgement never means the order has been paid or fulfilled.
   return reply(202,{received:true,queued:true,settled:false,reused:result.reused===true,live_payments:result.live_enabled===true});
  }catch(e){return reply(/PROVIDER|CURRENCY|MERCHANT|IPN|AMOUNT/.test(e.message)?422:400,{code:/^[A-Z_]+$/.test(e.message)?e.message:'INVALID_IPN'});}
 };
}
