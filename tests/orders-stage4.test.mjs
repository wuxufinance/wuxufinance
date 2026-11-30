import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createOrderHandler} from '../server/order-api.mjs';
let db,embedded,client;const connections=[];
if(process.env.ORDERS_REAL_POSTGRES==='1'){
 const {default:EmbeddedPostgres}=await import('embedded-postgres');
 const {mkdtemp}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{createServer}=await import('node:net');
 const probe=createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
 embedded=new EmbeddedPostgres({databaseDir:join(await mkdtemp(join(tmpdir(),'wuxu-orders-isolated-')),'data'),port,user:'postgres',password:crypto.randomUUID(),persistent:false,postgresFlags:['-c',"unix_socket_directories=",'-c','timezone=UTC'],autoRehydrateSymlinks:true,onLog:()=>{},onError:console.error});
 await embedded.initialise();await embedded.start();client=embedded.getPgClient();await client.connect();
 db={query:(...args)=>client.query(...args),exec:sql=>client.query(sql),close:async()=>{await Promise.all(connections.map(c=>c.end()));await client.end();await embedded.stop();}};
}else db=new PGlite();let checks=0;
const ok=(v,m)=>{assert.ok(v,m);checks++;};
const scalar=async(q,p=[])=>Object.values((await db.query(q,p)).rows[0])[0];
const fail=async(fn,re)=>{await assert.rejects(fn,re);checks++;};
const people={};
try{
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,deleted_at timestamptz,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),raw_app_meta_data jsonb default '{}',last_sign_in_at timestamptz);create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz default now());");
 for(const f of ['schema.sql','access-schema.sql','access-command.sql','accounts-v2.sql','commerce-v2.sql','accounts-command-v2.sql','usdt-schema.sql','usdt-accounting.sql','usdt-command.sql','usdt-nowpayments.sql','pricing-stage1.sql','stage2-20261130064351.sql','stage2-20261130065619.sql','stage2-20261130071304.sql','orders-stage4.sql','orders-stage4-history-guard.sql'])await db.exec(await readFile(new URL('../server/'+f,import.meta.url),'utf8'));
 for(const name of ['admin','ordinary','other','buyer']){
  const id=crypto.randomUUID(),sid=crypto.randomUUID();people[name]={id,sid};
  await db.query('insert into auth.users(id,email) values($1,$2)',[id,name+'@example.invalid']);
  await db.query("insert into public.zb_profiles(id,email,role,status) values($1,$2,$3,'active')",[id,name+'@example.invalid',name==='admin'?'admin':'student']);
  await db.query("insert into auth.sessions(id,user_id,not_after) values($1,$2,now()+interval '1 day')",[sid,id]);
 }
 for(const [id,s,n,pub]of [[1,'foundations',1,true],[1001,'personal-wealth',1,true],[1002,'personal-wealth',2,true],[1003,'personal-wealth',3,false]])await db.query('insert into public.zb_courses(id,title,payload,published) values($1,$2,$3,$4)',[id,'Synthetic title',JSON.stringify({id,series:s,lesson:n}),pub]);
 await scalar('select public.zb_sync_pricing_lessons()');
 const call=(name,action,data={})=>scalar('select public.zb_order4_command($1,$2,$3,$4)',[people[name]?.id||null,people[name]?.sid||null,action,JSON.stringify(data)]);
 const create=(name,sku,key=crypto.randomUUID())=>call(name,'create',{sku,request_key:key});
 ok(!(await call('ordinary','config')).creation_enabled,'default production gate closed');
 await fail(()=>create('ordinary','lesson:1002'),/ORDERING_CLOSED/);
 await fail(()=>create(null,'lesson:1002'),/AUTH_REQUIRED/);
 await fail(()=>call('ordinary','admin_list'),/ADMIN_REQUIRED/);
 await fail(()=>call('ordinary','create',{sku:'lesson:1002',request_key:crypto.randomUUID(),price:1}),/INVALID_ORDER_REQUEST/);
 ok((await call('ordinary','list')).orders.length===0,'real empty state');
 for(const role of ['anon','authenticated']){
  await db.exec('set role '+role);
  for(const table of ['zb_orders','zb_order_requests','zb_order_events']){
   await fail(()=>db.query('select * from public.'+table),/permission denied/);
   await fail(()=>db.query('delete from public.'+table),/permission denied/);
  }
  await fail(()=>call('ordinary','create',{sku:'lesson:1002',request_key:crypto.randomUUID()}),/permission denied/);
  await db.exec('reset role');
 }
 // This flag is changed ONLY in the isolated in-memory database.
 await db.exec("update public.zb_settings set value=jsonb_set(value,'{enabled}','true') where key='orders_stage4'");
 if(embedded){
  for(let i=0;i<12;i++){const c=embedded.getPgClient();await c.connect();connections.push(c);}
  const replies=await Promise.all(connections.map(c=>c.query('select public.zb_order4_command($1,$2,$3,$4) result',[people.ordinary.id,people.ordinary.sid,'create',JSON.stringify({sku:'lesson:1002',request_key:crypto.randomUUID()})])));
  ok(new Set(replies.map(r=>r.rows[0].result.order.id)).size===1,'12 real independent simultaneous connections produce one pending order');
  ok(await scalar("select count(*)::int from public.zb_orders where user_id=$1 and status='pending'",[people.ordinary.id])===1,'database unique pending row after concurrency');
 }
 let first=(await create('ordinary','lesson:1002')).order;
 ok(first.amount_atomic==='9900000'&&first.currency==='USDT','DB price in atomic integer');
 ok(first.status==='pending'&&first.number.match(/^WX-[A-F0-9]{24}$/),'pending unique human number');
 ok(new Date(first.expires_at)-new Date(first.created_at)===1800000,'30 minute exact server TTL');
 ok(first.snapshot.membership_days===null&&first.snapshot.kind==='lesson','lesson type snapshot');
 ok(first.snapshot.scope.type==='course'&&first.snapshot.product_revision>0&&first.snapshot.terms_version,'rights revision and terms snapshots');
 const key=crypto.randomUUID();ok((await create('ordinary','lesson:1002',key)).order.id===first.id,'second request maps existing pending');
 ok((await create('ordinary','lesson:1002',key)).order.id===first.id,'retry stable');
 await fail(()=>create('ordinary','series:personal-wealth',key),/IDEMPOTENCY_CONFLICT/);
 await fail(()=>call('other','get',{number:first.number}),/ORDER_NOT_FOUND/);
 await fail(()=>call('other','cancel',{number:first.number}),/ORDER_NOT_FOUND/);
 await fail(()=>db.query("update public.zb_orders set price_minor=1 where id=$1",[first.id]),/ORDER_IMMUTABLE/);
 await fail(()=>db.query("update public.zb_orders set expires_at=expires_at+interval '1 hour' where id=$1",[first.id]),/ORDER_IMMUTABLE/);
 await fail(()=>db.query("update public.zb_orders set status='paid' where id=$1",[first.id]),/ORDER_TRANSITION_FORBIDDEN/);
 await fail(()=>db.query('delete from public.zb_orders where id=$1',[first.id]),/ORDER_IMMUTABLE/);
 await db.query("update public.zb_products set price_minor=10000000 where catalog_sku='lesson:1002'");
 ok((await call('ordinary','get',{number:first.number})).order.amount_atomic==='9900000','historical snapshot unaffected by changed catalog');
 ok((await call('ordinary','cancel',{number:first.number})).order.status==='cancelled','own cancel');
 ok((await call('ordinary','cancel',{number:first.number})).order.status==='cancelled','cancel idempotent');
 ok((await create('ordinary','lesson:1002',key)).order.id===first.id,'cancelled idempotent request never reactivates');
 await fail(()=>db.query("update public.zb_orders set status='pending' where id=$1",[first.id]),/ORDER_TRANSITION_FORBIDDEN/);
 first=(await create('ordinary','lesson:1002')).order;ok(first.amount_atomic==='10000000','new order gets latest price');
 for(const [sku,amount]of [['series:fund-management','399000000'],['series:valuation-modeling','299000000'],['series:global-macro','259000000'],['series:personal-wealth','199000000'],['membership:site-monthly','79900000']]){
  const o=(await create('ordinary',sku)).order;ok(o.amount_atomic===amount,'exact server product price '+sku);
  if(sku.startsWith('series:'))ok(o.snapshot.scope.include_future&&o.snapshot.planned_lessons===30,'future series rights snapshot');
  else {ok(o.snapshot.membership_days===30,'monthly exactly30');ok((await create('ordinary',sku)).order.id===o.id,'one pending membership');}
 }
 await fail(()=>create('ordinary','lesson:1'),/PRODUCT_NOT_AVAILABLE/);await fail(()=>create('ordinary','lesson:1001'),/PRODUCT_NOT_AVAILABLE/);await fail(()=>create('ordinary','lesson:1003'),/PRODUCT_NOT_AVAILABLE/);
 await db.exec("update public.zb_products set catalog_enabled=false where catalog_sku='lesson:1002'");
 await fail(()=>create('other','lesson:1002'),/PRODUCT_NOT_AVAILABLE/);
 await db.exec("update public.zb_products set catalog_enabled=true where catalog_sku='lesson:1002'");
 const grant=async(scope,expires=null,kind='internal')=>db.query("insert into public.zb_entitlements(user_id,source,scope,expires_at,access_kind) values($1,'internal',$2,$3,$4) returning id",[people.other.id,JSON.stringify(scope),expires,kind]);
 const courseScope={type:'course',course_ids:[1002],series_ids:[],include_future:false,snapshot_ids:[1002]};
 const e=await grant(courseScope);await fail(()=>create('other','lesson:1002'),/ALREADY_OWNED/);
 ok((await create('other','series:personal-wealth')).order.amount_atomic==='199000000','partial lesson rights no discount');
 await db.exec("update public.zb_entitlements set revoked_at=now()");
 const seriesScope={type:'series',course_ids:[],series_ids:['personal-wealth'],include_future:true,snapshot_ids:[1001,1002]};
 await grant(seriesScope);await fail(()=>create('other','lesson:1002'),/ALREADY_OWNED/);await fail(()=>create('other','series:personal-wealth'),/ALREADY_OWNED/);
 await db.exec("update public.zb_entitlements set revoked_at=now()");
 await grant(courseScope,new Date(Date.now()+86400000).toISOString());ok((await create('other','lesson:1002')).order.status==='pending','temporary internal can buy permanent');
 await db.exec("update public.zb_entitlements set revoked_at=now()");
 await db.query("insert into public.zb_entitlements(user_id,source,scope,starts_at,expires_at,access_kind) values($1,'internal',$2,now(),now()+interval '30 days','membership')",[people.other.id,JSON.stringify({type:'all',course_ids:[],series_ids:[],include_future:true,snapshot_ids:[]})]);
 ok((await create('other','series:fund-management')).order.status==='pending','active monthly can independently buy');
 ok((await create('other','membership:site-monthly')).order.status==='pending','monthly renewal selection allowed');
 await grant({type:'all',course_ids:[],series_ids:[],include_future:true,snapshot_ids:[]});await fail(()=>create('other','membership:site-monthly'),/ALREADY_OWNED/);
 // Commercial ownership is validated against an actual paid legacy order only in this isolated database.
 const boughtScope={type:'series',course_ids:[],series_ids:['personal-wealth'],include_future:true,snapshot_ids:[1001,1002]};
 const productId=await scalar("select id from public.zb_products where catalog_sku='series:personal-wealth'");
 const legacy=await scalar("insert into public.zb_orders(user_id,product_id,request_key,product_name,scope,price_minor,currency,status,confirmed_at,confirmed_by) values($1,$2,$3,'Synthetic prior purchase',$4,1,'USD','paid',now(),$5) returning id",[people.buyer.id,productId,crypto.randomUUID(),JSON.stringify(boughtScope),people.admin.id]);
 await db.query("insert into public.zb_entitlements(user_id,source,scope,order_id,access_kind) values($1,'purchase',$2,$3,'series')",[people.buyer.id,JSON.stringify(boughtScope),legacy]);
 await fail(()=>create('buyer','series:personal-wealth'),/ALREADY_OWNED/);await fail(()=>create('buyer','lesson:1002'),/ALREADY_OWNED/);
 await db.query("update public.zb_entitlements set revoked_at=now() where user_id=$1",[people.buyer.id]);
 const singleLegacy=await scalar("insert into public.zb_orders(user_id,product_id,request_key,product_name,scope,price_minor,currency,status,confirmed_at,confirmed_by) values($1,(select id from public.zb_products where catalog_sku='lesson:1002'),$2,'Synthetic prior lesson',$3,1,'USD','paid',now(),$4) returning id",[people.buyer.id,crypto.randomUUID(),JSON.stringify(courseScope),people.admin.id]);
 await db.query("insert into public.zb_entitlements(user_id,source,scope,order_id,access_kind) values($1,'purchase',$2,$3,'lesson')",[people.buyer.id,JSON.stringify(courseScope),singleLegacy]);await fail(()=>create('buyer','lesson:1002'),/ALREADY_OWNED/);
 ok((await create('buyer','series:personal-wealth')).order.amount_atomic==='199000000','commercial single purchase never discounts series');
 await db.query("update public.zb_profiles set status='blocked' where id=$1",[people.buyer.id]);await fail(()=>create('buyer','series:fund-management'),/ACCOUNT_RESTRICTED/);
 await db.query("update public.zb_profiles set status='active' where id=$1",[people.buyer.id]);await db.query("update public.zb_account_sessions set revoked_at=now() where session_id=$1",[people.buyer.sid]);await fail(()=>call('buyer','list'),/SESSION_EXPIRED/);
 const adminOrder=(await create('admin','lesson:1002')).order;
 await fail(()=>call('admin','admin_cancel',{number:adminOrder.number,reason:''}),/REASON_REQUIRED/);
 ok((await call('admin','admin_cancel',{number:adminOrder.number,reason:'Synthetic isolated cancellation'})).order.status==='cancelled','admin cancel');
 ok((await call('admin','admin_get',{number:adminOrder.number})).events.length===2,'append-only creation and cancellation events');
 await fail(()=>db.query("delete from public.zb_order_events where order_id=$1",[adminOrder.id]),/ORDER_HISTORY_IMMUTABLE/);
 await fail(()=>db.query("update public.zb_order_requests set request_key=gen_random_uuid() where order_id=$1",[adminOrder.id]),/ORDER_HISTORY_IMMUTABLE/);
 for(const t of ['zb_order_events','zb_order_requests'])ok(!await scalar("select has_table_privilege('service_role',$1,'DELETE') or has_table_privilege('service_role',$1,'UPDATE')",['public.'+t]),'service history is select/insert only '+t);
 // Advance only isolated test server clock by replacing clock_timestamp calls in helper/routine definitions.
 const defs=(await db.query("select pg_get_functiondef(oid) def from pg_proc where pronamespace='public'::regnamespace and proname in ('zb_order4_command','zb_order4_expire','zb_order4_guard','zb_order4_view')")).rows;
 for(const {def}of defs)await db.exec(def.replaceAll('clock_timestamp()',"(clock_timestamp()+interval '31 minutes')"));
 ok((await call('ordinary','get',{number:first.number})).order.status==='expired','server realtime expiry');
 ok((await call('ordinary','get',{number:first.number})).order.remaining_seconds===0,'expired countdown zero');
 ok(await scalar("select count(*)::int from public.zb_order_events where order_id=$1 and new_status='expired'",[first.id])===1,'expiry log exactly once');
 await fail(()=>db.query("update public.zb_orders set status='pending' where id=$1",[first.id]),/ORDER_TRANSITION_FORBIDDEN/);
 ok((await call('admin','admin_list',{status:'expired'})).orders.length>0,'admin projected expiry filter');
 ok(await scalar('select count(*)::int from public.zb_entitlements where source=\'purchase\' and order_id in (select id from public.zb_orders where order_system_version=4)')===0,'no stage4 paid rights ever granted');
 ok(await scalar('select count(*)::int from public.zb_memberships')===0,'no membership authorized');
 const actor=people.ordinary,jwt='test.'+Buffer.from(JSON.stringify({sub:actor.id,session_id:actor.sid})).toString('base64url')+'.isolated';
 const handler=createOrderHandler({url:'https://isolated.invalid',key:'not-a-real-key',fetcher:async(url,opts)=>{
  if(url.endsWith('/auth/v1/user'))return Response.json({id:actor.id,is_anonymous:false});
  const b=JSON.parse(opts.body);if(url.endsWith('zb_auth_rate'))return Response.json({allowed:true});
  try{return Response.json(await scalar('select public.zb_order4_command($1,$2,$3,$4)',[b.p_actor,b.p_session,b.p_action,JSON.stringify(b.p_data)]));}catch(e){return Response.json({message:e.message},{status:400});}
 }});
 const request=(body,auth=true,origin)=>handler(new Request('https://isolated.invalid',{method:'POST',headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+jwt}:{}),...(origin?{Origin:origin}:{})},body:JSON.stringify(body)}));
 ok((await request({action:'list',data:{}})).status===200,'trusted auth endpoint list');
 ok((await request({action:'list',data:{}},false)).status===401,'anonymous API denied');
 ok((await request({action:'list',data:{}},true,'https://evil.invalid')).status===403,'untrusted origin denied');
 ok((await request({action:'paid',data:{}})).status===400,'payment transitions absent');
 await db.exec("update public.zb_settings set value=jsonb_set(value,'{enabled}','false') where key='orders_stage4'");
 const closed=await request({action:'create',data:{sku:'lesson:1002',request_key:crypto.randomUUID()}});ok(closed.status===403&&(await closed.json()).code==='ORDERING_CLOSED','direct API cannot bypass production gate');
 ok(closed.headers.get('Cache-Control').includes('no-store'),'private responses not cached');
 console.log(JSON.stringify({orderStage4Checks:checks,isolatedDatabase:true,realPostgresConnections:connections.length,productionWrites:false}));
}catch(e){console.error(JSON.stringify({message:e.message,where:e.where,query:e.query,stack:e.stack?.split('\n').slice(0,3)}));process.exitCode=1;}finally{await db.close();}
