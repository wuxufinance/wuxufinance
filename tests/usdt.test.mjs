// All users, prices and payments below are generated only inside isolated Postgres.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createHmac,randomBytes} from 'node:crypto';
import {NETWORKS,TRANSFER_TOPIC,addressFor,tronAddressFromHex,quotedUsdt,usdtText,chainReader} from '../server/usdt-chain.mjs';
import {canonicalJSON,verifyIPN,ipnIdentity,validateProviderPayment,createPaymentWebhook,nowpaymentsWorker} from '../server/nowpayments.mjs';
import {validateFinance,usdtFinance} from '../server/usdt-api.mjs';
import {financeHTML,refundNotice} from '../dist/finance-center.js';
const db=new PGlite();let checks=0;
const check=(v,name)=>{assert(v,name);checks++;};
const scalar=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0];
const command=(u,s,a,d={})=>scalar('select public.zb_finance_command($1,$2,$3,$4)',[u,s,a,JSON.stringify(d)]);
const uid=crypto.randomUUID(),peer=crypto.randomUUID(),admin=crypto.randomUUID(),sid=crypto.randomUUID(),psid=crypto.randomUUID(),asid=crypto.randomUUID();
const policy={agreement:true,policy_version:'2026-11-29-crypto-v1'};
const scope={type:'course',course_ids:[90001],series_ids:[],include_future:false};
const key=()=>crypto.randomUUID();
const invoice=(network='TRC20',kind='topup',more={})=>command(uid,sid,'finance_invoice_create',{...policy,request_key:key(),kind,network,usd_minor:10000,chain_checked:true,start_block:10,...more});
const reject=async(f,code)=>{let e;try{await f();}catch(x){e=x;}check(!!e&&(!code||e.message.includes(code)),code||'request rejected');};
function proof(i,more={}){return {state:'verified',finalized:true,network:i.network,token_contract:NETWORKS[i.network].contract,recipient_address:i.recipient_address,recipient_hex:i.recipient_hex,atomic_amount:String(i.usdt_atomic),txid:(i.network==='ERC20'?'0x':'')+randomBytes(32).toString('hex'),block_number:11,block_hash:(i.network==='ERC20'?'0x':'')+'a'.repeat(64),block_time:new Date(Date.parse(i.created_at)+1000).toISOString(),confirmations:20,chain_identity:NETWORKS[i.network].genesis,finality:i.network==='TRC20'?'tron_solidified':'ethereum_finalized',...more};}
const settle=(i,p=proof(i))=>scalar('select public.zb_finance_settle($1,$2)',[i.id,JSON.stringify(p)]);
async function main(){
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,deleted_at timestamptz,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),raw_app_meta_data jsonb default '{}',last_sign_in_at timestamptz);create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz default now());");
 for(const name of ['schema.sql','access-schema.sql','access-command.sql','accounts-v2.sql','commerce-v2.sql','accounts-command-v2.sql','usdt-schema.sql','usdt-accounting.sql','usdt-command.sql','usdt-nowpayments.sql']){try{await db.exec(await readFile(new URL('../server/'+name,import.meta.url),'utf8'));}catch(e){throw Error(name+': '+e.message);}}
 for(const [id,session,role] of [[uid,sid,'student'],[peer,psid,'student'],[admin,asid,'admin']]){await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[id,randomBytes(4).toString('hex')+'@example.invalid']);await db.query('insert into public.zb_profiles(id,email,display_name,role,status) select id,email,$2,$3,$4 from auth.users where id=$1',[id,'Synthetic learner',role,'active']);await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[session,id]);await scalar("select public.zb_auth_session($1,$2,'login',false)",[id,session]);}
 await db.query("insert into public.zb_courses(id,title,payload,published) values(90001,'Synthetic course',$1,true)",[JSON.stringify({id:90001,series:'synthetic',series_title:'Synthetic series',sections:[{id:'a',title:'A',body:'<p>Synthetic</p>'}],cases:[],quiz:[]})]);
 await db.exec("insert into public.zb_course_access(course_id,mode) values(90001,'paid');");
 check((await command(uid,sid,'finance_account')).wallet.balance_minor==='0','real wallet starts at zero, no fake balance');
 await reject(()=>invoice(),'PAYMENTS_NOT_CONFIGURED');
 await reject(()=>command(uid,sid,'finance_admin'),'ADMIN_REQUIRED');
 await db.query("update public.zb_settings set value=value||$1::jsonb where key='usdt_finance'",[JSON.stringify({enabled:true,merchant_verified:true,merchant_reference:'ISOLATED',quote_rate_microusd:'1000000',quote_expires_at:new Date(Date.now()+3600000).toISOString(),topup_min_minor:100,topup_max_minor:1000000})]);
 for(const network of ['TRC20','ERC20'])for(let n=0;n<16;n++){const hex=randomBytes(20).toString('hex'),address=network==='TRC20'?await tronAddressFromHex(hex):'0x'+hex;await db.query('insert into public.zb_crypto_addresses(network,address,address_hex,merchant_reference) values($1,$2,$3,$4)',[network,address,hex,'ISOLATED']);}
 for(const network of ['TRC20','ERC20']){const a=network==='TRC20'?NETWORKS.TRC20.contract:NETWORKS.ERC20.contract;const parsed=await addressFor(network,a);check(parsed.hex.length===40,'network address validated '+network);}
 await reject(()=>addressFor('TRC20','T'+'1'.repeat(33)),'INVALID_ADDRESS');
 check(quotedUsdt('100','999999')==='1000002','USDT quote rounds up exactly in integer units');check(usdtText('1000002')==='1.000002','six USDT decimals preserved');
 await reject(()=>validateFinance('finance_invoice_create',{...policy,kind:'topup',network:'BEP20',request_key:key(),usd_minor:10000}),'INVALID_NETWORK');
 await reject(()=>command(uid,sid,'finance_invoice_create',{...policy,agreement:false,network:'TRC20',kind:'topup'}),'CONSENT_REQUIRED');
 const i=await invoice(),p=proof(i);check(i.usdt_atomic==='100000000','server computes quote from configured USD amount');
 const replay=await command(uid,sid,'finance_invoice_create',{...policy,request_key:i.request_key,kind:'topup',network:'TRC20',usd_minor:10000,chain_checked:true,start_block:10});check(replay.id===i.id,'invoice creation idempotent');
 await reject(()=>command(peer,psid,'finance_invoice_get',{invoice_id:i.id}),'INVOICE_NOT_FOUND');
 for(const extra of [{finalized:false},{token_contract:'false-token'},{network:'ERC20'},{recipient_address:'another-address'},{atomic_amount:'999'},{chain_identity:'testnet'},{block_time:new Date(Date.parse(i.created_at)-1000).toISOString()},{block_time:new Date(Date.parse(i.expires_at)+1000).toISOString()}])await reject(()=>settle(i,{...p,...extra}));
 await settle(i,p);await settle(i,p);check((await command(uid,sid,'finance_account')).wallet.balance_minor==='10000','one confirmed deposit credits once');
 check(await scalar('select count(*)::integer from public.zb_wallet_journals')===1,'duplicate receipt has one journal');
 const j=await invoice();await reject(()=>settle(j,{...proof(j),txid:p.txid}),'TRANSACTION_ALREADY_USED');
 const course=await command(admin,asid,'finance_product_save',{name:'Synthetic course sale',description:'Only isolated tests',expected_revision:0,product_kind:'course',price_minor:1000,validity_days:30,scope,active:true,period_unit:null,period_count:null});
 const bought=await command(uid,sid,'finance_balance_buy',{...policy,product_id:course.id,product_revision:1,request_key:key()});
 check((await command(uid,sid,'finance_account')).wallet.balance_minor==='9000','balance purchase deducts exact USD cents');check(await scalar('select public.zb_can_learn($1,90001)',[uid])===true,'verified purchase grants course access');
 await reject(()=>command(peer,psid,'finance_balance_buy',{...policy,product_id:course.id,product_revision:1,request_key:key()}),'INSUFFICIENT_BALANCE');
 check(await scalar('select count(*)::integer from public.zb_orders where user_id=$1',[peer])===0,'insufficient funds rolls back order and consent');
 const direct=await invoice('ERC20','course',{product_id:course.id,product_revision:1});await settle(direct);check((await command(uid,sid,'finance_account')).wallet.balance_minor==='9000','direct USDT purchase does not deduct wallet');
 const membership=await command(admin,asid,'finance_product_save',{name:'Synthetic membership',description:'Only isolated tests',expected_revision:0,product_kind:'membership',price_minor:2000,validity_days:null,scope,active:true,period_unit:'month',period_count:1});
 await command(uid,sid,'finance_balance_buy',{...policy,product_id:membership.id,product_revision:1,request_key:key()});
 let m=(await command(uid,sid,'finance_account')).memberships[0];check(m.auto_renew===false,'membership never auto-enrolls in renewal');
 await reject(()=>command(peer,psid,'finance_auto_renew',{...policy,membership_id:m.id,enabled:true}),'INVALID_MEMBERSHIP');
 await command(uid,sid,'finance_auto_renew',{...policy,membership_id:m.id,enabled:true});
 await db.query("update public.zb_memberships set billing_anchor=now()-interval '1 month',paid_through=now()-interval '1 second' where id=$1",[m.id]);
 const renewed=await scalar('select public.zb_membership_renew($1)',[m.id]);check(renewed.renewed===true,'explicitly consented renewal uses wallet');
 const duplicateRenewal=await scalar('select public.zb_membership_renew($1)',[m.id]);check(duplicateRenewal.renewed===false,'same renewal cannot charge twice');
 const beforeBalance=(await command(uid,sid,'finance_account')).wallet.balance_minor;
 await command(admin,asid,'finance_product_save',{id:membership.id,name:'Changed synthetic membership',description:'Only isolated tests',expected_revision:1,product_kind:'membership',price_minor:2500,validity_days:null,scope,active:true,period_unit:'month',period_count:1});
 await db.query("update public.zb_memberships set paid_through=now()-interval '1 second' where id=$1",[m.id]);await scalar('select public.zb_membership_renew($1)',[m.id]);m=(await command(uid,sid,'finance_account')).memberships[0];check(!m.auto_renew&&m.renewal_hold_reason==='plan_changed','changed plan pauses automatic charges');check((await command(uid,sid,'finance_account')).wallet.balance_minor===beforeBalance,'changed plan never silently charges higher price');
 check(new Date(await scalar("select public.zb_period_end('2027-01-31T12:00:00Z','month',1,2)" )).toISOString().startsWith('2027-03-31'),'month-end billing keeps original anchor');
 await reject(()=>db.exec("update public.zb_wallet_entries set delta_minor=1"),'IMMUTABLE_FINANCIAL_RECORD');check(await scalar('select coalesce(sum(delta_minor),0)::text from public.zb_wallet_entries')==='0','all journals balance to zero');
 check(await scalar("select w.balance_minor::text=(select coalesce(sum(delta_minor),0)::text from public.zb_wallet_entries where account='user:'||w.user_id) from public.zb_wallets w where user_id=$1",[uid]),'wallet cached balance reconciles to immutable entries');
 const nativeSecret=randomBytes(32).toString('hex'),event={payment_id:1234567,order_id:key(),pay_currency:'usdttrc20',price_currency:'usd',payment_status:'finished',price_amount:10,pay_amount:10,actually_paid:10,fee:{currency:'usdttrc20',depositFee:0.01}},signature=createHmac('sha512',nativeSecret).update(canonicalJSON(event)).digest('hex');
 check(await verifyIPN(nativeSecret,event,signature),'provider SHA512 signature matches independent Node HMAC');check(!await verifyIPN(nativeSecret,{...event,price_amount:20},signature),'tampered callback rejected');check(!await verifyIPN(nativeSecret,event,'0'.repeat(128)),'forged callback rejected');check(ipnIdentity(event).network==='TRC20','callback currency resolves to one allowed network');
 await reject(()=>ipnIdentity({...event,pay_currency:'eth'}),'UNSUPPORTED_PAYMENT_CURRENCY');
 const webhookFetch=async(url,opts)=>{const b=JSON.parse(opts.body),r=await scalar('select public.zb_nowpayments_enqueue($1)',[JSON.stringify(b.p_event)]);return Response.json(r);};
 const webhook=createPaymentWebhook({url:'https://isolated.invalid',serviceKey:'synthetic-service',ipnSecret:nativeSecret,live:false,fetcher:webhookFetch});
 const req=()=>new Request('https://isolated.invalid/payment-webhook',{method:'POST',headers:{'x-nowpayments-sig':signature,'Content-Type':'application/json'},body:JSON.stringify(event)});
 check((await webhook(new Request('https://isolated.invalid',{method:'POST',body:'{}'}))).status===401,'unsigned webhook cannot mutate data');check((await webhook(req())).status===202,'signed IPN acknowledged only after durable queue');check((await (await webhook(req())).json()).reused===true,'repeated IPN deduplicates');check(await scalar('select count(*)::integer from public.zb_payment_ipn_queue')===1,'one durable queue event');check(await scalar("select state from public.zb_payment_ipn_queue limit 1")==='held','closed collection holds events without credit');
 const reserved=await scalar('select public.zb_nowpayments_reserve($1,$2,$3)',[uid,sid,JSON.stringify({...policy,kind:'topup',network:'ERC20',usd_minor:1000,request_key:key(),chain_checked:true,start_block:10})]);
 check(reserved.state==='creating'&&!reserved.recipient_address,'provider reservation exposes no address before verified quote');
 const payment={...event,payment_id:9876543,order_id:reserved.id,pay_currency:'usdterc20',price_amount:10,pay_amount:10,pay_address:'0x'+randomBytes(20).toString('hex')};
 await reject(()=>validateProviderPayment(reserved,{...payment,price_amount:11}),'PROVIDER_ORDER_MISMATCH');
 const normalized=validateProviderPayment(reserved,payment),addr=await addressFor('ERC20',payment.pay_address),bound=await scalar('select public.zb_nowpayments_bind($1,$2)',[reserved.id,JSON.stringify({...normalized,recipient_address:addr.address,recipient_hex:addr.hex,environment:'live'})]);
 await reject(()=>settle(bound,proof(bound)),'UNVERIFIED_PROVIDER_SETTLEMENT');
 for(const bad of [{actually_paid:9,payment_status:'finished'},{actually_paid:11,payment_status:'finished'},{pay_currency:'usdttrc20'},{payment_id:55555555}])await reject(()=>validateProviderPayment(bound,{...payment,...bad},{requireFinished:true}));
 await reject(()=>validateProviderPayment(bound,{...payment,payment_status:'confirmed'},{requireFinished:true}),'PROVIDER_NOT_FINISHED');
 const bp=proof(bound,{provider_payment_id:'9876543',provider_status:'finished'});await settle(bound,bp);check((await command(uid,sid,'finance_account')).wallet.balance_minor===String(BigInt(beforeBalance)+1000n),'provider binding plus final chain proof credits correct amount');
 const closed=usdtFinance({rpc:async()=>{throw Error('should not execute');},settings:{mode:'off'}});await reject(()=>closed.handle('finance_invoice_create',{...policy,kind:'topup',network:'TRC20',usd_minor:100,request_key:key()},{user:{id:uid},session:sid,command:async()=>{}}),'PAYMENTS_NOT_CONFIGURED');
 const account=await command(uid,sid,'finance_account');account.config.enabled=false;const html=financeHTML(account);check(html.includes('旧结算模块已停用')&&!html.includes('data-finance-form="topup"')&&!html.includes('payment-qr'),'closed UI never displays funding form or QR');check(refundNotice().includes('不排除法定退款及其他消费者权利')&&!refundNotice().includes('不可退款'),'retired module preserves statutory refund rights');
 for(const table of ['zb_wallets','zb_wallet_entries','zb_crypto_invoices','zb_memberships','zb_payment_ipn_queue','zb_payment_consents']){await db.exec('set role authenticated');await reject(()=>db.exec('select * from public.'+table),'permission denied');await db.exec('reset role');}
 console.log(JSON.stringify({isolatedUsdtChecks:checks,realFundsMoved:false,realPaymentsClaimed:false}));
}
try{await main();}catch(e){console.error(e.stack.split('\n').slice(0,6).join('\n'));process.exitCode=1;}finally{await db.close();}
