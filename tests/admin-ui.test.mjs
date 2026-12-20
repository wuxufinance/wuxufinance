import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {readFile} from 'node:fs/promises';
import {adminTableHTML,mountAdminTable} from '../dist/admin-table.js';
const {document,Event}=parseHTML('<html><body><main>'+adminTableHTML(['课程'],Array.from({length:31},(_,i)=>'<tr><td>课程 '+String(i+1).padStart(2,'0')+'</td></tr>'))+'</main></body></html>');
globalThis.document=document;const root=document.querySelector('main');mountAdminTable(root);
const visible=()=>[...root.querySelectorAll('tbody tr')].filter(r=>!r.hidden);
assert.equal(visible().length,10);root.querySelector('[data-record-next]').click();assert.equal(visible()[0].textContent,'课程 11');
root.querySelector('[data-record-next]').click();root.querySelector('[data-record-next]').click();assert.equal(visible().length,1);assert(root.querySelector('[data-record-next]').disabled);
const search=root.querySelector('input');search.value='课程 02';search.dispatchEvent(new Event('input'));assert.equal(visible().length,1);assert.equal(visible()[0].textContent,'课程 02');assert(root.querySelector('[data-record-prev]').disabled);
search.value='不存在';search.dispatchEvent(new Event('input'));assert.equal(visible().length,0);assert(!root.querySelector('.empty-state').hidden);
search.value='';search.dispatchEvent(new Event('input'));const size=root.querySelector('select');size.options[1].selected=true;size.dispatchEvent(new Event('change'));assert.equal(visible().length,25);assert.equal(root.querySelectorAll('tbody tr').length,31);
const admin=await readFile(new URL('../dist/admin.js',import.meta.url),'utf8'),payment=await readFile(new URL('../dist/payment-page.js',import.meta.url),'utf8');
assert(!admin.includes('mountFinanceAdmin'));assert(!admin.includes("['finance','支付与会员']"));
const paymentAdmin=payment.slice(payment.indexOf('export async function mountPaymentAdmin'));
assert(paymentAdmin.includes("request('config')"));assert(!paymentAdmin.includes("'+paymentClosed+'"));assert(paymentAdmin.includes('支付状态读取失败'));assert(paymentAdmin.includes('livePaymentConfiguration(cfg)'));
console.log('PASS administrator pagination, search, empty states, record preservation and server-derived payment status wiring');
// The real loader must not fetch the complete dashboard for the overview,
// commerce modules or user/access views. A slow older response must not repaint.
const {default:vm}=await import('node:vm');
const start=admin.indexOf('async function refresh('),end=admin.indexOf('const person=',start);
let calls=[],renders=0,releases={};
const loader=vm.createContext({view:'overview',loadSerial:0,loading:false,loadError:'',data:null,platform:{},accountReads:{clear(){},get:(_,key,load)=>load()},accountOwner:()=> 'synthetic',render:()=>renders++,api:async action=>{calls.push(action);if(action==='admin_dashboard')return new Promise(r=>releases.dashboard=r);return {users:2};},accessRequest:async(action,data)=>{calls.push(action+':'+data.format);return {courses:[{id:1,title:'Synthetic',sections:[]}]};}});
vm.runInContext(admin.slice(start,end),loader);
await vm.runInContext('refresh()',loader);assert.deepEqual(calls,['account_overview']);
calls=[];await vm.runInContext("view='people';refresh(false)",loader);assert.deepEqual(calls,['account_overview','catalog:metadata-v1']);assert.equal(vm.runInContext('data.courses[0].payload.id',loader),1);
calls=[];const old=vm.runInContext("view='courses';refresh(false)",loader);await Promise.resolve();await vm.runInContext("view='orders4';refresh(false)",loader);assert.deepEqual(calls,['admin_dashboard']);releases.dashboard({courses:[{id:3}]});await old;assert.equal(vm.runInContext('data.courses.length',loader),0);assert(renders>=7);
console.log('PASS admin only loads the selected module, compact catalog for access controls, stale response cannot repaint');
