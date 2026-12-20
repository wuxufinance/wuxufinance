import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createAccessHandler} from '../server/access-api.mjs';
// All identities, lessons and grants below exist only in this in-memory database.
const db=new PGlite();let checks=0;
const ok=(v,m)=>{assert.ok(v,m);checks++;};
const scalar=async(q,p=[])=>Object.values((await db.query(q,p)).rows[0])[0];
const fails=async(fn,re)=>{await assert.rejects(fn,re);checks++;};
const scope=(type,ids=[],series=[],future=false)=>({type,course_ids:ids,series_ids:series,include_future:future});
const actors={};
try{
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,deleted_at timestamptz,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),raw_app_meta_data jsonb default '{}',last_sign_in_at timestamptz);create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz default now());");
 for(const file of ['schema.sql','access-schema.sql','access-command.sql','accounts-v2.sql','commerce-v2.sql','accounts-command-v2.sql','usdt-schema.sql','usdt-accounting.sql','usdt-command.sql','usdt-nowpayments.sql','pricing-stage1.sql','stage2-20261130064351.sql','stage2-20261130065619.sql','stage2-20261130071304.sql'])await db.exec(await readFile(new URL('../server/'+file,import.meta.url),'utf8'));
 for(const name of ['admin','ordinary','other']){
  const id=crypto.randomUUID(),sid=crypto.randomUUID();actors[name]={id,sid};
  await db.query("insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values($1,$2,now(),'{\"role\":\"admin\",\"internal_account\":true}')",[id,name+'@example.invalid']);
  await db.query("insert into auth.sessions(id,user_id,not_after) values($1,$2,now()+interval '1 day')",[sid,id]);
  await db.query("insert into public.zb_profiles(id,email,role,status) values($1,$2,$3,'active')",[id,name+'@example.invalid',name==='admin'?'admin':'student']);
 }
 const call=async(name,action,data={})=>scalar('select public.zb_access_command($1,$2,$3,$4)',[actors[name]?.id||null,actors[name]?.sid||null,action,JSON.stringify(data)]);
 const can=(name,id)=>scalar('select public.zb_can_learn($1,$2)',[actors[name]?.id||null,id]);
 const lesson=async(id,series,n,published=true)=>db.query('insert into public.zb_courses(id,title,payload,published) values($1,$2,$3,$4)',[id,'Synthetic access case',JSON.stringify({id,series,lesson:n,title:'Synthetic access case',sections:[{id:'s',title:'Unit',body:'PRIVATE_SENTINEL'}],cases:[],quiz:[{id:'q',q:'Synthetic?',options:['a','b'],correct:0,explain:'SYNTHETIC_ANSWER'}],downloads:[{id:'workbook'}]}),published]);
 for(let i=1;i<=40;i++)await lesson(i,'foundations',i);
 for(const [id,s]of [[1001,'personal-wealth'],[2001,'global-macro'],[3001,'fund-management'],[4001,'valuation-modeling']])await lesson(id,s,1);
 await lesson(1002,'personal-wealth',2);await lesson(1003,'personal-wealth',3);await lesson(2002,'global-macro',2);await lesson(1004,'personal-wealth',4,false);
 ok(!await scalar('select public.zb_access_enforced()'),'production-style default is inactive');
 await db.exec("update public.zb_settings set value=jsonb_set(value,'{enforced}','true') where key='access_stage2'");
 for(let i=1;i<=40;i++){ok(await can(null,i),'guest free '+i);ok(await can('ordinary',i),'ordinary free '+i);}
 for(const id of [1001,2001,3001,4001])ok(await can(null,id),'four first lessons free');
 ok(!await can(null,1002)&&!await can('ordinary',1002),'guest and unentitled denied');
 const hidden=await call(null,'course',{course_id:1002});ok(hidden.locked&&!JSON.stringify(hidden).includes('PRIVATE_SENTINEL')&&hidden.quiz.length===0,'paid response redacted before delivery');
 const free=await call(null,'course',{course_id:1});ok(!free.locked&&!JSON.stringify(free).includes('SYNTHETIC_ANSWER'),'free guest full text without answer key');
 ok((await call(null,'grade',{course_id:1,course_revision:1,answers:{q:0}})).score===1,'guest free grading');
 await fails(()=>call(null,'download',{course_id:1002,file_id:'workbook'}),/COURSE_ACCESS_REQUIRED/);
 await fails(()=>call('ordinary','grant',{user_id:actors.other.id}),/ADMIN_REQUIRED/);
 await fails(()=>call('ordinary','user',{user_id:actors.other.id}),/ADMIN_REQUIRED/);
 await fails(()=>call('ordinary','internal_set',{user_id:actors.ordinary.id,enabled:true,reason:'forged'}),/ADMIN_REQUIRED/);
 const grant=async(s,extra={})=>call('admin','grant',{user_id:actors.ordinary.id,scope:s,reason:'isolated internal grant',request_key:crypto.randomUUID(),...extra});
 const single=await grant(scope('course',[1002]));
 ok(await can('ordinary',1002)&&!await can('ordinary',1003),'single grant isolated');
 await db.query("insert into public.zb_settings(key,value) values('course_workbook_1002',$1)",[JSON.stringify({filename:'synthetic.xlsx',base64:'c3ludGhldGlj'})]);
 ok((await call('ordinary','download',{course_id:1002,file_id:'workbook'})).filename==='synthetic.xlsx','authorized private download');
 await call('admin','revoke',{entitlement_id:single.entitlement_id,reason:'isolated revoke'});
 ok(!await can('ordinary',1002),'revoke denies');
 const series=await grant(scope('series',[],['personal-wealth'],true));
 ok(await can('ordinary',1002)&&await can('ordinary',1003)&&!await can('ordinary',2002),'series isolation');
 ok(!await can('ordinary',1004),'unpublished denied despite series');
 await db.exec('update public.zb_courses set published=true where id=1004');ok(await can('ordinary',1004),'future formal publication inherited');
 await lesson(1031,'personal-wealth',31);ok(!await can('ordinary',1031),'series limited to planned thirty');
 await call('admin','internal_set',{user_id:actors.other.id,enabled:true,reason:'isolated role'});
 ok(!await can('other',1002),'internal identity alone grants no access');
 await fails(()=>call('other','users'),/ADMIN_REQUIRED/);
 // Simulate access records only; no fake order or payment is created.
 const membership=await scalar("insert into public.zb_entitlements(user_id,source,scope,access_kind,starts_at,expires_at,note) values($1,'manual',$2,'membership',now()-interval '1 day',now()+interval '29 days','isolated access only') returning id",[actors.other.id,JSON.stringify(scope('all',[],[],true))]);
 ok(await can('other',1002)&&await can('other',2002),'valid membership global');
 await fails(()=>db.query("update public.zb_entitlements set expires_at=starts_at+interval '31 days' where id=$1",[membership]),/zb_membership_access_30_days/);
 await db.query("update public.zb_entitlements set starts_at=now()-interval '31 days',expires_at=now()-interval '1 day' where id=$1",[membership]);
 ok(!await can('other',1002),'expired membership denied by server clock');
 const own=await call('other','summary',{user_id:actors.ordinary.id,now:'1900-01-01'});ok(own.entitlements.length===1&&!own.entitlements[0].active&&own.entitlements[0].remaining_seconds===0,'summary ignores forged owner and time');
 await db.query("insert into public.zb_entitlements(user_id,source,scope,access_kind) values($1,'manual',$2,'lesson')",[actors.other.id,JSON.stringify(scope('course',[1002]))]);
 // normalized snapshots are normally produced by the trusted authorizer.
 await db.query("update public.zb_entitlements set scope=public.zb_scope_normalize(scope) where user_id=$1 and access_kind='lesson'",[actors.other.id]);
 ok(await can('other',1002)&&!await can('other',2002),'membership expiry preserves independent lesson');
 await call('admin','revoke',{entitlement_id:series.entitlement_id,reason:'isolated revoke'});ok(!await can('ordinary',1002),'series revoke');
 const future=await grant(scope('course',[1002]),{starts_at:'2099-01-01T00:00:00Z'});ok(!await can('ordinary',1002),'future grant inactive');
 await db.query("update public.zb_entitlements set starts_at=now()-interval '2 days',expires_at=now()-interval '1 day' where id=$1",[future.entitlement_id]);ok(!await can('ordinary',1002),'internal expiry');
 await db.query("update public.zb_profiles set status='blocked' where id=$1",[actors.other.id]);await fails(()=>call('other','course',{course_id:1002}),/ACCOUNT_RESTRICTED/);
 await db.query("update public.zb_profiles set status='active' where id=$1",[actors.other.id]);
 await db.query("update auth.sessions set not_after=now()-interval '1 second' where id=$1",[actors.other.sid]);await fails(()=>call('other','summary'),/SESSION_EXPIRED/);
 // The production fulfillment validator is tested separately in stage 6. This isolated
 // stage-2 fixture has no payment records; represent that invariant for the live dispatcher.
 await db.exec("create function public.zb_fulfill6_purchase_valid(uuid,uuid) returns boolean language sql stable as 'select false'");
 const stripTime=x=>JSON.parse(JSON.stringify(x),(k,v)=>k==='server_time'?undefined:v);
 const legacy=stripTime(await call('ordinary','catalog'));
 const migration=await readFile(new URL('../server/catalog-performance-20261220.sql',import.meta.url),'utf8');
 const rollback=await readFile(new URL('../server/catalog-performance-20261220-rollback.sql',import.meta.url),'utf8');
 await db.exec(migration);
 ok(JSON.stringify(stripTime(await call('ordinary','catalog')))===JSON.stringify(legacy),'legacy catalog unchanged');
 const compact=await call('ordinary','catalog',{format:'metadata-v1'});
 ok(compact.courses.length===legacy.courses.length,'same published course set');
 for(const row of compact.courses){
  const original=legacy.courses.find(c=>c.id===row.id);
  ok(row.catalog_only&&row.locked===original.locked&&row.revision===original.revision&&row.question_count===original.question_count,'same rights, revisions and counts');
  ok(JSON.stringify(row.sections.map(s=>s.id))===JSON.stringify(original.sections.map(s=>s.id)),'stable section identifiers');
  ok(JSON.stringify(stripTime(row.access))===JSON.stringify(stripTime(original.access)),'same course permission status');
 }
 ok(!JSON.stringify(compact).includes('PRIVATE_SENTINEL')&&!JSON.stringify(compact).includes('SYNTHETIC_ANSWER')&&compact.courses.every(c=>!c.quiz.length&&!c.cases.length&&!c.downloads.length),'metadata strips all complete bodies and answers');
 const adminCompact=await call('admin','catalog',{format:'metadata-v1'});
 ok(adminCompact.courses.every(c=>!c.locked)&&!JSON.stringify(adminCompact).includes('PRIVATE_SENTINEL'),'admin metadata contains no lesson body');
 const guestCompact=await call(null,'catalog',{format:'metadata-v1'});
 ok(guestCompact.courses.find(c=>c.id===1002).locked&&!guestCompact.courses.find(c=>c.id===1).locked,'guest catalog retains correct restrictions');
 await fails(()=>call('other','catalog',{format:'metadata-v1'}),/SESSION_EXPIRED/);
 ok((await call('ordinary','course',{course_id:1002})).locked,'full lesson still checks permissions');
 ok((await call('admin','course',{course_id:1002})).sections[0].body==='PRIVATE_SENTINEL','full authorized lesson preserved');
 for(const role of ['anon','authenticated']){
  await db.exec('set role '+role);
  await fails(()=>db.exec('select public.zb_course_catalog_item(1,null)'),/permission denied/);
  await db.exec('reset role');
 }
 await db.exec(rollback);
 ok(JSON.stringify(stripTime(await call('ordinary','catalog')))===JSON.stringify(legacy),'rollback restores legacy catalog');
 for(const role of ['anon','authenticated']){
  await db.exec('set role '+role);
  for(const table of ['zb_profiles','zb_entitlements','zb_courses','zb_settings'])await fails(()=>db.query('select * from public.'+table),/permission denied/);
  await fails(()=>db.exec("update public.zb_profiles set role='admin'"),/permission denied/);
  await fails(()=>db.exec("insert into public.zb_entitlements(user_id,source,scope) values(gen_random_uuid(),'internal','{}')"),/permission denied/);
  await fails(()=>db.exec("select public.zb_access_command(null,null,'users','{}')"),/permission denied/);
  await fails(()=>db.exec('select * from wuxu_private.course_assets'),/permission denied/);
  await db.exec('reset role');
 }
 ok(await scalar('select count(*)::int from public.zb_orders')===0,'no fake purchase records');
 ok(await scalar("select count(*)::int from public.zb_audit where action like 'access2_%'")>=6,'grant, role and revoke audited');
 // Transport verifies Auth user, ignores caller-supplied actor/role, then database checks session.
 const token='e30.'+Buffer.from(JSON.stringify({sub:actors.admin.id,session_id:actors.admin.sid})).toString('base64url') +'.sig';let calls=0;
 const handler=createAccessHandler({url:'https://isolated.invalid',key:'not-a-real-key',fetcher:async(url,opts)=>{
  calls++;if(url.endsWith('/auth/v1/user'))return Response.json({id:actors.ordinary.id,is_anonymous:false});
  throw Error('privileged RPC must not run');
 }});
 const request=(body,headers={})=>new Request('https://isolated.invalid',{method:'POST',headers,body:JSON.stringify(body)});
 ok((await handler(request({action:'grant',user_id:actors.other.id}))).status===401,'anonymous admin action denied');
 ok((await handler(request({action:'users'},{Authorization:'Bearer '+token}))).status===401&&calls===1,'mismatched verified identity denied');
 ok((await handler(request({action:'order_create'}))).status===400,'orders outside access endpoint');
 ok((await handler(request({action:'catalog'},{Origin:'https://untrusted.invalid'}))).status===403,'origin restricted');
 console.log(JSON.stringify({stage2Checks:checks,isolatedDatabase:true,productionWrites:false,orders:0}));
}finally{await db.close();}
