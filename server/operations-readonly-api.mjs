// Query-only endpoint. No password, MFA enrollment, business mutation or configuration-write route.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fields={session:['record_entry'],statistics:['start','end'],dashboard:['start','end'],config:[],list:['module','search','status','offset','user_id','id','start','end','filters'],detail:['module','id'],announcements:[]};
export function createReadonlyOperationsHandler({url,key,fetcher=fetch,allowedOrigins=['https://wuxufinance.github.io','http://127.0.0.1:4173','http://localhost:4173']}={}){
 const query=async(path,body,auth)=>{const r=await fetcher(url+path,{method:body===undefined?'GET':'POST',headers:{apikey:key,Authorization:auth||'Bearer '+key,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});let v;try{v=await r.json();}catch{throw Error('SERVICE_UNAVAILABLE');}if(!r.ok)throw Error(v.message||v.msg||'SERVICE_UNAVAILABLE');return v;};
 return async req=>{
  const origin=req.headers.get('Origin'),headers={'Content-Type':'application/json','Cache-Control':'private, no-store, max-age=0','Pragma':'no-cache','Vary':'Origin, Authorization','X-Content-Type-Options':'nosniff','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization,apikey,content-type',...(allowedOrigins.includes(origin)?{'Access-Control-Allow-Origin':origin}:{})},reply=(v,status=200)=>Response.json(v,{status,headers});
  if(origin&&!allowedOrigins.includes(origin))return reply({code:'ORIGIN_DENIED'},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method==='GET')return reply({service:'WUXU operations read-only',business_writes:false,live_transactions:false});
  if(req.method!=='POST')return reply({code:'METHOD_NOT_ALLOWED'},405);
  try{
   if(Number(req.headers.get('content-length')||0)>16384)throw Error('INVALID_OPERATIONS_REQUEST');
   const reader=req.body?.getReader();if(!reader)throw Error('INVALID_OPERATIONS_REQUEST');let length=0;const chunks=[];for(;;){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>16384){await reader.cancel();throw Error('INVALID_OPERATIONS_REQUEST');}chunks.push(value);}
   const bytes=new Uint8Array(length);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}let b;try{b=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw Error('INVALID_OPERATIONS_REQUEST');}
   if(!b||Array.isArray(b)||Object.keys(b).some(k=>!['action','data'].includes(k))||typeof b.action!=='string'||!Object.hasOwn(fields,b.action)||!b.data||Array.isArray(b.data)||typeof b.data!=='object'||Object.keys(b.data).some(k=>!fields[b.action].includes(k)))throw Error('INVALID_OPERATIONS_REQUEST');
   const auth=req.headers.get('Authorization');if(!/^Bearer [A-Za-z0-9._-]+$/.test(auth||''))throw Error('AUTH_REQUIRED');
   let user;try{user=await query('/auth/v1/user',undefined,auth);}catch{throw Error('SESSION_EXPIRED');}
   let claims;try{claims=JSON.parse(atob(auth.slice(7).split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));}catch{throw Error('AUTH_REQUIRED');}
   if(!uuid.test(user.id)||user.is_anonymous||user.id!==claims.sub||!uuid.test(claims.session_id))throw Error('AUTH_REQUIRED');
   const params={p_actor:user.id,p_session:claims.session_id};
   if(b.action!=='announcements'){
    await query('/rest/v1/rpc/zb_ops7_read',{...params,p_action:'session',p_data:{}});
    if(user.factors?.some(f=>f.status==='verified')&&claims.aal!=='aal2')throw Error('MFA_REQUIRED');
   }
   const rate=await query('/rest/v1/rpc/zb_auth_rate',{p_buckets:['ops7readonly:'+user.id],p_limits:[90],p_seconds:[60]});if(!rate.allowed)throw Error('RATE_LIMIT');
   return reply(await query(b.action==='announcements'?'/rest/v1/rpc/zb_ops7_announcements_for_user':'/rest/v1/rpc/zb_ops7_read',b.action==='announcements'?params:{...params,p_action:b.action,p_data:b.data}));
  }catch(e){const code=['AUTH_REQUIRED','SESSION_EXPIRED','ADMIN_REQUIRED','CAPABILITY_REQUIRED','ACCOUNT_RESTRICTED','MFA_REQUIRED','INVALID_OPERATIONS_REQUEST','INVALID_DATE_RANGE','RATE_LIMIT'].find(c=>String(e.message).includes(c))||'SERVICE_UNAVAILABLE';return reply({code,error:({AUTH_REQUIRED:'请先登录。',SESSION_EXPIRED:'登录已失效，请重新登录。',ADMIN_REQUIRED:'需要管理员身份。',CAPABILITY_REQUIRED:'没有此项查询权限。',MFA_REQUIRED:'请先完成多因素认证。',RATE_LIMIT:'查询过于频繁，请稍后重试。',SERVICE_UNAVAILABLE:'查询服务暂不可用。'})[code]||'查询未执行，请检查参数及账户状态。'},/AUTH_REQUIRED|SESSION_EXPIRED/.test(code)?401:/ADMIN_REQUIRED|CAPABILITY_REQUIRED|ACCOUNT_RESTRICTED|MFA_REQUIRED/.test(code)?403:code==='RATE_LIMIT'?429:code==='SERVICE_UNAVAILABLE'?503:400);}
 };
}
