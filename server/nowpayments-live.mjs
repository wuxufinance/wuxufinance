// Mainnet provider adapter. Exact USDT amount comes from a trusted order snapshot.
// No wallet signing, payouts, refunds or course grants are performed here.
import {atomicText,paymentError,PAYMENT_NETWORKS,paymentDigest} from './payment-service.mjs';
import {verifyIPN,canonicalJSON} from './nowpayments.mjs';
import {addressFor} from './usdt-chain.mjs';
const currencies=Object.freeze({TRC20:'usdttrc20',ERC20:'usdterc20'});
export function decimalUnits(value,scale=6){
 const s=String(value),m=/^(0|[1-9][0-9]{0,23})(?:\.([0-9]+))?$/.exec(s);
 if(!m||m[2]?.slice(scale).replace(/0/g,''))paymentError('INVALID_PROVIDER_AMOUNT');
 return BigInt(m[1]+(m[2]||'').slice(0,scale).padEnd(scale,'0'));
}
export function createNowpaymentsLiveAdapter({key,ipnSecret,reader,fetcher=fetch,callbackUrl,now=()=>Date.now(),recordAllocation=async()=>{paymentError('ALLOCATION_LOG_NOT_CONFIGURED');}}={}){
 const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
 if(callbackUrl!=='https://rplkepzclatvshvzjejz.supabase.co/functions/v1/stage5-payment-webhook')paymentError('INVALID_CALLBACK_URL');
 async function request(path,body){
  if(!key?.trim())paymentError('PROVIDER_NOT_CONFIGURED');
  const r=await fetcher('https://api.nowpayments.io/v1'+path,{method:body?'POST':'GET',redirect:'error',headers:{'x-api-key':key.trim(),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body).replace(/"(price_amount|pay_amount)":"([0-9]+(?:\.[0-9]+)?)"/g,'"$1":$2')}:{}),signal:AbortSignal.timeout(15000)});
  if(!r.ok)paymentError('PROVIDER_REQUEST_FAILED');try{return await r.json();}catch{paymentError('INVALID_PROVIDER_RESPONSE');}
 }
 async function normalize(p,expected,{allowExpired=false}={}){
  if(!p||!/^\d{1,30}$/.test(String(p.payment_id).trim())||(typeof p.payment_id==='number'&&!Number.isSafeInteger(p.payment_id)))paymentError('PROVIDER_PAYMENT_ID_INVALID');
  const orderRef=String(p.order_id??'').trim();if(orderRef.toLowerCase()!==expected.id.toLowerCase()&&orderRef!==expected.order_number)paymentError('PROVIDER_ORDER_MISMATCH');
  if(String(p.pay_currency).trim().toLowerCase()!==currencies[expected.network])paymentError('PROVIDER_NETWORK_MISMATCH');
  if(decimalUnits(p.pay_amount)!==BigInt(expected.amount_atomic))paymentError('PROVIDER_AMOUNT_MISMATCH');
  const address=(await addressFor(expected.network,p.pay_address)).address;
  const suppliedExpiry=p.expiration_estimate_date||p.valid_until;
  const expiration=suppliedExpiry?Date.parse(suppliedExpiry):Date.parse(expected.expires_at);
  // A provider expiry is required, but never extends WUXU's independent order deadline.
  if(!Number.isFinite(expiration)||(!allowExpired&&expiration<=now()))paymentError('PROVIDER_EXPIRY_UNVERIFIED');
  return {id:expected.id,provider_payment_id:String(p.payment_id),network:expected.network,address,amount_atomic:expected.amount_atomic,expires_at:new Date(Math.min(expiration,Date.parse(expected.expires_at))).toISOString(),provider_expires_at:suppliedExpiry?new Date(expiration).toISOString():null,environment:'live',merchant_id:'nowpayments-api-key-scope',token_contract:PAYMENT_NETWORKS[expected.network].contract};
 }
 return {name:'nowpayments',environment:'live',async create(expected){
  if(!uuid.test(expected.id)||!currencies[expected.network]||!/^\d{1,20}$/.test(expected.amount_atomic)||BigInt(expected.amount_atomic)<=0n||Date.parse(expected.expires_at)<=now())paymentError('INVALID_PAYMENT_REQUEST');
  if(!ipnSecret?.trim())paymentError('PROVIDER_NOT_CONFIGURED');
  if(!reader)paymentError('CHAIN_RPC_NOT_CONFIGURED');
  await reader.metadata(expected.network);
  // Same-token pricing avoids a USD conversion changing the fixed USDT order amount.
  const p=await request('/payment',{price_amount:atomicText(expected.amount_atomic),price_currency:currencies[expected.network],pay_amount:atomicText(expected.amount_atomic),pay_currency:currencies[expected.network],order_id:expected.id,order_description:'WUXU FINANCE '+expected.order_number,ipn_callback_url:callbackUrl,is_fixed_rate:false,is_fee_paid_by_user:false});
  // Record a possibly mismatched remote allocation before validation, for reconciliation.
  await recordAllocation(expected.id,{provider_payment_id:String(p.payment_id||''),order_id:p.order_id,pay_currency:String(p.pay_currency||'').toLowerCase(),pay_amount:String(p.pay_amount??''),pay_address:p.pay_address,expiration_estimate_date:p.expiration_estimate_date||p.valid_until,price_currency:p.price_currency,price_amount:String(p.price_amount??'')});
  return normalize(p,expected);
 },async restore(expected,providerId){
  if(!/^\d{1,30}$/.test(String(providerId)))paymentError('PROVIDER_PAYMENT_ID_INVALID');
  const p=await request('/payment/'+providerId);
  await recordAllocation(expected.id,{provider_payment_id:String(p.payment_id||''),order_id:p.order_id,pay_currency:String(p.pay_currency||'').trim().toLowerCase(),pay_amount:String(p.pay_amount??''),pay_address:p.pay_address,expiration_estimate_date:p.expiration_estimate_date||p.valid_until});
  return normalize(p,expected,{allowExpired:true});
 },async query(expected){
  if(!/^\d{1,30}$/.test(String(expected.provider_payment_id)))paymentError('PROVIDER_IDENTITY_MISMATCH');
  const p=await request('/payment/'+expected.provider_payment_id);const identity=await normalize(p,expected,{allowExpired:true});
  if(identity.provider_payment_id!==String(expected.provider_payment_id))paymentError('PROVIDER_IDENTITY_MISMATCH');
  return {...identity,state:p.payment_status,gross_atomic:decimalUnits(p.actually_paid||'0').toString(),fee_atomic:null,settled_atomic:null,tx_hash:p.payin_hash||p.payment_hash||null,raw_status:p.payment_status};
 },async verifyCallback(raw,headers){
  let p;try{p=JSON.parse(raw);}catch{return null;}
  if(!await verifyIPN(ipnSecret,p,headers.get('x-nowpayments-sig'))||!(uuid.test(String(p.order_id))||/^WX-[A-F0-9]{24}$/.test(String(p.order_id)))||!/^\d{1,30}$/.test(String(p.payment_id))||!Object.values(currencies).includes(String(p.pay_currency).toLowerCase()))return null;
  const payload_hash=await paymentDigest(canonicalJSON(p));
  return {request_id:p.order_id,order_ref:p.order_id,pay_currency:String(p.pay_currency).trim().toLowerCase(),provider_state:p.payment_status,provider_payment_id:String(p.payment_id),event_key:'np:'+String(p.payment_id)+':'+payload_hash,payload_hash};
 },async chainEvents(p){
  if(!p.tx_hash)return [];
  if(!reader)paymentError('CHAIN_RPC_NOT_CONFIGURED');
  return reader.events({network:p.network,tx_hash:p.tx_hash,recipient:p.address});
 }};
}
