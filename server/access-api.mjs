// Narrow access-only endpoint. No registration, prices, orders or payment actions.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const actions=new Set(['catalog','course','download','grade','summary','users','user','audit','internal_set','grant','revoke','labs','tool','public_tool']);
const errors={AUTH_REQUIRED:[401,'请先登录。'],SESSION_EXPIRED:[401,'登录已过期，请重新登录。'],ACCOUNT_RESTRICTED:[403,'账户暂不可用。'],ADMIN_REQUIRED:[403,'只有管理员可以执行此操作。'],COURSE_ACCESS_REQUIRED:[403,'暂无本讲访问权限。购买服务尚未开放。'],COURSE_NOT_FOUND:[404,'课程不存在或尚未发布。'],FILE_NOT_AVAILABLE:[404,'配套文件暂不可用。'],COURSE_UPDATED:[409,'课程已更新，请刷新后重试。'],QUIZ_INCOMPLETE:[400,'请完整填写全部题目。'],INVALID_SCOPE:[400,'授权范围无效。'],INVALID_EXPIRY:[400,'授权期限无效。'],INVALID_GRANT:[400,'授权记录或操作参数无效。'],USER_NOT_FOUND:[404,'未找到该注册账户。'],CONFIRMATION_REQUIRED:[400,'请填写本次操作原因。']};
export function createAccessHandler({url,key,fetcher=fetch,privateModels={},allowedOrigins=['https://wuxufinance.github.io','http://127.0.0.1:4173','http://localhost:4173']}){
 const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
 async function remote(path,body,authorization){
  const r=await fetcher(url+path,{method:body===undefined?'GET':'POST',headers:authorization?{...headers,Authorization:authorization}:headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await r.json();if(!r.ok)throw Error(data.message||data.msg||'UPSTREAM_FAILED');return data;
 }
 return async req=>{
  const origin=req.headers.get('Origin'),cors={'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store, max-age=0','Pragma':'no-cache','Vary':'Origin, Authorization','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type'};
  if(origin&&allowedOrigins.includes(origin))cors['Access-Control-Allow-Origin']=origin;
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:cors});
  if(origin&&!allowedOrigins.includes(origin))return reply({error:'此访问来源未获许可。'},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  if(req.method!=='POST')return reply({error:'仅支持学习页面请求。'},405);
  try{
   const raw=await req.text();if(raw.length>150000)return reply({error:'请求过大。'},413);
   const body=JSON.parse(raw);if(!body||Array.isArray(body)||!actions.has(body.action))return reply({error:'操作不存在。'},400);
   let actor=null,session=null;
   const authorization=req.headers.get('Authorization');
   if(authorization){
    if(!/^Bearer [A-Za-z0-9._-]+$/.test(authorization))throw Error('AUTH_REQUIRED');
    let user;try{user=await remote('/auth/v1/user',undefined,authorization);}catch{throw Error('SESSION_EXPIRED');}
    let claims;try{claims=JSON.parse(atob(authorization.slice(7).split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));}catch{throw Error('AUTH_REQUIRED');}
    if(!uuid.test(user.id)||user.is_anonymous||claims.sub!==user.id||!uuid.test(claims.session_id))throw Error('AUTH_REQUIRED');
    actor=user.id;session=claims.session_id;
   }
   const action=body.action;
   // Reject management calls before any privileged RPC. The SQL function also
   // verifies the live session and administrator role independently.
   if(!actor&&!['catalog','course','download','grade','labs','tool','public_tool'].includes(action))throw Error('AUTH_REQUIRED');
   if(['course','download','grade','labs','tool'].includes(action)&&(!Number.isInteger(body.course_id)||body.course_id<1||body.course_id>100000))throw Error('COURSE_NOT_FOUND');
   if(['user','internal_set','grant'].includes(action)&&!uuid.test(body.user_id))throw Error('USER_NOT_FOUND');
   if(action==='revoke'&&!uuid.test(body.entitlement_id))throw Error('INVALID_GRANT');
   if(action==='grade'&&(!Number.isInteger(body.course_revision)||!body.answers||typeof body.answers!=='object'||Array.isArray(body.answers)||(actor&&!uuid.test(body.attempt_id))))throw Error('QUIZ_INCOMPLETE');
   const call=(a,data)=>remote('/rest/v1/rpc/zb_access_command',{p_actor:actor,p_session:session,p_action:a,p_data:data});
   if(action==='labs'||action==='tool'||action==='public_tool'){
    // These three existing standalone tools are deliberately free. Only results,
    // never model source, are public. No course ID or private tool ID is accepted.
    const freeTools={'household-budget':'wealthbudget','household-cashflow':'wealthcashflow','annual-cashflow':'wealthannual'};
    const publicId=action==='public_tool'&&Object.hasOwn(freeTools,body.tool_id)?freeTools[body.tool_id]:null;
    if(action==='public_tool'&&!publicId)return reply({error:'公开工具不存在。'},404);
    if(action!=='public_tool'){
     try{await call('labs',{course_id:body.course_id});}
     catch(error){
      // Editors can validate an unpublished lesson without exposing it to learners.
      // Both RPC calls independently verify the live session; `user` requires admin.
      if(!actor||!String(error.message).includes('COURSE_NOT_FOUND')||!Object.hasOwn(privateModels,body.course_id))throw error;
      const preview=await call('user',{user_id:actor});
      if(preview.profile?.role!=='admin'||preview.profile?.status!=='active')throw Error('ADMIN_REQUIRED');
      const drafts=await remote('/rest/v1/zb_courses?id=eq.'+body.course_id+'&published=eq.false&select=id');
      if(drafts.length!==1)throw Error('COURSE_NOT_FOUND');
     }
    }
    const models=privateModels[action==='public_tool'?1002:body.course_id]||{};
    if(action==='labs')return reply({labs:Object.entries(models).map(([id,m])=>({id,title:m.title,fields:m.fields,note:m.note,private:true}))});
    const id=publicId||body.tool_id;const model=typeof id==='string'&&Object.hasOwn(models,id)?models[id]:null;if(!model)return reply({error:'该课程不包含此工具。'},404);
    const data={};for(const field of model.fields){const value=body.inputs?.[field.key];if(typeof value!=='number'||!Number.isFinite(value)||value<field.min||value>field.max)return reply({error:'请检查输入范围：'+field.label},400);if(['years','payment'].includes(field.key)&&!Number.isInteger(value))return reply({error:'持有年限请使用整数。'},400);data[field.key]=value;}
    try{const stats=model.run(data),table=model.table?.(data),chart=model.chart?.(data);if(stats.some(([,value])=>/NaN|Infinity/.test(String(value))))return reply({error:'当前输入无法计算，请检查分母。'},400);return reply({stats,...(table?{table}:{}),...(chart?{chart}:{})});}
    catch(error){const message=String(error.message);return reply({error:message.length<140&&!/SQL|relation|column|function|syntax|permission|constraint/i.test(message)?message:'请检查实验输入参数。'},400);}
   }
   return reply(await call(action,body));
  }catch(error){
   const code=Object.keys(errors).find(k=>String(error.message).includes(k));
   if(code)return reply({code,error:errors[code][1]},errors[code][0]);
   return reply({code:'REQUEST_FAILED',error:'操作未完成，请检查输入或稍后重试。'},400);
  }
 };
}
