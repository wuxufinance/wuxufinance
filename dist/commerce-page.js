import {mountProductPayment} from './payment-page.js?v=20261204-membership-ui2';
import {mountFulfillment} from './fulfillment-page.js?v=20261204-membership-ui2';
import {orderRequest} from './access-client.js?v=20261203-live8';
import {getLivePricing,getViewer,loginForPurchase} from './commerce-data.js?v=20261204-membership-ui2';
import {membershipHTML,membershipStatusHTML,confirmationHTML,offersHTML,paymentClosed} from './commerce-ui.js?v=20261204-membership-ui2';
import {escapeHTML as esc,validSKU,membershipState,scopeCovers,sourceLabel,selectionFor} from './commerce-model.js?v=20261203-live8';
const purchase=document.querySelector('[data-purchase-confirmation]'),member=document.querySelector('[data-membership-center]');
if(purchase)await mountProductPayment(purchase);
if(member){try{const catalog=await getLivePricing();let viewer;try{viewer=await getViewer();}catch(e){member.innerHTML=membershipHTML(catalog,null)+'<p role="alert">个人会员信息读取失败：'+esc(e.message)+'</p>';}
 if(viewer!==undefined||!member.querySelector('[role=alert]'))member.innerHTML=membershipHTML(catalog,viewer?.summary);if(viewer){document.querySelector('meta[name=robots]')?.setAttribute('content','noindex,nofollow');const history=document.createElement('div');member.append(history);await mountFulfillment(history,{kind:'membership'});}
}catch(e){member.innerHTML='<h2>会员数据暂不可用</h2><p role="alert">'+esc(e.message)+'</p><p>不使用默认价格继续确认。支付服务仍关闭。</p>';}}
const cards=[...document.querySelectorAll('[data-series-progress]')];
if(cards.length){try{const [catalog,viewer]=await Promise.all([getLivePricing(),getViewer()]);for(const n of cards){const id=n.dataset.seriesProgress,lessons=catalog.lessons.filter(l=>l.series_id===id),free=catalog.series.find(s=>s.id===id)?.is_free;if(!viewer){n.textContent='登录后查看实际学习进度与个人权益。';continue;}const records=lessons.filter(l=>{const r=viewer.state.courses?.[l.course_id];return r?.read?.length||r?.attempts;});const grants=viewer.summary.entitlements.filter(e=>e.active===true&&!e.revoked_at&&(e.scope.type==='all'||e.scope.series_ids?.includes(id)||lessons.some(l=>scopeCovers(e.scope,{id:l.course_id,series:id,lesson:l.lesson}))));n.textContent='学习记录：'+(records.length?'已记录'+records.length+'讲／已发布'+lessons.length+'讲；完成比例请查看我的课程。':'暂无该系列学习记录。')+' 当前权益：'+(free?'基础课程永久免费':grants.length?[...new Set(grants.map(sourceLabel))].join('、'):viewer.profile.role==='admin'?'管理员访问':'首讲免费试听；暂无其他授权');}}
 catch(e){for(const n of cards)n.textContent='个人权益或学习记录读取失败：'+e.message;}}
export async function mountCourseOffers(root,courseId){const targets=[...root.querySelectorAll('[data-course-offers]')];if(!targets.length)return;try{const [c,v]=await Promise.all([getLivePricing(true),getViewer(true)]);for(const t of targets)if(t.isConnected)t.innerHTML=offersHTML(c,'lesson',courseId,v);}catch(e){for(const t of targets)if(t.isConnected)t.textContent='价格或权限读取失败：'+e.message;}}

window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
