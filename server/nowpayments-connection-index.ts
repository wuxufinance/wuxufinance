import {createNowpaymentsConnection} from './nowpayments-connection.mjs';
const url=Deno.env.get('SUPABASE_URL')!,key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
Deno.serve(createNowpaymentsConnection({apiKey:Deno.env.get('NOWPAYMENTS_API_KEY'),ipnSecret:Deno.env.get('NOWPAYMENTS_IPN_SECRET'),allow:async()=>{
 try{const r=await fetch(url+'/rest/v1/rpc/zb_auth_rate',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_buckets:['nowpayments:connection:read'],p_limits:[4],p_seconds:[60]}),signal:AbortSignal.timeout(5000)});return r.ok&&(await r.json()).allowed===true;}catch{return false;}
}}));
