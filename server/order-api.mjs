// Phase 4 is deliberately independent of payment and fulfillment endpoints.
const actions=new Set(['config','create','list','get','cancel','admin_list','admin_get','admin_cancel','admin_cancel_product']);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const errors={PAYMENT_IN_PROGRESS:[409,'已检测到付款，正在确认或核对，请勿重复付款。'],PURCHASE_TERMS_REQUIRED:[400,'请先阅读并主动同意购买条款及即时提供数字内容说明。'],PAYMENT_AWAITING_AUTHORIZATION:[409,'付款已核验，当前不能取消或重建，请等待业务处理。'],AUTH_REQUIRED:[401,'请先登录。'],SESSION_EXPIRED:[401,'登录已失效，请重新登录。'],ACCOUNT_RESTRICTED:[403,'账户暂不可用。'],ADMIN_REQUIRED:[403,'需要管理员权限。'],ORDERING_CLOSED:[403,'订单创建尚未开放。支付服务尚未开放，暂不接受实际付款。'],PRODUCT_NOT_AVAILABLE:[409,'商品不存在、已停用或不允许购买。'],COURSE_NOT_PUBLISHED:[409,'讲次尚未发布，不能创建订单。'],ALREADY_OWNED:[409,'已拥有覆盖此商品的长期权益，无需重复购买。'],IDEMPOTENCY_CONFLICT:[409,'请求标识已用于其他商品，请刷新后重试。'],ORDER_RATE_LIMIT:[429,'操作过于频繁，请稍后重试。'],ORDER_NOT_FOUND:[404,'订单不存在或不可访问。'],REASON_REQUIRED:[400,'请填写3至300字的处理原因。'],INVALID_ORDER_REQUEST:[400,'订单请求参数无效。']};
export function createOrderHandler({url,key,fetcher=fetch,allowedOrigins=['https://wuxufinance.github.io','http://127.0.0.1:4173','http://localhost:4173']}){
 return async req=>{
  const origin=req.headers.get('Origin'),headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store, max-age=0','Pragma':'no-cache','Vary':'Origin, Authorization','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type'};
  if(allowedOrigins.includes(origin))headers['Access-Control-Allow-Origin']=origin;
  const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
  if(origin&&!allowedOrigins.includes(origin))return reply({error:'此访问来源未获许可。'},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return reply({error:'仅支持POST请求。'},405);
  async function remote(path,body,authorization){
   const r=await fetcher(url+path,{method:body===undefined?'GET':'POST',headers:{apikey:key,Authorization:authorization||'Bearer '+key,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(12000)});
   const value=await r.json();if(!r.ok)throw Error(value.message||value.msg||'UPSTREAM_FAILED');return value;
  }
  try{
   const raw=await req.text();if(raw.length>4096)return reply({error:'请求过大。'},413);
   let body;try{body=JSON.parse(raw);}catch{throw Error('INVALID_ORDER_REQUEST');}
   if(!body||Array.isArray(body)||!actions.has(body.action)||Object.keys(body).some(k=>!['action','data'].includes(k))||!body.data||typeof body.data!=='object'||Array.isArray(body.data))throw Error('INVALID_ORDER_REQUEST');
   const authorization=req.headers.get('Authorization');if(!/^Bearer [A-Za-z0-9._-]+$/.test(authorization||''))throw Error('AUTH_REQUIRED');
   let user;try{user=await remote('/auth/v1/user',undefined,authorization);}catch{throw Error('SESSION_EXPIRED');}
   let claims;try{claims=JSON.parse(atob(authorization.slice(7).split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));}catch{throw Error('AUTH_REQUIRED');}
   if(!uuid.test(user.id)||user.is_anonymous||claims.sub!==user.id||!uuid.test(claims.session_id))throw Error('AUTH_REQUIRED');
   if(body.action==='create'){
    const rate=await remote('/rest/v1/rpc/zb_auth_rate',{p_buckets:['order4:user:'+user.id],p_limits:[30],p_seconds:[60]});
    if(!rate.allowed)throw Error('ORDER_RATE_LIMIT');
   }
   return reply(await remote('/rest/v1/rpc/zb_order4_command',{p_actor:user.id,p_session:claims.session_id,p_action:body.action,p_data:body.data}));
  }catch(e){
   const code=Object.keys(errors).find(k=>String(e.message).includes(k));
   if(code)return reply({code,error:errors[code][1]},errors[code][0]);
   return reply({code:'ORDER_SERVICE_UNAVAILABLE',error:'订单服务暂不可用，请稍后重试。'},503);
  }
 };
}
