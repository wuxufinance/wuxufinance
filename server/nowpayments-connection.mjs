// Read-only merchant API connectivity. No payment/order creation, addresses, transfers or grants.
export function createNowpaymentsConnection({apiKey,ipnSecret,fetcher=fetch,allow=async()=>false,now=()=>Date.now()}={}){
 let cached,pending,until=0;
 const response=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
 async function check(){
  const base={service:'WUXU NOWPayments connection',environment:'mainnet_api',api_key_configured:!!apiKey?.trim(),ipn_secret_configured:!!ipnSecret?.trim(),live_payments:false,payment_creation:false};
  if(!base.api_key_configured)return {status:503,value:{...base,code:'API_KEY_NOT_CONFIGURED',connected:false}};
  if(!await allow())return {status:429,value:{...base,code:'CONNECTION_CHECK_RATE_LIMIT',connected:false}};
  try{
   const r=await fetcher('https://api.nowpayments.io/v1/merchant/coins',{method:'GET',redirect:'error',headers:{'x-api-key':apiKey.trim(),Accept:'application/json'},signal:AbortSignal.timeout(12000)});
   // Never return upstream bodies or merchant-specific configuration.
   if(!r.ok)return {status:503,value:{...base,connected:false,code:[401,403].includes(r.status)?'MERCHANT_API_AUTH_REJECTED':'MERCHANT_API_UNAVAILABLE'}};
   const d=await r.json();if(!d||typeof d!=='object')throw Error('INVALID_RESPONSE');
   return {status:200,value:{...base,connected:true,checked_at:new Date(now()).toISOString(),scope:'merchant API authentication only; not payment creation, funds verification or regional eligibility'}};
  }catch{return {status:503,value:{...base,connected:false,code:'MERCHANT_API_UNAVAILABLE'}};}
 }
 return async req=>{
  if(req.method!=='GET')return response({code:'METHOD_NOT_ALLOWED',live_payments:false},405);
  if(new URL(req.url).search)return response({code:'INVALID_REQUEST'},400);
  if(cached&&now()<until)return response(cached.value,cached.status);
  if(!pending)pending=check().then(r=>{cached=r;until=now()+60000;return r;}).finally(()=>{pending=null;});
  const r=await pending;return response(r.value,r.status);
 };
}
