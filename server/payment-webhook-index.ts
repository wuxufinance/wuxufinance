import {createPaymentWebhook,nowpaymentsWorker} from './nowpayments.mjs';
const url=Deno.env.get('SUPABASE_URL')!,key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const settings={mode:Deno.env.get('USDT_PAYMENTS_MODE')||'off',merchantReady:Deno.env.get('USDT_MERCHANT_READY')==='true',providerMode:Deno.env.get('NOWPAYMENTS_ENV')||'live',tronUrl:Deno.env.get('TRON_RPC_URL'),tronKey:Deno.env.get('TRONGRID_API_KEY'),ethereumUrl:Deno.env.get('ETHEREUM_RPC_URL')};
const rpc=async(name:string,data:object)=>{const r=await fetch(url+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(data)});if(!r.ok)throw Error('RPC_UNAVAILABLE');return r.json();};
const worker=nowpaymentsWorker({rpc,key:Deno.env.get('NOWPAYMENTS_API_KEY'),settings});
Deno.serve(createPaymentWebhook({url,serviceKey:key,ipnSecret:Deno.env.get('NOWPAYMENTS_IPN_SECRET'),live:settings.mode==='live'&&settings.merchantReady,waitUntil:p=>EdgeRuntime.waitUntil(p),onQueued:()=>worker.run()}));
