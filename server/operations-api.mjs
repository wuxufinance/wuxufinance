const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const readActions=new Set(['session','dashboard','statistics','config','list','detail','announcements']);
const fields={announcements:[],mfa_list:[],mfa_enroll:[],mfa_challenge:['factor_id'],mfa_verify:['factor_id','challenge_id','code'],session:['record_entry'],dashboard:['start','end'],statistics:['start','end'],config:[],list:['module','search','status','offset','user_id','id','start','end','filters'],detail:['module','id'],export:['module','search','status','offset','user_id','start','end','filters'],user_set:['user_id','status'],internal_set:['user_id','enabled'],role_set:['user_id','role'],permission_set:['user_id','capability','enabled'],grant:['user_id','scope','starts_at','expires_at'],revoke_internal:['id'],product_set:['sku','revision','name','description','enabled'],price_set:['sku','revision','amount_atomic'],sync_products:[],draft:['course_id','series_id','lesson','title','description'],order_cancel:['number'],retry:['id'],reverify:['id'],refund_request:['order_id','amount_atomic','kind'],refund_review:['id','state'],announce:['title','body','audience','published'],note:['module','id'],config_set:['key','value'],emergency_stop:[]};
const known=['OPERATIONS_ACTION_UNAVAILABLE','ADMIN_ACCOUNT_PROTECTED','OPERATIONS_WRITES_CLOSED','ADMIN_REQUIRED','CAPABILITY_REQUIRED','AUTH_REQUIRED','SESSION_EXPIRED','ACCOUNT_RESTRICTED','REAUTH_REQUIRED','MFA_REQUIRED','REASON_REQUIRED','INVALID_OPERATIONS_REQUEST','INVALID_DATE_RANGE','NOT_FOUND','REVISION_CONFLICT','INVALID_PRICE','FREE_COURSE_PROTECTED','COMMERCIAL_RIGHTS_PROTECTED','INVALID_REFUND','INVALID_REFUND_TRANSITION','CORE_CONFIGURATION_LOCKED','KEEP_LAST_ADMIN','KEEP_OWN_ACCESS','INTERNAL_IDENTITY_REQUIRED','DUPLICATE_OPERATION','RATE_LIMIT'];
export function createOperationsHandler({url,key,fetcher=fetch,performVerifiedAction=null,allowedOrigins=['https://wuxufinance.github.io','http://127.0.0.1:4173','http://localhost:4173']}={}){
 const remote=async(path,body,token,method=body===undefined?'GET':'POST')=>{
  const r=await fetcher(url+path,{method,headers:{apikey:key,Authorization:token||'Bearer '+key,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});let d;try{d=await r.json();}catch{throw Error('SERVICE_UNAVAILABLE');}if(!r.ok)throw Error(d.message||d.msg||'SERVICE_UNAVAILABLE');return d;
 },rpc=(name,data)=>remote('/rest/v1/rpc/'+name,data);
 return async req=>{
  const origin=req.headers.get('Origin'),headers={'Content-Type':'application/json','Cache-Control':'private, no-store, max-age=0','Pragma':'no-cache','Vary':'Origin, Authorization','X-Content-Type-Options':'nosniff','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization,apikey,content-type',...(allowedOrigins.includes(origin)?{'Access-Control-Allow-Origin':origin}:{})},reply=(b,status=200)=>Response.json(b,{status,headers});
  if(origin&&!allowedOrigins.includes(origin))return reply({code:'ORIGIN_DENIED',error:'此访问来源未获许可。'},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method==='GET')return reply({service:'WUXU operations7',live_transactions:false,refund_execution:false});
  if(req.method!=='POST')return reply({code:'METHOD_NOT_ALLOWED'},405);
  let actor,session;
  try{
   if(Number(req.headers.get('content-length')||0)>20000)throw Error('INVALID_OPERATIONS_REQUEST');
   const reader=req.body?.getReader();if(!reader)throw Error('INVALID_OPERATIONS_REQUEST');let n=0,chunks=[];
   for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>20000){await reader.cancel();throw Error('INVALID_OPERATIONS_REQUEST');}chunks.push(value);}
   const bytes=new Uint8Array(n);let i=0;for(const c of chunks){bytes.set(c,i);i+=c.length;}
   let b;try{b=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw Error('INVALID_OPERATIONS_REQUEST');}
   if(!b||Array.isArray(b)||Object.keys(b).some(k=>!['action','data','current_password'].includes(k))||!Object.hasOwn(fields,b.action)||!b.data||Array.isArray(b.data)||typeof b.data!=='object')throw Error('INVALID_OPERATIONS_REQUEST');
   const mfa=b.action.startsWith('mfa_'),write=!readActions.has(b.action)&&!mfa,allowed=[...fields[b.action],...(write?['confirm','request_id','reason']:[])];
   if(Object.keys(b.data).some(k=>!allowed.includes(k)))throw Error('INVALID_OPERATIONS_REQUEST');
   const auth=req.headers.get('Authorization');if(!/^Bearer [A-Za-z0-9._-]+$/.test(auth||''))throw Error('AUTH_REQUIRED');
   let user;try{user=await remote('/auth/v1/user',undefined,auth);}catch{throw Error('SESSION_EXPIRED');}
   let claims;try{claims=JSON.parse(atob(auth.slice(7).split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));}catch{throw Error('AUTH_REQUIRED');}
   actor=user.id;session=claims.session_id;if(!uuid.test(actor)||user.is_anonymous||claims.sub!==actor||!uuid.test(session))throw Error('AUTH_REQUIRED');
   const params={p_actor:actor,p_session:session};
   if(b.action==='announcements'){const rate=await rpc('zb_auth_rate',{p_buckets:['ops7:bulletins:'+actor],p_limits:[30],p_seconds:[60]});if(!rate.allowed)throw Error('RATE_LIMIT');return reply(await rpc('zb_ops7_announcements_for_user',params));}
   await rpc('zb_ops7_read',{...params,p_action:'session',p_data:{}});
   if(!mfa&&user.factors?.some(f=>f.status==='verified')&&claims.aal!=='aal2')throw Error('MFA_REQUIRED');
   const rate=await rpc('zb_auth_rate',{p_buckets:['ops7:'+actor+':'+(write?'write':'read')],p_limits:[mfa?6:write?10:90],p_seconds:[60]});if(!rate.allowed)throw Error('RATE_LIMIT');
   if(mfa){
    const factors=(user.factors||[]).filter(f=>f.factor_type==='totp');
    if(b.action==='mfa_list')return reply({factors:factors.map(f=>({id:f.id,status:f.status,friendly_name:f.friendly_name})),aal:claims.aal});
    if(b.action==='mfa_enroll'){
     if(factors.some(f=>f.status==='verified'))throw Error('MFA_REQUIRED');
     if(typeof b.current_password!=='string'||!b.current_password||b.current_password.length>128)throw Error('REAUTH_REQUIRED');
     let fresh;try{fresh=await remote('/auth/v1/token?grant_type=password',{email:user.email,password:b.current_password});if(fresh.user?.id!==actor)throw Error('REAUTH_REQUIRED');}catch{throw Error('REAUTH_REQUIRED');}finally{b.current_password=undefined;}
     try{return reply(await remote('/auth/v1/factors',{factor_type:'totp',friendly_name:'WUXU administrator'},auth));}finally{if(fresh?.access_token)try{await remote('/auth/v1/logout?scope=local',undefined,'Bearer '+fresh.access_token,'POST');}catch{}}

    }
    const factor=b.data.factor_id;if(!uuid.test(factor)||!factors.some(f=>f.id===factor))throw Error('INVALID_OPERATIONS_REQUEST');
    if(b.action==='mfa_challenge')return reply(await remote('/auth/v1/factors/'+factor+'/challenge',{},auth));
    if(!uuid.test(b.data.challenge_id)||!/^\d{6}$/.test(b.data.code||''))throw Error('INVALID_OPERATIONS_REQUEST');
    return reply(await remote('/auth/v1/factors/'+factor+'/verify',{challenge_id:b.data.challenge_id,code:b.data.code},auth));
   }
   if(write){
    if(b.data.confirm!=='CONFIRM'||!uuid.test(b.data.request_id)||typeof b.current_password!=='string'||b.current_password.length<1||b.current_password.length>128)throw Error('REAUTH_REQUIRED');
    let fresh;try{fresh=await remote('/auth/v1/token?grant_type=password',{email:user.email,password:b.current_password});if(fresh.user?.id!==actor)throw Error('REAUTH_REQUIRED');}catch{throw Error('REAUTH_REQUIRED');}finally{b.current_password=undefined;}
    try{const result=await rpc('zb_ops7_command',{...params,p_action:b.action,p_data:b.data,p_reauthenticated:true});if(performVerifiedAction&&['retry','reverify'].includes(b.action)){const outcome=await performVerifiedAction(b.action,b.data);return reply({...result,worker_result:outcome});}return reply(result);}
    finally{if(fresh?.access_token)try{await remote('/auth/v1/logout?scope=local',undefined,'Bearer '+fresh.access_token,'POST');}catch{/* Never expose or retain the temporary token. */}}
   }
   return reply(await rpc('zb_ops7_read',{...params,p_action:b.action,p_data:b.data}));
  }catch(e){
   const code=known.find(k=>String(e.message).includes(k))||'SERVICE_UNAVAILABLE';
   if(actor&&session)try{await rpc('zb_auth_log',{p_user:actor,p_session:session,p_event:'operations7_denied',p_success:false,p_browser:'',p_device:'',p_network:'',p_reason:code});}catch{}
   const status=/AUTH_REQUIRED|SESSION_EXPIRED|REAUTH_REQUIRED/.test(code)?401:/ADMIN_REQUIRED|CAPABILITY_REQUIRED|MFA_REQUIRED|ACCOUNT_RESTRICTED/.test(code)?403:code==='NOT_FOUND'?404:code==='RATE_LIMIT'?429:code==='SERVICE_UNAVAILABLE'?503:/CONFLICT|DUPLICATE|PROTECTED|KEEP_/.test(code)?409:400;
   return reply({code,error:({OPERATIONS_WRITES_CLOSED:'管理写操作尚未通过发布验收，当前仅开放查询。',REAUTH_REQUIRED:'请重新输入当前管理员密码并确认操作。',MFA_REQUIRED:'请先完成管理员多因素认证。',ADMIN_REQUIRED:'需要有效管理员身份。',CAPABILITY_REQUIRED:'当前管理员没有此项权限。',REVISION_CONFLICT:'数据已变化，请刷新后重新确认。',SERVICE_UNAVAILABLE:'管理服务暂不可用，请稍后重试。',RATE_LIMIT:'操作过于频繁，请稍后重试。'})[code]||'请求未执行，请检查操作条件、权限及输入。'},status);
  }
 };
}
