import {createCaptcha,sha256} from './captcha.mjs';
export const POLICY_VERSION='2026-11-29-v2';
export const normalizeEmail=s=>typeof s==='string'?s.trim().normalize('NFKC').toLowerCase():'';
export const validEmail=s=>s.length<=250&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s);
export const validPassword=p=>typeof p==='string'&&p.length>=12&&p.length<=128&&!/^\s+$/.test(p)&&new Set([...p]).size>3;
export const authActions=new Set(['auth_challenge','auth_register','auth_login','auth_logout','auth_change_password']);
const sid=token=>{try{return JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).session_id;}catch{return null;}};
const error=(code,status=400)=>Object.assign(new Error(code),{status});
function browserInfo(req){const a=req.headers.get('user-agent')||'';return {browser:/Edg\//.test(a)?'Edge':/Firefox\//.test(a)?'Firefox':/Chrome\//.test(a)?'Chrome':/Safari\//.test(a)?'Safari':'其他',device:/iPad|Tablet/.test(a)?'平板':/Android|iPhone/.test(a)?'手机':'电脑'};}
export function accountAuth({url,key,rpc,fetcher=fetch,captchaFactory=createCaptcha}){
 const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
 async function auth(path,body,{token,method='POST'}={}){
  const response=await fetcher(url+'/auth/v1/'+path,{method,headers:{...headers,...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  let data={};try{data=await response.json();}catch{}
  if(!response.ok)throw Object.assign(new Error(data.msg||data.message||data.error_description||data.code||'AUTH_FAILED'),{status:response.status,providerCode:data.code});
  return data;
 }
 async function fingerprint(req){
  // The last forwarded hop is supplied by the hosting proxy. Also enforce global/email/user caps.
  const ip=(req.headers.get('x-forwarded-for')||'unknown').split(',').at(-1).trim().slice(0,80),day=new Date().toISOString().slice(0,10);
  const hmac=await crypto.subtle.importKey('raw',new TextEncoder().encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC',hmac,new TextEncoder().encode('wuxu-network:'+day+':'+ip)))].map(b=>b.toString(16).padStart(2,'0')).join('');
 }
 async function limit(req,purpose,identity=''){
  const net=await fingerprint(req),emailKey=identity?await sha256('wuxu:'+identity):net,
   r=await rpc('zb_auth_rate',{p_buckets:[purpose+':global',purpose+':network:'+net,purpose+':subject:'+emailKey],p_limits:purpose==='register'?[60,5,3]:purpose==='challenge'?[600,80,80]:purpose==='login'?[600,40,10]:[100,15,8],p_seconds:purpose==='register'?[3600,3600,3600]:[900,900,900]});
  if(!r.allowed){if(r.first_block)await log(req,purpose,false,{reason:'rate_limited'});throw Object.assign(error('AUTH_RATE_LIMIT',429),{retry_after:r.retry_after});}return net;
 }
 async function log(req,event,success,{user=null,session=null,reason=''}={}){const info=browserInfo(req);await rpc('zb_auth_log',{p_user:user,p_session:session,p_event:event,p_success:success,p_browser:info.browser,p_device:info.device,p_network:await fingerprint(req),p_reason:reason});}
 async function checkCaptcha(body,purpose){
  if(typeof body.challenge_id!=='string'||!/^[0-9a-f-]{36}$/i.test(body.challenge_id)||typeof body.challenge_answer!=='string'||!/^[A-Z2-9]{6}$/i.test(body.challenge_answer.trim()))throw error('CAPTCHA_INVALID');
  const r=await rpc('zb_auth_challenge',{p_action:'take',p_id:body.challenge_id,p_purpose:purpose,p_hash:await sha256(body.challenge_id+':'+body.challenge_answer.trim().toUpperCase())});if(!r.ok)throw error('CAPTCHA_INVALID');
 }
 async function reauthenticate(req,user,password){
  await limit(req,'reauth',user.id);if(typeof password!=='string'||!password||password.length>128)throw error('REAUTH_FAILED',401);
  try{const r=await auth('token?grant_type=password',{email:user.email,password});if(r.user?.id!==user.id)throw error('REAUTH_FAILED',401);return r;}
  catch{await log(req,'reauth',false,{user:user.id,reason:'invalid_credentials'});throw error('REAUTH_FAILED',401);}
 }
 async function closeTemporary(token){try{await auth('logout?scope=local',undefined,{token});}catch{}}
 return {
  async challenge(req,body){const purpose=body.purpose;if(!['register','login','password'].includes(purpose))throw error('CAPTCHA_INVALID');await limit(req,'challenge');const c=await captchaFactory();await rpc('zb_auth_challenge',{p_action:'issue',p_id:c.id,p_purpose:purpose,p_hash:c.hash});return {challenge_id:c.id,image:c.image,expires_in:180};},
  async register(req,body){
   const email=normalizeEmail(body.email);await limit(req,'register',email);
   if(!validEmail(email)||!validPassword(body.password)||body.password!==body.confirm_password||typeof body.display_name!=='string'||!body.display_name.trim()||body.display_name.length>80||/[<>]/.test(body.display_name))throw error('INVALID_REGISTRATION');
   if(body.agreement!==true||body.terms_version!==POLICY_VERSION||body.privacy_version!==POLICY_VERSION)throw error('AGREEMENT_REQUIRED');
   if(body.website)throw error('INVALID_REGISTRATION');await checkCaptcha(body,'register');
   let created;
   try{created=await auth('admin/users',{email,password:body.password,email_confirm:true,user_metadata:{display_name:body.display_name.trim()},app_metadata:{registration_flow:'password_without_email_v2',email_ownership_verified:false,terms_version:POLICY_VERSION,privacy_version:POLICY_VERSION}});}
   catch(e){await log(req,'register',false,{reason:'registration_rejected'});if(e.status>=500)throw error('AUTH_UNAVAILABLE',503);throw error('EMAIL_UNAVAILABLE',409);}
   const id=created.id||created.user?.id;if(!id)throw error('AUTH_UNAVAILABLE',503);
   const profile=await rpc('zb_auth_profile',{p_user:id,p_name:body.display_name.trim(),p_terms:POLICY_VERSION,p_privacy:POLICY_VERSION});
   await log(req,'register',true,{user:id});return {ok:true,user_id:id,email_state:profile.email_state,message:'注册成功，请使用邮箱和密码登录。邮箱尚未验证，不作为特殊授权依据。'};
  },
  async login(req,body){
   const email=normalizeEmail(body.email);await limit(req,'login',email);
   if(!validEmail(email)||typeof body.password!=='string'||!body.password||body.password.length>128)throw error('INVALID_CREDENTIALS',401);
   try{await checkCaptcha(body,'login');}catch(e){await log(req,'login',false,{reason:'captcha_failed'});throw e;}
   let session;try{session=await auth('token?grant_type=password',{email,password:body.password});}catch{await log(req,'login',false,{reason:'invalid_credentials'});throw error('INVALID_CREDENTIALS',401);}
   const user=session.user,id=user?.id,sessionId=sid(session.access_token);if(!id||!sessionId)throw error('AUTH_UNAVAILABLE',503);
   try{
    await rpc('zb_auth_profile',{p_user:id,p_name:user.user_metadata?.display_name||'学习者',p_terms:user.app_metadata?.terms_version||null,p_privacy:user.app_metadata?.privacy_version||null});
    const record=await rpc('zb_auth_session',{p_user:id,p_session:sessionId,p_action:'login',p_remember:body.remember===true});
    await log(req,'login',true,{user:id,session:sessionId});return {...session,session_expires_at:record.expires_at,remember:body.remember===true};
   }catch(e){await closeTemporary(session.access_token);await log(req,'login',false,{user:id,session:sessionId,reason:'account_restricted'});throw e;}
  },
  async logout(req,user,token,sessionId){await rpc('zb_auth_session',{p_user:user.id,p_session:sessionId,p_action:'logout',p_remember:false});await closeTemporary(token);await log(req,'logout',true,{user:user.id,session:sessionId});return {ok:true};},
  async changePassword(req,user,body){
   if(!validPassword(body.password)||body.password!==body.confirm_password||body.password===body.current_password)throw error('INVALID_NEW_PASSWORD');
   await checkCaptcha(body,'password');const fresh=await reauthenticate(req,user,body.current_password);
   try{
    await auth('user',{password:body.password,current_password:body.current_password},{token:fresh.access_token,method:'PUT'});
    await rpc('zb_account_command',{p_actor:user.id,p_session:sid(fresh.access_token),p_action:'password_changed',p_data:{}});
    try{await auth('logout?scope=global',undefined,{token:fresh.access_token});}catch{}
    await log(req,'password_changed',true,{user:user.id});return {ok:true,login_required:true};
   }finally{await closeTemporary(fresh.access_token);}
  },
  async reauthAdmin(req,user,password,work){const fresh=await reauthenticate(req,user,password);try{return await work();}finally{await closeTemporary(fresh.access_token);}}
 };
}
