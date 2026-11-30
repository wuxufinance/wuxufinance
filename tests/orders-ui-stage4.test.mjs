import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseHTML} from 'linkedom';
import {remainingClock,orderListHTML,orderDetailHTML,statusName} from '../dist/order-model.js';
let checks=0;const ok=(v,m)=>{assert.ok(v,m);checks++;};
let monotonic=400;const seconds=remainingClock(1800,()=>monotonic);
const wall=Date.now;Date.now=()=>0;ok(seconds()===1800,'device clock cannot extend countdown');monotonic+=120000;ok(seconds()===1680,'monotonic elapsed time');Date.now=()=>1e16;ok(seconds()===1680,'device clock jump ignored');Date.now=wall;monotonic+=2000000;ok(seconds()===0,'never negative');
const o={number:'WX-ABCDEF123456ABCDEF123456',amount_atomic:'399000000',currency:'USDT',status:'pending',created_at:'2026-11-30T12:00:00Z',expires_at:'2026-11-30T12:30:00Z',can_cancel:true,snapshot:{name:'<img src=x onerror=alert(1)>专业课程',kind:'series',series_name:'专业基金经理与资产管理实战课程',list_price_atomic:'399000000',product_revision:1,terms_version:'test',planned_lessons:30,published_lessons:0}};
const doc=html=>parseHTML('<html><body>'+html+'</body></html>').document;
let d=doc(orderDetailHTML(o));ok(!d.querySelector('img'),'snapshot names escaped against stored XSS');ok(d.body.textContent.includes('399 USDT'),'snapshot exact amount shown');ok(d.querySelector('[data-order-cancel]'),'pending can cancel');ok([...d.querySelectorAll('button')].some(b=>b.hasAttribute('disabled')&&b.textContent.includes('支付服务尚未开放')),'final payment always disabled');
for(const status of ['cancelled','expired']){d=doc(orderDetailHTML({...o,status,can_cancel:false}));ok(!d.querySelector('[data-order-cancel]')&&!d.querySelector('[data-order-countdown]'),'terminal states no cancel or countdown '+status);}
ok(orderListHTML([]).includes('暂无符合条件的订单'),'real empty state');ok(!orderListHTML([]).includes('399'),'empty state invents no amount');
d=doc(orderListHTML([o]));ok(d.querySelector('a').href.includes('order/?number=WX-'),'private detail link');ok(statusName('paid').includes('未知'),'future payment state not represented as successful');
const pages=JSON.parse(await readFile(new URL('../content/generated-pages.json',import.meta.url),'utf8')),map=await readFile(new URL('../dist/sitemap.xml',import.meta.url),'utf8');
for(const path of ['orders/','order/']){ok(pages.find(p=>p.path===path)?.privatePage,'private generator flag '+path);const html=await readFile(new URL('../dist/'+path+'index.html',import.meta.url),'utf8');ok(html.includes('noindex,nofollow'),'private noindex '+path);ok(!map.includes('/wuxufinance/'+path),'excluded from sitemap '+path);}
const api=await readFile(new URL('../server/order-api.mjs',import.meta.url),'utf8');ok(api.includes('private, no-store'),'private server API cache control');
const migration=await readFile(new URL('../server/orders-stage4.sql',import.meta.url),'utf8');ok(!/insert into public\.zb_(entitlements|memberships|payment_events)/i.test(migration),'orders never authorize or pay');ok(migration.includes('"enabled":false')&&migration.includes('"payments_enabled":false'),'closed production defaults');
console.log(JSON.stringify({orderUIStage4Checks:checks}));
