import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseHTML} from 'linkedom';
import {validSKU,scopeCovers,membershipState,courseOwnership,selectionFor,courseProgress,entitlementCounts} from '../dist/commerce-model.js';
import {confirmationHTML,myCoursesHTML,membershipHTML,offersHTML} from '../dist/commerce-ui.js';
const catalog=JSON.parse(await readFile(new URL('../content/pricing-catalog.json',import.meta.url),'utf8'));
// Stage 3 renderer assertions intentionally exercise closed checkout, independent of production switches.
catalog.checkout_enabled=false;
let checks=0;const ok=(v,m)=>{assert.ok(v,m);checks++;};
const empty={server_time:'2026-11-30T12:00:00Z',entitlements:[]},course={id:1002,series:'personal-wealth',lesson:2,title:'Synthetic course',revision:1,section_count:2,question_count:1,sections:[{id:'a'},{id:'b'}],access:{full:true,class:'paid',reason:'entitlement'}};
const grant=(scope,extra={})=>({id:crypto.randomUUID(),scope,source:'manual',access_kind:'lesson',active:true,starts_at:'2026-11-01T12:00:00Z',expires_at:null,revoked_at:null,...extra});
const single=grant({type:'course',course_ids:[1002],series_ids:[],snapshot_ids:[1002],include_future:false});
const series=grant({type:'series',course_ids:[],series_ids:['personal-wealth'],snapshot_ids:[1001,1002],include_future:true},{access_kind:'series'});
const member=grant({type:'all',course_ids:[],series_ids:[],snapshot_ids:[],include_future:true},{access_kind:'membership',starts_at:'2026-11-29T12:00:00Z',expires_at:'2026-12-29T12:00:00Z',remaining_seconds:29*86400});
for(const sku of catalog.products.map(p=>p.sku))ok(validSKU(sku),'known SKU');
for(const bad of ['https://evil.invalid','//evil.invalid','series:foundations','lesson:0','lesson:1/../../admin','membership:annual'])ok(!validSKU(bad),'invalid SKU');
ok(membershipState(empty).status==='none','non-member');
const oldNow=Date.now;Date.now=()=>0;try{const m=membershipState({...empty,entitlements:[member]});ok(m.status==='active'&&m.days===29,'membership depends on server remaining seconds');}finally{Date.now=oldNow;}
const expired={...member,active:false,starts_at:'2026-10-01T00:00:00Z',expires_at:'2026-10-31T00:00:00Z',remaining_seconds:0};
ok(membershipState({...empty,entitlements:[expired]}).status==='expired','expired membership');
ok(courseOwnership({...empty,entitlements:[member]},course).owned===false,'member may select independent ownership');
ok(courseOwnership({...empty,entitlements:[expired,single]},course).owned,'independent course survives membership expiry');
ok(!scopeCovers(series.scope,{...course,id:1031,lesson:31}),'series stops at planned lesson 30');
ok(!scopeCovers(single.scope,{...course,id:1003,lesson:3}),'single cannot cover unrelated lecture');
let info=selectionFor(catalog,'lesson:1002',{...empty,entitlements:[single]});ok(info.owned,'single ownership blocks duplicate');
info=selectionFor(catalog,'lesson:1002',{...empty,entitlements:[series]});ok(info.owned,'series blocks contained single');
const internal={...series,source:'internal',access_kind:'internal'};ok(selectionFor(catalog,'series:personal-wealth',{...empty,entitlements:[internal]}).owned,'long internal scope blocks duplicate');
info=selectionFor(catalog,'series:personal-wealth',{...empty,entitlements:[single]});ok(info.partial&&!info.owned&&info.p.price_atomic==='399000000','partial single has no price deduction');
const retired=structuredClone(catalog);retired.products.find(p=>p.sku==='lesson:1002').enabled=false;assert.throws(()=>selectionFor(retired,'lesson:1002',empty),/停用/);checks++;
const unpublished=structuredClone(catalog);unpublished.lessons.find(l=>l.course_id===1002).published=false;assert.throws(()=>selectionFor(unpublished,'lesson:1002',empty),/尚未发布/);checks++;
const free=structuredClone(catalog);free.lessons.find(l=>l.course_id===1002).pricing_class='preview';assert.throws(()=>selectionFor(free,'lesson:1002',empty),/无需购买/);checks++;
const badPrice=structuredClone(catalog);badPrice.products[0].price_atomic=null;assert.throws(()=>selectionFor(badPrice,badPrice.products[0].sku,empty),/价格/);checks++;
for(const sku of ['lesson:1002','series:personal-wealth','membership:site-monthly']){const html=confirmationHTML(catalog,sku,empty),{document}=parseHTML(html);ok(document.querySelectorAll('button[disabled]').length===1,'payment always disabled');ok(html.includes('暂不接受实际付款'),'closed statement');ok(!document.querySelector('canvas,img,input,form'),'no address, QR or payment form');}
const sources={...empty,entitlements:[single,series,member,internal]},cards=myCoursesHTML([course,course],sources,{courses:{}}),{document}=parseHTML(cards);ok(document.querySelectorAll('[data-commerce-course-tags]').length===1,'overlapping sources deduplicate cards');ok(cards.includes('内部免费授权')&&cards.includes('暂无学习记录'),'truthful origins and empty progress');
ok(entitlementCounts(sources).internal===1&&entitlementCounts(sources).lesson===1,'internal is separate from independent long rights');
ok(!courseProgress(course,{courses:{}}).known,'no fabricated progress');
ok(courseProgress(course,{courses:{1002:{read:['a','b'],best:1,attempts:1,courseRevision:1}}}).complete,'server record completion');
ok(!courseProgress(course,{courses:{1002:{read:['a','b'],best:1,attempts:1,courseRevision:0}}}).complete,'old-version score not current completion');
ok(!offersHTML(catalog,'series','foundations',null),'free course has no purchase offers');
ok(!offersHTML(catalog,'lesson',1001,null),'free preview has no purchase offers');
ok(!offersHTML(catalog,'lesson',1002,{summary:{...empty,entitlements:[series]},profile:{role:'student'}}).includes('查看单讲购买信息'),'no duplicate single offer');
ok(membershipHTML(catalog,{...empty,entitlements:[expired,single]}).includes('独立单讲'),'expired membership retains independent explanation');
const privatePage=await readFile(new URL('../dist/purchase/index.html',import.meta.url),'utf8'),sitemap=await readFile(new URL('../dist/sitemap.xml',import.meta.url),'utf8');ok(privatePage.includes('noindex,nofollow')&&!sitemap.includes('/purchase/'),'private confirmation excluded from index and sitemap');
for(const f of ['commerce-model.js','commerce-data.js','commerce-ui.js','commerce-page.js']){const s=await readFile(new URL('../dist/'+f,import.meta.url),'utf8');ok(!/api\(['"](?:order_create|grant|internal_set|invoice_create|topup_create|member_renew)/.test(s),'commerce display has no mutation actions');}
console.log(JSON.stringify({stage3Checks:checks,ordersCreated:0,paymentActions:0,productionFixtures:false}));
