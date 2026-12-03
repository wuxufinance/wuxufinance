import {createTransferReader} from './payment-chain.mjs';
const base=Deno.env.get('SUPABASE_URL')!,key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const reader=createTransferReader({ethereumUrl:Deno.env.get('ETHEREUM_RPC_URL')||'https://eth.drpc.org',tronUrl:Deno.env.get('TRON_RPC_URL')||'https://api.trongrid.io',tronKey:Deno.env.get('TRONGRID_API_KEY')});
let last=0,result:unknown,pending:Promise<unknown>|null=null;
Deno.serve(async req=>{
 const reply=(v:unknown,s=200)=>Response.json(v,{status:s,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 if(req.method!=='GET'||new URL(req.url).search)return reply({code:'INVALID_REQUEST'},400);
 if(result&&Date.now()-last<600000)return reply(result);
 if(!pending)pending=(async()=>{
  const rate=await fetch(base+'/rest/v1/rpc/zb_auth_rate',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_buckets:['payment8:network-readiness'],p_limits:[3],p_seconds:[600]}),signal:AbortSignal.timeout(5000)});
  if(!rate.ok||!(await rate.json()).allowed)return {code:'RATE_LIMIT',ready:false};
  const networks=await Promise.all(['TRC20','ERC20'].map(async network=>{try{await reader.metadata(network);return {network,ready:true};}catch(e){return {network,ready:false,code:['WRONG_CHAIN','TOKEN_PRECISION_MISMATCH','CHAIN_RPC_UNAVAILABLE','CHAIN_RPC_NOT_CONFIGURED','FINALITY_POLICY_UNVERIFIED'].includes(e?.code)?e.code:'CHAIN_METADATA_NOT_VERIFIED'};}}));
  result={networks,ready:networks.every(n=>n.ready),configured:{ethereum_rpc:!!Deno.env.get('ETHEREUM_RPC_URL'),tron_rpc:!!Deno.env.get('TRON_RPC_URL'),tron_api_key:!!Deno.env.get('TRONGRID_API_KEY')},live_payments:false,real_transfers:0};last=Date.now();return result;
 })().catch(()=>({code:'READINESS_UNAVAILABLE',ready:false})).finally(()=>{pending=null;});
 return reply(await pending);
});
