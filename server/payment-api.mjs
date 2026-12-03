import {createPaymentService,UnconfiguredPaymentAdapter} from './payment-service.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const errors={PAYMENT_REQUIRES_REVIEW:[409,'该订单已有服务商请求，正在恢复核对，请勿重复创建或付款。'],PROVIDER_PAYMENT_ID_INVALID:[409,'服务商付款编号格式无效，已保留记录。'],PROVIDER_ORDER_MISMATCH:[409,'服务商订单关联不一致，已阻止付款。'],PROVIDER_NETWORK_MISMATCH:[409,'服务商返回的网络不一致，已阻止付款。'],PROVIDER_AMOUNT_MISMATCH:[409,'支付服务商返回金额与本订单USDT金额不一致，尚未提供付款地址。服务商费用或报价尚未核对，请勿转账。'],PROVIDER_REQUEST_FAILED:[503,'支付服务商暂未分配付款信息，请稍后重试或更换USDT网络。'],PROVIDER_EXPIRY_UNVERIFIED:[409,'付款信息已失效，请重新获取。'],PAYMENT_IN_PROGRESS:[409,'已检测到付款，正在确认或核对，请勿重复付款。'],AUTH_REQUIRED:[401,'请先登录。'],SESSION_EXPIRED:[401,'登录已失效，请重新登录。'],ACCOUNT_RESTRICTED:[403,'账户暂不可用。'],ADMIN_REQUIRED:[403,'需要管理员权限。'],PAYMENTS_CLOSED:[503,'支付服务尚未开放，暂不接受实际付款。'],PROVIDER_NOT_CONFIGURED:[503,'支付服务商尚未完成配置。'],ORDER_NOT_FOUND:[404,'订单不存在或不可访问。'],ORDER_NOT_PAYABLE:[409,'订单已失效或当前不能付款。'],PAYMENT_NOT_FOUND:[404,'支付请求不存在或不可访问。'],PAYMENT_ALREADY_VERIFIED:[409,'付款已核验，等待后续业务处理。'],PAYMENT_RATE_LIMIT:[429,'查询过于频繁，请稍后重试。'],INVALID_PAYMENT_REQUEST:[400,'支付请求参数无效。'],IDEMPOTENCY_CONFLICT:[409,'请求标识已用于其他支付选择。'],PROVIDER_CREATE_UNCERTAIN:[503,'支付请求分配结果暂不能确认，请勿重复创建，稍后查询。'],PROVIDER_IDENTITY_MISMATCH:[409,'支付资料核验异常，已保留记录供核对。'],INVALID_CHAIN_EVIDENCE:[409,'交易证据未通过核验，暂不确认到账。'],REASON_REQUIRED:[400,'请填写有效的处理说明。'],INVALID_PAYMENT_SIGNATURE:[401,'回调签名或有效期校验失败。'],CALLBACK_REPLAY_CONFLICT:[409,'回调事件与已有记录不一致。']};
export function createStage5Handlers({url,key,fetcher=fetch,adapter=new UnconfiguredPaymentAdapter(),environment='production',status=null,allowedOrigins=['https://wuxufinance.github.io','http://127.0.0.1:4173','http://localhost:4173']}){
 const remote=async(path,body,auth)=>{const r=await fetcher(url+path,{method:body===undefined?'GET':'POST',headers:{apikey:key,Authorization:auth||'Bearer '+key,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(12000)});const d=await r.json();if(!r.ok)throw Error(d.message||d.msg||'PAYMENT_SERVICE_UNAVAILABLE');return d;};
 const rpc=(name,data)=>remote('/rest/v1/rpc/'+name,data),service=createPaymentService({rpc,adapter,environment});
 const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store, max-age=0','Pragma':'no-cache','Vary':'Origin, Authorization','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type'};
 const fail=(e,h=headers)=>{const code=Object.keys(errors).find(k=>String(e.message).includes(k));return new Response(JSON.stringify(code?{code,error:errors[code][1]}:{code:'PAYMENT_SERVICE_UNAVAILABLE',error:'支付服务暂不可用，请稍后重试。'}),{status:code?errors[code][0]:503,headers:h});};
 const api=async req=>{
  const origin=req.headers.get('Origin'),h={...headers,...(allowedOrigins.includes(origin)?{'Access-Control-Allow-Origin':origin}:{})},reply=(v,s=200)=>new Response(JSON.stringify(v),{status:s,headers:h});
  if(origin&&!allowedOrigins.includes(origin))return reply({error:'此访问来源未获许可。'},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:h});
  if(req.method==='GET'&&status){try{return reply(await status());}catch{return reply({code:'PAYMENT_SERVICE_UNAVAILABLE',live_payments:false},503);}}
  if(req.method==='GET')return reply({service:'WUXU FINANCE payment-service',mode:environment==='production'?'off':'isolated_test',live_payments:false});
  if(req.method!=='POST')return reply({error:'仅支持POST查询。'},405);
  try{
   const raw=await req.text();if(raw.length>4096)return reply({error:'请求过大。'},413);
   let b;try{b=JSON.parse(raw);}catch{throw Error('INVALID_PAYMENT_REQUEST');}
   if(!b||Array.isArray(b)||Object.keys(b).some(k=>!['action','data'].includes(k))||!['config','create','get','list','check','refund_request','admin_list','admin_exceptions','admin_get','admin_note','admin_revalidate'].includes(b.action)||!b.data||Array.isArray(b.data)||typeof b.data!=='object')throw Error('INVALID_PAYMENT_REQUEST');
   const auth=req.headers.get('Authorization');if(!/^Bearer [A-Za-z0-9._-]+$/.test(auth||''))throw Error('AUTH_REQUIRED');
   let user;try{user=await remote('/auth/v1/user',undefined,auth);}catch{throw Error('SESSION_EXPIRED');}
   let claims;try{claims=JSON.parse(atob(auth.slice(7).split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));}catch{throw Error('AUTH_REQUIRED');}
   if(!uuid.test(user.id)||user.is_anonymous||claims.sub!==user.id||!uuid.test(claims.session_id))throw Error('AUTH_REQUIRED');
   if(['create','check','admin_revalidate'].includes(b.action)){const r=await rpc('zb_auth_rate',{p_buckets:['payment5:'+user.id],p_limits:[12],p_seconds:[60]});if(!r.allowed)throw Error('PAYMENT_RATE_LIMIT');}
   return reply(await service.command(user.id,claims.session_id,b.action,b.data));
  }catch(e){return fail(e,h);}
 };
 const webhook=async req=>{
  if(req.method==='GET')return Response.json(status?{...await status(),service:'WUXU FINANCE payment callback'}:{service:'WUXU FINANCE payment callback',mode:'off',live_payments:false},{headers});
  if(!((environment==='isolated_test'&&adapter.name==='isolated_mock')||(environment==='live'&&adapter.environment==='live'&&adapter.name==='nowpayments')))return fail(Error('PAYMENTS_CLOSED'));
  if(req.method!=='POST')return new Response(null,{status:405,headers});
  try{const raw=await req.text();if(raw.length>32768)return new Response(null,{status:413,headers});const r=await service.callback(raw,req.headers);return Response.json(r,{status:202,headers});}catch(e){return fail(e);}
 };
 return {api,webhook,service};
}
