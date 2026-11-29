import {nowpaymentsWorker} from './nowpayments.mjs';
import {chainReader,addressFor,txidFor,NETWORKS} from './usdt-chain.mjs';
export const CRYPTO_POLICY='2026-11-29-crypto-v1';
export const financeActions=new Set(['finance_pause','finance_account','finance_invoice_create','finance_invoice_get','finance_invoice_cancel','finance_invoice_check','finance_balance_buy','finance_auto_renew','finance_admin','finance_product_save','finance_config_save','finance_address_add','finance_reconcile']);
const uuid=v=>{if(typeof v!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v))throw Error('INVALID_FINANCE_REQUEST');return v;};
const integer=(v,min=1,max=100000000)=>{if(!Number.isSafeInteger(v)||v<min||v>max)throw Error('INVALID_AMOUNT');return v;};
const text=(v,max=160)=>{if(typeof v!=='string'||v.length>max||/[<>]/.test(v))throw Error('INVALID_FINANCE_REQUEST');return v.trim();};
const consent=b=>{if(b.agreement!==true||b.policy_version!==CRYPTO_POLICY)throw Error('CONSENT_REQUIRED');return {agreement:true,policy_version:CRYPTO_POLICY};};
export function validateFinance(action,b){
 if(['finance_pause','finance_account','finance_admin','finance_reconcile'].includes(action))return {};
 if(['finance_invoice_get','finance_invoice_cancel','finance_invoice_check'].includes(action))return {invoice_id:uuid(b.invoice_id),...(action==='finance_invoice_check'&&b.txid?{txid:text(b.txid,66)}:{})};
 if(action==='finance_auto_renew'){if(typeof b.enabled!=='boolean')throw Error('INVALID_FINANCE_REQUEST');return {membership_id:uuid(b.membership_id),enabled:b.enabled,...(b.enabled?consent(b):{})};}
 if(action==='finance_invoice_create'||action==='finance_balance_buy'){
  const c=consent(b),r={...c,request_key:uuid(b.request_key)};
  if(action==='finance_balance_buy')return {...r,product_id:uuid(b.product_id),product_revision:integer(b.product_revision)};
  if(!Object.hasOwn(NETWORKS,b.network))throw Error('INVALID_NETWORK');if(!['topup','course','membership'].includes(b.kind))throw Error('INVALID_PRODUCT_KIND');
  return {...r,kind:b.kind,network:b.network,...(b.kind==='topup'?{usd_minor:integer(b.usd_minor)}:{product_id:uuid(b.product_id),product_revision:integer(b.product_revision)})};
 }
 if(action==='finance_address_add'){if(!Object.hasOwn(NETWORKS,b.network))throw Error('INVALID_NETWORK');return {network:b.network,address:text(b.address,80),merchant_reference:text(b.merchant_reference,120)};}
 if(action==='finance_config_save'){
  const rate=text(b.quote_rate_microusd,18);if(!/^\d{1,18}$/.test(rate)||BigInt(rate)<=0n)throw Error('INVALID_FINANCE_CONFIG');
  const until=text(b.quote_expires_at,40);if(!Number.isFinite(Date.parse(until))||Date.parse(until)<=Date.now()||Date.parse(until)>Date.now()+86400000)throw Error('INVALID_FINANCE_CONFIG');
  const min=integer(b.topup_min_minor),max=integer(b.topup_max_minor);if(max<min)throw Error('INVALID_FINANCE_CONFIG');
  return {merchant_reference:text(b.merchant_reference,120),quote_rate_microusd:rate,quote_expires_at:new Date(until).toISOString(),topup_min_minor:min,topup_max_minor:max,invoice_minutes:integer(b.invoice_minutes,5,60)};
 }
 if(action==='finance_product_save'){
  if(!['course','membership'].includes(b.product_kind)||typeof b.active!=='boolean'||!b.scope||typeof b.scope!=='object')throw Error('INVALID_FINANCE_REQUEST');
  const name=text(b.name,160);if(!name)throw Error('INVALID_FINANCE_REQUEST');const r={id:b.id?uuid(b.id):null,name,description:text(b.description||'',1200),expected_revision:integer(b.expected_revision,0),product_kind:b.product_kind,active:b.active,scope:b.scope,price_minor:b.price_minor===null?null:integer(b.price_minor),validity_days:b.validity_days===null?null:integer(b.validity_days,1,36500),period_unit:null,period_count:null};
  if(r.active&&r.price_minor===null)throw Error('PRODUCT_NOT_AVAILABLE');
  if(b.product_kind==='membership'){if(!['day','month','year'].includes(b.period_unit))throw Error('INVALID_PERIOD');r.period_unit=b.period_unit;r.period_count=integer(b.period_count,1,b.period_unit==='year'?10:365);r.validity_days=null;}
  return r;
 }
 throw Error('UNKNOWN_ACTION');
}
export function usdtFinance({rpc,fetcher=fetch,settings={}}){
 const provider=nowpaymentsWorker({rpc,key:settings.nowpaymentsKey,fetcher,settings});
 const reader=chainReader({fetcher,tronUrl:settings.tronUrl,tronKey:settings.tronKey,ethereumUrl:settings.ethereumUrl});
 const live=()=>settings.mode==='live'&&settings.merchantReady===true;
 const requireLive=()=>{if(!live())throw Object.assign(Error('PAYMENTS_NOT_CONFIGURED'),{status:503});};
 async function reconcile(invoice,txid){
  requireLive();if(invoice.provider_payment_id)return provider.process({payment_id:invoice.provider_payment_id,merchant_order_id:invoice.id,network:invoice.network});const proof=await reader.verify(invoice,txid);
  if(proof.state==='verified')return await rpc('zb_finance_settle',{p_invoice:invoice.id,p_proof:proof});
  await rpc('zb_crypto_work',{p_action:'observation',p_data:{invoice_id:invoice.id,txid:txidFor(invoice.network,txid),...proof}});
  return {ok:false,state:proof.state,reason:proof.reason||null};
 }
 async function run(){requireLive();const providerResult=await provider.run();const items=await rpc('zb_crypto_work',{p_action:'pending',p_data:{}});let checked=0,settled=0,unavailable=0;for(const i of items){try{const candidates=i.submitted_txid?[i.submitted_txid]:await reader.discover(i);for(const txid of candidates){checked++;const r=await reconcile(i,txid);if(r.ok){settled++;break;}}}catch{unavailable++;}}
  await rpc('zb_crypto_work',{p_action:'maintenance',p_data:{}});return {checked,settled,unavailable,provider:providerResult};
 }
 async function handle(action,body,{user,session,command,reauthenticate}){
  const data=validateFinance(action,body),query=d=>rpc('zb_finance_command',{p_actor:user.id,p_session:session,p_action:action,p_data:d||data});
  await command('session_check');
  if(['finance_pause','finance_admin','finance_config_save','finance_product_save','finance_address_add','finance_reconcile'].includes(action))await command('admin_check');
  if(action==='finance_account'){const m=await query();m.config.enabled=m.config.enabled&&live();m.config.collection_status=m.config.enabled?'live':'not_configured';m.config.supported_networks=['TRC20','ERC20'];m.config.default_network='TRC20';return m;}
  if(action==='finance_admin'){const m=await query();m.runtime_enabled=live();return m;}
  if(['finance_invoice_create','finance_balance_buy','finance_invoice_check','finance_reconcile'].includes(action)||(action==='finance_auto_renew'&&data.enabled))requireLive();
  if(action==='finance_invoice_create'){const h=await reader.head(data.network);if(settings.nowpaymentsKey){const invoice=await rpc('zb_nowpayments_reserve',{p_actor:user.id,p_session:session,p_data:{...data,chain_checked:true,start_block:h.block}});if(invoice.provider_create_claim)return provider.create(invoice);return invoice;}return await query({...data,chain_checked:true,start_block:h.block});}
  if(action==='finance_invoice_check'){const invoice=await rpc('zb_crypto_work',{p_action:'get',p_data:{invoice_id:data.invoice_id,user_id:user.id}});if(invoice.state==='paid')return {ok:true,reused:true};const tx=data.txid||invoice.submitted_txid;if(tx)return await reconcile(invoice,tx);const candidates=await reader.discover(invoice);for(const candidate of candidates){const r=await reconcile(invoice,candidate);if(r.ok)return r;}return {ok:false,state:'pending'};}
  if(action==='finance_reconcile')return reauthenticate(()=>run());
  if(action==='finance_address_add'){const address=await addressFor(data.network,data.address);return reauthenticate(()=>query({...data,address:address.address,address_hex:address.hex}));}
  if(['finance_balance_buy','finance_product_save','finance_config_save'].includes(action)||(action==='finance_auto_renew'&&data.enabled))return reauthenticate(()=>query());
  return query();
 }
 return {handle,run,live};
}
export function createReconcileHandler({url,key,secret,settings={},fetcher=fetch}){
 const rpc=async(name,data)=>{const r=await fetcher(url+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(data)});const d=await r.json();if(!r.ok)throw Error('RECONCILE_FAILED');return d;};const finance=usdtFinance({rpc,fetcher,settings});
 return async req=>{const headers={'Content-Type':'application/json','Cache-Control':'no-store'};if(!secret||secret.length<32||!finance.live())return Response.json({code:'PAYMENTS_NOT_CONFIGURED'},{status:503,headers});
  const received=req.headers.get('Authorization')?.replace(/^Bearer /,'')||'',hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).join(',');
  if(req.method!=='POST'||await hash(received)!==await hash(secret))return Response.json({code:'AUTH_REQUIRED'},{status:401,headers});try{return Response.json(await finance.run(),{headers});}catch{return Response.json({code:'RECONCILE_FAILED'},{status:503,headers});}
 };
}
