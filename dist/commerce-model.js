import {usdtPrice} from './pricing-model.js?v=20261206-wealth03';
export const escapeHTML=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const longTerm='网站运营期间长期有效';
export const validSKU=s=>typeof s==='string'&&/^(?:lesson:[1-9]\d{0,5}|series:(?:fund-management|valuation-modeling|global-macro|personal-wealth)|membership:site-monthly)$/.test(s);
export function scopeCovers(scope,course){
 if(!scope)return false;
 const series=course.series||course.series_id||'foundations',lesson=course.lesson||course.id;
 if(scope.type==='series'&&series!=='foundations'&&(lesson<1||lesson>30))return false;
 return (scope.snapshot_ids||[]).includes(course.id||course.course_id)||scope.include_future===true&&(scope.type==='all'||(scope.course_ids||[]).includes(course.id||course.course_id)||(scope.series_ids||[]).includes(series));
}
export const sourceLabel=e=>e.access_kind==='membership'?'月度会员':e.source==='internal'?'内部免费授权':e.source==='purchase'?'独立购买权益':'管理员手动授权（非付款记录）';
export const matchingGrants=(summary,c)=>summary.entitlements.filter(e=>e.active===true&&!e.revoked_at&&scopeCovers(e.scope,c));
export function courseOwnership(summary,c){const all=matchingGrants(summary,c),long=all.filter(e=>!e.expires_at&&e.access_kind!=='membership');return {all,long,owned:long.length>0,member:all.some(e=>e.access_kind==='membership'),internal:all.some(e=>e.source==='internal'),series:long.some(e=>e.scope.type==='series'||e.scope.type==='all')};}
export function membershipState(summary){
 if(!summary||!Array.isArray(summary.entitlements)||!Number.isFinite(Date.parse(summary.server_time)))throw Error('会员信息读取失败。');
 const entries=summary.entitlements.filter(e=>e.access_kind==='membership').sort((a,b)=>Date.parse(b.expires_at)-Date.parse(a.expires_at)),live=entries.find(e=>e.active===true&&!e.revoked_at);
 if(live){let end=Date.parse(live.expires_at);for(const e of [...entries].sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at)))if(!e.revoked_at&&(e.active===true||e.purchase_valid===true||['manual','internal'].includes(e.source))&&Date.parse(e.starts_at)<=end&&Date.parse(e.expires_at)>end)end=Date.parse(e.expires_at);return {status:'active',label:'月度会员有效',start:live.starts_at,end:new Date(end).toISOString(),days:Math.ceil(Math.max(0,end-Date.parse(summary.server_time))/86400000)};}
 if(!entries.length)return {status:'none',label:'当前未开通月度会员'};
 const last=entries[0];return {status:last.revoked_at?'revoked':Date.parse(last.expires_at)<=Date.parse(summary.server_time)?'expired':'pending',label:last.revoked_at?'月度会员已失效':Date.parse(last.expires_at)<=Date.parse(summary.server_time)?'月度会员已到期':'月度会员尚未生效',start:last.starts_at,end:last.expires_at,days:0};
}
export function courseProgress(c,state){
 const r=state?.courses?.[c.id],sections=c.section_count??c.sections?.length??c.units?.length,questions=c.question_count??c.quiz?.length??c.questionCount;
 if(!r||!Number.isFinite(sections)||!Number.isFinite(questions)||!r.read?.length&&!r.attempts)return {known:false,pct:null,complete:false};
 const validIds=c.sections?.map(s=>s.id)||c.units?.map(s=>s.id),read=Math.min(sections,new Set((r.read||[]).filter(id=>!validIds||validIds.includes(id))).size),best=r.courseRevision!==undefined&&c.revision!==undefined&&r.courseRevision!==c.revision?0:Math.min(questions,Math.max(0,Number(r.best)||0)),total=sections+questions;
 return {known:true,pct:total?Math.round((read+best)/total*100):0,complete:sections>0&&read===sections&&best===questions};
}
export function selectionFor(catalog,sku,summary){
 if(!validSKU(sku))throw Error('商品不存在。');
 const p=catalog.products.find(p=>p.sku===sku);if(!p||p.enabled!==true)throw Error('商品不存在或已停用。');usdtPrice(p.price_atomic);
 let series=catalog.series.find(s=>s.id===p.series_id),lesson;
 if(p.type==='lesson'){
  lesson=catalog.lessons.find(l=>l.course_id===p.course_id);if(!lesson?.published)throw Error('课程尚未发布。');
  if(lesson.pricing_class!=='paid')throw Error('免费课程及试听无需购买。');
  const owned=courseOwnership(summary,{id:lesson.course_id,series:lesson.series_id,lesson:lesson.lesson});
  return {p,series,lesson,owned:owned.owned,ownership:owned,partial:false};
 }
 if(p.type==='series'){
  if(!series?.enabled||series.is_free)throw Error('课程商品不可用。');
  const owned=summary.entitlements.some(e=>e.active===true&&!e.revoked_at&&!e.expires_at&&e.access_kind!=='membership'&&e.scope.include_future===true&&(e.scope.type==='all'||e.scope.series_ids?.includes(series.id)));
  const partial=catalog.lessons.filter(l=>l.series_id===series.id).some(l=>courseOwnership(summary,{id:l.course_id,series:l.series_id,lesson:l.lesson}).long.some(e=>e.scope.type==='course'));
  return {p,series,owned,partial};
 }
 if(p.type!=='monthly_membership'||p.membership_days!==30)throw Error('会员商品数据异常。');
 return {p,owned:false,membership:membershipState(summary)};
}
export function entitlementCounts(summary){const active=summary.entitlements.filter(e=>e.active===true&&!e.revoked_at),independent=active.filter(e=>!e.expires_at&&e.source!=='internal'&&e.access_kind!=='membership');return {lesson:new Set(independent.filter(e=>e.scope.type==='course').flatMap(e=>e.scope.course_ids)).size,series:new Set(independent.filter(e=>e.scope.type==='series').flatMap(e=>e.scope.series_ids)).size,internal:active.filter(e=>e.source==='internal').length};}
