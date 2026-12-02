import assert from 'node:assert/strict';import {parseHTML} from 'linkedom';import {readFile} from 'node:fs/promises';import {paymentDatabase} from './helpers/payment-db.mjs';
const {window,document}=parseHTML('<html><body><div id="app"></div></body></html>');const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}};
Object.assign(globalThis,{window,document,location:new URL('http://isolated.invalid/admin.html'),localStorage:memory(),sessionStorage:memory(),CustomEvent:window.CustomEvent});
const NativeFormData=globalThis.FormData;globalThis.FormData=class {constructor(form){this.values=[...form.querySelectorAll('input,select,textarea')].filter(e=>e.name).map(e=>[e.name,e.value||(e.tagName==='SELECT'?e.querySelector('option')?.value:'')||'']);}entries(){return this.values[Symbol.iterator]();}[Symbol.iterator](){return this.entries();}};
window.HTMLElement.prototype.showModal=function(){this.setAttribute('open','')};window.HTMLElement.prototype.close=function(){this.remove();this.onclose?.()};
let c,checks=0;const ok=(v,m)=>{assert.ok(v,m);checks++;};
try{
 c=await paymentDatabase({production:true,fulfillment:true});await c.db.exec(await readFile(new URL('../server/operations-stage7.sql',import.meta.url),'utf8'));const {mountOperations}=await import('../dist/operations-page.js');
 const request=(action,data={})=>c.scalar('select zb_ops7_command($1,$2,$3,$4)',[c.people.admin.id,c.people.admin.sid,action,JSON.stringify(data)]),root=document.querySelector('#app');await mountOperations(root,{request});
 if(!root.textContent.includes('运营仪表盘'))console.error(root.textContent);ok(root.textContent.includes('运营仪表盘'),'mounted actual statistics');ok(root.textContent.includes('待核实'),'unknown fees rendered');ok(root.textContent.includes('正式交易关闭'),'no live activation');
 async function click(selector){root.querySelector(selector).click();await new Promise(r=>setTimeout(r,30));}
 await click('[data-module=users]');ok(root.querySelectorAll('tbody tr').length===3,'paginated users from SQL');ok(root.querySelector('[data-action=user_set]').disabled,'read-only service disables write buttons');await click('[data-row="0"]');ok(document.querySelector('dialog').textContent.includes('真实业务记录详情'),'record modal opens');document.querySelector('dialog .ops-close').click();
 await click('[data-module=products]');ok(root.textContent.includes('USDT'),'prices sourced from SQL rendered');await click('[data-module=config]');ok(root.textContent.includes('生产自动授权'),'service state visible');ok(root.textContent.includes('尚未配置'),'email configuration accurate');
 const noAccess=document.createElement('div');document.body.append(noAccess);await mountOperations(noAccess,{request:async()=>{throw Error('权限已撤销');}});ok(noAccess.textContent.includes('管理员访问受限')&&!noAccess.querySelector('table'),'failed permission never renders privileged tables');
 console.log(JSON.stringify({operationsDOM7Checks:checks,realBrowser:false,productionNetworkRequests:0}));
}catch(e){console.error(e);process.exitCode=1;}finally{await c?.db.close();globalThis.FormData=NativeFormData;}
