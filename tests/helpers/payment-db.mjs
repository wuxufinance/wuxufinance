import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
export async function paymentDatabase({production=false,real=false,fulfillment=false}={}){
 let db,embedded,client;const connections=[];
 if(real){
  const {default:EmbeddedPostgres}=await import('embedded-postgres'),{mkdtemp}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{createServer}=await import('node:net');
  const probe=createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  embedded=new EmbeddedPostgres({databaseDir:join(await mkdtemp(join(tmpdir(),'wuxu-payment-test-')),'data'),port,user:'postgres',password:crypto.randomUUID(),persistent:false,autoRehydrateSymlinks:true,postgresFlags:['-c','unix_socket_directories=','-c','timezone=UTC'],onLog:()=>{},onError:console.error});
  await embedded.initialise();await embedded.start();client=embedded.getPgClient();await client.connect();db={query:(...args)=>client.query(...args),exec:sql=>client.query(sql),close:async()=>{await Promise.all(connections.map(c=>c.end()));await client.end();await embedded.stop();}};
 }else db=new PGlite();
 const scalar=async(q,p=[])=>Object.values((await db.query(q,p)).rows[0])[0];
 try{
  await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,deleted_at timestamptz,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),raw_app_meta_data jsonb default '{}',last_sign_in_at timestamptz);create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz default now());");
  for(const f of ['schema.sql','access-schema.sql','access-command.sql','accounts-v2.sql','commerce-v2.sql','accounts-command-v2.sql','usdt-schema.sql','usdt-accounting.sql','usdt-command.sql','usdt-nowpayments.sql','pricing-stage1.sql','stage2-20261130064351.sql','stage2-20261130065619.sql','stage2-20261130071304.sql','orders-stage4.sql','orders-stage4-history-guard.sql'])await db.exec(await readFile(new URL('../../server/'+f,import.meta.url),'utf8'));
  // Test-environment identity is seeded only here BEFORE stage5's immutable environment guard.
  if(!production)await db.exec("insert into public.zb_settings(key,value) values('payments_stage5','{\"version\":5,\"deployment_environment\":\"isolated_test\",\"mode\":\"isolated_test\",\"provider\":\"isolated_mock\",\"finality\":{\"TRC20\":\"tron_solidified\",\"ERC20\":\"ethereum_finalized\"},\"allow_partial_aggregation\":false}')");
  await db.exec(await readFile(new URL('../../server/payments-stage5.sql',import.meta.url),'utf8'));
  if(fulfillment){
   if(!production)await db.exec("insert into public.zb_settings(key,value) values('fulfillment_stage6','{\"version\":6,\"deployment_environment\":\"isolated_test\",\"mode\":\"isolated_test\"}')");
   await db.exec(await readFile(new URL('../../server/fulfillment-stage6.sql',import.meta.url),'utf8'));
  }
  if(process.env.STAGE8_BOUNDARIES==='1')await db.exec(await readFile(new URL('../../server/stage8-retire-legacy-commerce.sql',import.meta.url),'utf8'));
  const people={};for(const name of ['admin','alice','bob']){const id=crypto.randomUUID(),sid=crypto.randomUUID();people[name]={id,sid};await db.query('insert into auth.users(id,email) values($1,$2)',[id,name+'@example.invalid']);await db.query("insert into public.zb_profiles(id,email,role,status) values($1,$2,$3,'active')",[id,name+'@example.invalid',name==='admin'?'admin':'student']);await db.query("insert into auth.sessions(id,user_id,not_after) values($1,$2,now()+interval '1 day')",[sid,id]);}
  for(const [id,series,lesson]of [[1,'foundations',1],[1001,'personal-wealth',1],[1002,'personal-wealth',2]])await db.query('insert into public.zb_courses(id,title,payload,published) values($1,$2,$3,true)',[id,'Isolated synthetic lesson',JSON.stringify({id,series,lesson})]);await scalar('select public.zb_sync_pricing_lessons()');
  const rpc=(name,data)=>{if(name==='zb_payment5_command')return scalar('select public.zb_payment5_command($1,$2,$3,$4)',[data.p_actor,data.p_session,data.p_action,JSON.stringify(data.p_data)]);if(name==='zb_payment5_worker')return scalar('select public.zb_payment5_worker($1,$2)',[data.p_action,JSON.stringify(data.p_data)]);if(/^zb_fulfill6_[a-z_]+$/.test(name)){const keys=Object.keys(data);return scalar('select public.'+name+'('+keys.map((k,i)=>k+'=> $'+(i+1)).join(',')+')',Object.values(data).map(v=>v&&typeof v==='object'?JSON.stringify(v):v));}throw Error('UNEXPECTED_RPC');};
  const order=(who,sku='lesson:1002')=>scalar('select public.zb_order4_command($1,$2,$3,$4)',[people[who].id,people[who].sid,'create',JSON.stringify({sku,request_key:crypto.randomUUID()})]);
  return {db,people,scalar,rpc,order,connections,async connect(){const c=embedded.getPgClient();await c.connect();connections.push(c);return c;}};
 }catch(e){await db.close();throw e;}
}
