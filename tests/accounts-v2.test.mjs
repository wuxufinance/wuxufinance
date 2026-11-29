// All identities, passwords, receipts and course data below exist only in this isolated test.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createHandler} from '../server/api.mjs';
import {createCaptcha} from '../server/captcha.mjs';
import {POLICY_VERSION} from '../server/account-auth.mjs';
const db=new PGlite(),people=new Map(),answers=new Map();let checks=0,mailCalls=0;
const check=(v,msg)=>{assert(v,msg);checks++;};
const scalar=async(q,p=[])=>Object.values((await db.query(q,p)).rows[0])[0];
const decode=t=>{try{return JSON.parse(Buffer.from(t.split('.')[1],'base64url'));}catch{return {};}};
const jwt=(id,sid)=>'isolated.'+Buffer.from(JSON.stringify({sub:id,session_id:sid})).toString('base64url')+'.no-real-signature';
async function main(){
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,deleted_at timestamptz,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),raw_app_meta_data jsonb default '{}',last_sign_in_at timestamptz);create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz default now());");
 for(const f of ['schema.sql','access-schema.sql','access-command.sql','accounts-v2.sql','commerce-v2.sql','accounts-command-v2.sql'])await db.exec(await readFile(new URL('../server/'+f,import.meta.url),'utf8'));
 const fetcher=async(address,opts={})=>{
  const u=new URL(address),body=opts.body?JSON.parse(opts.body):{},token=opts.headers?.Authorization?.replace('Bearer ',''),claims=decode(token||''),person=people.get(claims.sub);
  if(u.pathname.includes('/rpc/')){
   const name=u.pathname.split('/').at(-1),keys={zb_auth_rate:['p_buckets','p_limits','p_seconds'],zb_auth_challenge:['p_action','p_id','p_purpose','p_hash'],zb_auth_profile:['p_user','p_name','p_terms','p_privacy'],zb_auth_session:['p_user','p_session','p_action','p_remember'],zb_auth_log:['p_user','p_session','p_event','p_success','p_browser','p_device','p_network','p_reason'],zb_account_command:['p_actor','p_session','p_action','p_data'],zb_command:['p_actor','p_session','p_device','p_action','p_data'],zb_public_catalog:[],zb_course_view:['p_course','p_user']}[name];
   if(!keys)throw Error('Unexpected RPC '+name);
   try{const params=keys.map(k=>{const v=body[k];return v&&typeof v==='object'&&!Array.isArray(v)?JSON.stringify(v):v;});const r=(await db.query('select public.'+name+'('+keys.map((_,i)=>'$'+(i+1)).join(',')+') as r',params)).rows[0].r;return Response.json(r);}catch(e){if(!/^[A-Z_]+$/.test(e.message))console.error('Isolated SQL: '+e.message);return Response.json({message:e.message},{status:400});}
  }
  if(u.pathname==='/auth/v1/admin/users'){
   if([...people.values()].some(p=>p.email===body.email))return Response.json({message:'already registered'},{status:422});
   const id=crypto.randomUUID(),p={id,email:body.email,password:body.password,email_confirmed_at:body.email_confirm?new Date().toISOString():null,user_metadata:body.user_metadata,app_metadata:body.app_metadata};people.set(id,p);
   await db.query('insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data,raw_app_meta_data) values($1,$2,$3,$4,$5)',[id,p.email,p.email_confirmed_at,JSON.stringify(p.user_metadata),JSON.stringify(p.app_metadata)]);return Response.json({...p,password:undefined});
  }
  if(u.pathname==='/auth/v1/token'){
   const p=[...people.values()].find(p=>p.email===body.email&&p.password===body.password);if(!p)return Response.json({msg:'Invalid login credentials'},{status:400});
   const s=crypto.randomUUID();await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[s,p.id]);return Response.json({access_token:jwt(p.id,s),refresh_token:crypto.randomUUID(),expires_in:3600,user:{...p,password:undefined}});
  }
  if(u.pathname==='/auth/v1/user'&&opts.method==='PUT'){
   if(!person||body.current_password!==person.password)return Response.json({message:'invalid credentials'},{status:400});person.password=body.password;return Response.json({id:person.id});
  }
  if(u.pathname==='/auth/v1/user')return person?Response.json({...person,password:undefined,is_anonymous:false}):Response.json({message:'invalid token'},{status:401});
  if(u.pathname==='/auth/v1/logout'){
   if(u.searchParams.get('scope')==='global')await db.query('delete from auth.sessions where user_id=$1',[person?.id]);else await db.query('delete from auth.sessions where id=$1',[claims.session_id]);return new Response(null,{status:204});
  }
  mailCalls++;throw Error('Unexpected mail/other provider request');
 };
 const handler=createHandler({url:'https://isolated.invalid',key:'test-service-placeholder',allowedOrigins:['https://wuxufinance.github.io'],fetcher,captchaFactory:async()=>{const c=await createCaptcha();answers.set(c.id,c.answer);return c;}});
 const api=async(body,session)=>{const r=await handler(new Request('https://isolated.invalid/api',{method:'POST',headers:{Origin:'https://wuxufinance.github.io','Content-Type':'application/json',...(session?{Authorization:'Bearer '+session.access_token}:{})},body:JSON.stringify(body)}));return {status:r.status,data:await r.json()};};
 const challenge=async purpose=>{const r=await api({action:'auth_challenge',purpose});assert.equal(r.status,200);check(r.data.image.startsWith('data:image/png;base64,'),'real PNG challenge');check(!('answer'in r.data),'challenge response never exposes answer');return {challenge_id:r.data.challenge_id,challenge_answer:answers.get(r.data.challenge_id)};};
 const register=async name=>{const password=crypto.randomUUID()+'!aA9',email=name+'@example.invalid',r=await api({action:'auth_register',display_name:'隔离账户',email:'  '+email.toUpperCase()+'  ',password,confirm_password:password,agreement:true,terms_version:POLICY_VERSION,privacy_version:POLICY_VERSION,role:'admin',internal:true,...await challenge('register')});assert.equal(r.status,200,JSON.stringify(r.data));return {id:r.data.user_id,email,password};};
 const login=async(p,remember=false)=>{const r=await api({action:'auth_login',email:p.email,password:p.password,remember,...await challenge('login')});assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
 const admin=await register('admin'),ordinary=await register('ordinary'),peer=await register('peer'),internal=await register('internal'),buyer=await register('buyer');
 await db.exec('delete from public.zb_auth_limits');
 const ordinaryRow=(await db.query('select * from public.zb_profiles where id=$1',[ordinary.id])).rows[0];
 check(ordinaryRow.role==='student'&&ordinaryRow.email_state==='unverified'&&ordinaryRow.email_verified_at===null,'unverified email and ordinary role are server-owned');
 check(ordinaryRow.email===ordinary.email&&ordinaryRow.terms_version===POLICY_VERSION&&ordinaryRow.consented_at,'normalized email and real policy consent');
 const duplicate=await api({action:'auth_register',display_name:'重复',email:ordinary.email,password:ordinary.password,confirm_password:ordinary.password,agreement:true,terms_version:POLICY_VERSION,privacy_version:POLICY_VERSION,...await challenge('register')});check(duplicate.status===409,'duplicate email rejected by real Auth semantics');
 const noAgreement=await api({action:'auth_register',display_name:'无确认',email:'noconsent@example.invalid',password:ordinary.password,confirm_password:ordinary.password,agreement:false,...await challenge('register')});check(noAgreement.status===400&&![...people.values()].some(p=>p.email==='noconsent@example.invalid'),'policy consent required before provider creation');
 const invalidCaptcha=await api({action:'auth_login',email:ordinary.email,password:ordinary.password,...await challenge('login'),challenge_answer:'AAAAAA'});check(invalidCaptcha.status===400,'server rejects wrong captcha');
 const badPassword=await api({action:'auth_login',email:ordinary.email,password:'incorrect-password',...await challenge('login')});check(badPassword.status===401&&badPassword.data.code==='INVALID_CREDENTIALS','wrong password rejected generically');
 const one=await login(ordinary),two=await login(ordinary,true),peerSession=await login(peer),internalSession=await login(internal),buyerSession=await login(buyer);
 const status=await api({action:'status',role:'admin',user_id:admin.id},one);check(status.status===200&&status.data.profile.id===ordinary.id&&status.data.profile.role==='student','caller cannot inject identity or role; no device key needed');
 check(await scalar('select remember from public.zb_account_sessions where session_id=$1',[decode(two.access_token).session_id])===true,'remember flag is recorded server-side');
 check(Date.parse(two.session_expires_at)-Date.now()>6*86400000,'remembered session lasts seven days');
 for(let i=0;i<3;i++){const s=await login(ordinary);check((await api({action:'status'},s)).status===200,'multiple concurrent browsers are allowed');}
 check((await api({action:'account_overview'},one)).status===403,'ordinary user cannot access admin API');
 check((await api({action:'user_role_set',user_id:ordinary.id,role:'admin',current_password:ordinary.password,reauthenticated:true},one)).status===403,'forged reauthentication cannot create admin');
 const own=await api({action:'account_details',user_id:peer.id},one);check(own.data.profile.id===ordinary.id,'personal data is bound to authenticated ID');check(own.data.learning_revision===0,'new account has no invented learning history');
 await db.query("update public.zb_profiles set role='admin' where id=$1",[admin.id]);const adminSession=await login(admin);
 const payload=id=>({id,series:'future-series',series_title:'隔离新增系列',lesson:id-90000,title:'隔离课程',description:'仅供隔离SQL测试',sections:[{id:'unit-a',title:'试听标题',body:'<p>公开的合成说明</p>'},{id:'unit-b',title:'受限标题',body:'<p>仅授权后出现的合成说明</p>'}],cases:[],quiz:[{id:'q-a',q:'合成问题',options:['甲','乙'],correct:1,explain:'合成解析',section:'unit-a'}],downloads:[{id:'workbook',label:'合成资料'}]});
 for(const id of [90001,90002]){const c=payload(id);await db.query('insert into public.zb_courses(id,title,payload,published) values($1,$2,$3,true)',[id,c.title,JSON.stringify(c)]);await db.query("insert into public.zb_settings(key,value) values($1,$2)",['course_workbook_'+id,JSON.stringify({filename:'wealth_lesson01.xlsx',base64:'isolated-workbook'})]);}
 check((await api({action:'public_course',course_id:90001})).data.sections.every(s=>s.body===''),'guest never receives login-free body');
 check((await api({action:'courses'},one)).data.courses.every(c=>!c.locked),'ordinary user can learn login-free courses');
 assert.equal((await api({action:'course_access_save',course_id:90001,mode:'paid',preview_sections:['unit-a']},adminSession)).status,200);
 const locked=(await api({action:'courses'},one)).data.courses.find(c=>c.id===90001);check(locked.locked&&locked.quiz.length===0&&!JSON.stringify(locked).includes('仅授权后出现的合成说明'),'paid body, quiz and files stripped in SQL');
 check((await api({action:'course_download',course_id:90001,file_id:'workbook'},one)).status===403,'download shares course authorization');
 const scope={type:'course',course_ids:[90001],series_ids:[],include_future:false};
 const grant=async(ids,source='manual',sc=scope)=>api({action:'entitlement_batch',user_ids:ids,source,scope:sc,expires_at:null,note:'仅管理员可见的隔离备注',request_key:crypto.randomUUID()},adminSession);
 check((await api({action:'entitlement_batch',user_ids:[ordinary.id],source:'internal',scope,expires_at:null,request_key:crypto.randomUUID()},one)).status===403,'ordinary cannot self-grant');
 const k=crypto.randomUUID(),request={action:'entitlement_batch',user_ids:[ordinary.id],source:'manual',scope,expires_at:null,note:'仅管理员可见的隔离备注',request_key:k};
 await api(request,adminSession);await api(request,adminSession);check(await scalar('select count(*)::int from public.zb_entitlements where user_id=$1',[ordinary.id])===1,'batch grant retries do not duplicate grants');
 check(await scalar('select count(*)::int from public.zb_orders')===0,'manual grant creates no paid orders');
 const account=(await api({action:'my_account'},one)).data;check(account.entitlements[0].source==='manual'&&account.entitlements[0].currently_valid,'manual authorization is not paid state');check(!JSON.stringify(account).includes('隔离备注'),'private grant notes are never returned to learners');
 check((await api({action:'course_download',course_id:90001,file_id:'workbook'},one)).status===200,'authorized workbook can be retrieved');
 const internalGrant=await grant([ordinary.id,internal.id],'internal');check(internalGrant.status===200,'internal grants can be issued in a batch');
 const permissionsResult=await api({action:'user_permissions',user_id:ordinary.id},adminSession);assert.equal(permissionsResult.status,200,JSON.stringify(permissionsResult.data));const ownPermissions=permissionsResult.data;const manual=ownPermissions.entitlements.find(e=>e.source==='manual');
 await api({action:'entitlement_revoke',entitlement_id:manual.id,note:'隔离撤销'},adminSession);check((await api({action:'courses'},one)).data.courses.find(c=>c.id===90001).locked===false,'revoking manual grant preserves independent internal grant');
 await db.query("update public.zb_entitlements set expires_at=now()-interval '1 second',starts_at=now()-interval '1 day' where user_id=$1 and source='internal'",[ordinary.id]);check((await api({action:'courses'},one)).data.courses.find(c=>c.id===90001).locked,'expired grant cannot fetch protected content');
 const before=await scalar('select count(*)::int from public.zb_entitlements');const invalidBatch=await grant([peer.id,crypto.randomUUID()]);check(invalidBatch.status===404&&await scalar('select count(*)::int from public.zb_entitlements')===before,'invalid batch is atomic');
 await grant([peer.id],'manual',{type:'series',course_ids:[],series_ids:['future-series'],include_future:true});const c3=payload(90003);await db.query('insert into public.zb_courses(id,title,payload,published) values($1,$2,$3,true)',[90003,c3.title,JSON.stringify(c3)]);check(await scalar('select public.zb_has_entitlement($1,90003)',[peer.id]),'new series and future courses work without an account-module change');
 const existingPeer=(await api({action:'user_permissions',user_id:peer.id},adminSession)).data.entitlements.map(e=>e.id);
 await grant([peer.id],'manual');await grant([peer.id],'internal');
 const newlyAdded=(await api({action:'user_permissions',user_id:peer.id},adminSession)).data.entitlements.filter(e=>!existingPeer.includes(e.id)).map(e=>e.id);
 const badRevoke=await api({action:'entitlement_revoke_batch',entitlement_ids:[...newlyAdded,crypto.randomUUID()],note:'隔离批量校验'},adminSession);check(badRevoke.status===400,'batch revoke rejects invalid members atomically');
 check(await scalar('select count(*)::int from public.zb_entitlements where id=any($1) and revoked_at is null',[newlyAdded])===2,'invalid batch preserves both valid grants');
 const revoked=await api({action:'entitlement_revoke_batch',entitlement_ids:newlyAdded,note:'隔离批量撤销'},adminSession);check(revoked.status===200,'selected manual and internal grants revoke as a batch');check(await scalar('select public.zb_has_entitlement($1,90003)',[peer.id]),'batch revocation preserves independent grants');
 const fakeProduct=crypto.randomUUID(),fakeOrder=crypto.randomUUID();await db.query("insert into public.zb_products(id,name,scope,price_minor,currency,active) values($1,'隔离历史商品',$2,1234,'CNY',false)",[fakeProduct,JSON.stringify({...scope,snapshot_ids:[90001]})]);await db.query("insert into public.zb_orders(id,user_id,product_id,request_key,product_name,scope,price_minor,currency,status,confirmed_by,confirmed_at) values($1,$2,$3,$4,'隔离历史订单',$5,1234,'CNY','paid',$6,now())",[fakeOrder,buyer.id,fakeProduct,crypto.randomUUID(),JSON.stringify({...scope,snapshot_ids:[90001]}),admin.id]);await db.query("insert into public.zb_entitlements(user_id,source,order_id,scope) values($1,'purchase',$2,$3)",[buyer.id,fakeOrder,JSON.stringify({...scope,snapshot_ids:[90001]})]);check((await api({action:'courses'},buyerSession)).data.courses.find(c=>c.id===90001).locked===false,'previously verified purchase grant remains compatible');
 for(const action of ['order_create','order_confirm','order_refund','change_password'])check((await api({action},adminSession)).status===403,'excluded flow is disabled: '+action);
 check((await api({action:'payment_notify',status:'paid'},one)).status===503,'no payment-success parameter can create access');
 // Own progress and server grading persist across two real database sessions.
 await api({action:'course_access_save',course_id:90002,mode:'login_free',preview_sections:[]},adminSession);
 let state=(await api({action:'state_get'},one)).data;const next={...state.state,courses:{...state.state.courses,'90002':{read:['unit-a'],answers:{'q-a':1},courseRevision:1}},notes:{'90002':'仅自己的合成笔记'},bookmarks:['90002:all'],last:90002};
 const save=await api({action:'state_save',state:next,revision:state.revision},one);check(save.status===200,'progress persists to backend');check((await api({action:'state_get'},two)).data.state.notes['90002']==='仅自己的合成笔记','second browser synchronizes saved records');check(!(await api({action:'state_get'},peerSession)).data.state.notes['90002'],'another user cannot read private notes');
 const quiz=await api({action:'quiz_submit',course_id:90002,course_revision:1,attempt_id:crypto.randomUUID(),answers:{'q-a':1}},one);check(quiz.status===200&&quiz.data.state.courses['90002'].score===1,'server scores quiz');check((await api({action:'account_details'},one)).data.attempts.length===1,'historical test results remain private and available');
 await api({action:'user_status_set',user_id:ordinary.id,status:'blocked',note:'隔离禁用'},adminSession);check((await api({action:'courses'},one)).status===403,'disabled account cannot reuse valid JWT');await api({action:'user_status_set',user_id:ordinary.id,status:'active',note:'隔离恢复'},adminSession);check((await api({action:'courses'},one)).status===401,'restoring account does not restore old sessions');
 await db.exec('delete from public.zb_auth_limits');const fresh=await login(ordinary);check((await api({action:'courses'},fresh)).status===200,'fresh login works after restore');
 await api({action:'auth_logout'},fresh);check((await api({action:'courses'},fresh)).status===401,'logout blocks reused token at backend');
 const expires=await login(peer);await db.query("update public.zb_account_sessions set expires_at=now()-interval '1 second' where session_id=$1",[decode(expires.access_token).session_id]);check((await api({action:'courses'},expires)).status===401,'editing browser storage cannot extend server session expiry');
 const pwdSession=await login(peer);const wrongChange=await api({action:'auth_change_password',current_password:'wrong-old-password',password:crypto.randomUUID()+'9!',confirm_password:'different',...await challenge('password')},pwdSession);check(wrongChange.status===400,'password confirmation enforced');
 const newPassword=crypto.randomUUID()+'New9!';const changed=await api({action:'auth_change_password',current_password:peer.password,password:newPassword,confirm_password:newPassword,...await challenge('password')},pwdSession);check(changed.status===200,'current password can be verified without mail');check((await api({action:'courses'},peerSession)).status===401,'password change revokes all old sessions');peer.password=newPassword;check((await api({action:'status'},await login(peer))).status===200,'new password signs in');
 const roleDenied=await api({action:'user_role_set',user_id:ordinary.id,role:'admin',current_password:'wrong-current'},adminSession);check(roleDenied.status===401,'admin role changes require current password');
 check((await api({action:'user_role_set',user_id:ordinary.id,role:'admin',current_password:admin.password,note:'隔离角色测试'},adminSession)).status===200,'verified admin can promote explicit user ID');
 check((await api({action:'user_role_set',user_id:admin.id,role:'student',current_password:admin.password},adminSession)).status===400,'current admin cannot remove own access');
 const overview=(await api({action:'account_overview'},adminSession)).data;check(overview.users===5&&overview.internal_users>=1,'overview is computed from backend records');
 check((await api({action:'security_logs'},adminSession)).data.logs.some(l=>!l.success&&l.reason==='invalid_credentials'),'login failures are recorded without plaintext passwords');
 check(await scalar("select count(*)::int from public.zb_audit where action in ('user_role_set','entitlement_batch','user_status_set')")>=5,'important management mutations are audited');
 await db.exec('set role authenticated');for(const table of ['zb_profiles','zb_learning','zb_entitlements','zb_auth_challenges','zb_login_logs','zb_account_sessions']){await assert.rejects(()=>db.query('select * from public.'+table),/permission denied/);checks++;}await assert.rejects(()=>db.query("select public.zb_account_command($1,$2,'account_overview')",[admin.id,decode(adminSession.access_token).session_id]),/permission denied/);checks++;await db.exec('reset role');
 const challengeUsed=await challenge('login');await api({action:'auth_login',email:buyer.email,password:buyer.password,...challengeUsed});check((await api({action:'auth_login',email:buyer.email,password:buyer.password,...challengeUsed})).status===400,'captcha is single use');
 await db.exec('delete from public.zb_auth_limits');let blocked=false;for(let i=0;i<12;i++){const r=await api({action:'auth_login',email:'ratelimit@example.invalid',password:'not-a-real-password',challenge_id:crypto.randomUUID(),challenge_answer:'AAAAAA'});if(r.status===429)blocked=true;}check(blocked,'request frequency limit is enforced in PostgreSQL');check((await api({action:'security_logs'},adminSession)).data.logs.some(l=>l.reason==='rate_limited'),'first rate-limit trigger is audited');
 check(mailCalls===0,'no registration, recovery or password change sends email');
 console.log(JSON.stringify({isolatedAccountChecks:checks,roles:['guest','ordinary','manual','internal','purchase','admin'],mailRequests:mailCalls,productionWrites:false}));
}
main().catch(e=>{console.error(e.stack?.split('\n').slice(0,5).join('\n')||e.message);process.exitCode=1;}).finally(()=>db.close());
