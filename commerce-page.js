import {getLivePricing,getViewer,loginForPurchase} from './commerce-data.js?v=20261130-stage3';
import {membershipHTML,membershipStatusHTML,confirmationHTML,offersHTML,paymentClosed} from './commerce-ui.js?v=20261130-stage3';
import {escapeHTML as esc,validSKU,membershipState,scopeCovers,sourceLabel} from './commerce-model.js?v=20261130-stage3';
const purchase=document.querySelector('[data-purchase-confirmation]'),member=document.querySelector('[data-membership-center]');
if(purchase){
 const sku=new URLSearchParams(location.search).get('sku');
 try{
  if(!validSKU(sku))throw Error('商品不存在，请从课程或会员页面重新选择。');
  purchase.innerHTML='<p>正在核验登录状态、后台价格及已有权益…</p>';
  const viewer=await getViewer(true);
  if(!viewer){purchase.innerHTML='<h2>请先登录核对个人权益</h2><p>登录成功后返回当前商品，不改变学习进度。</p><div class="actions"><a class="btn primary" href="'+loginForPurchase(sku)+'">登录并返回当前商品</a><a class="btn" href="'+loginForPurchase(sku,true)+'">注册账户</a></div>'+paymentClosed;}
  else{const catalog=await getLivePricing(true);purchase.innerHTML=confirmationHTML(catalog,sku,viewer.summary,viewer.profile);}
 }catch(e){purchase.innerHTML='<h2>暂不能确认该商品</h2><p role="alert">'+esc(e.message)+'</p><p>权限或价格读取失败时，不创建订单、不授予权益。请刷新页面重试。</p>'+(validSKU(sku)?'<a class="btn" href="'+loginForPurchase(sku)+'">重新登录并返回当前商品</a>':'')+'<a class="btn" href="/wuxufinance/courses/">返回课程中心</a>';}
}
if(member){try{const catalog=await getLivePricing();let viewer;try{viewer=await getViewer();}catch(e){member.innerHTML=membershipHTML(catalog,null)+'<p role="alert">个人会员信息读取失败：'+esc(e.message)+'</p>';}
 if(viewer!==undefined||!member.querySelector('[role=alert]'))member.innerHTML=membershipHTML(catalog,viewer?.summary);if(viewer)document.querySelector('meta[name=robots]')?.setAttribute('content','noindex,nofollow');
}catch(e){member.innerHTML='<h2>会员数据暂不可用</h2><p role="alert">'+esc(e.message)+'</p><p>不使用默认价格继续确认。支付服务仍关闭。</p>';}}
const cards=[...document.querySelectorAll('[data-series-progress]')];
if(cards.length){try{const [catalog,viewer]=await Promise.all([getLivePricing(),getViewer()]);for(const n of cards){const id=n.dataset.seriesProgress,lessons=catalog.lessons.filter(l=>l.series_id===id),free=catalog.series.find(s=>s.id===id)?.is_free;if(!viewer){n.textContent='登录后查看实际学习进度与个人权益。';continue;}const records=lessons.filter(l=>{const r=viewer.state.courses?.[l.course_id];return r?.read?.length||r?.attempts;});const grants=viewer.summary.entitlements.filter(e=>e.active===true&&!e.revoked_at&&(e.scope.type==='all'||e.scope.series_ids?.includes(id)||lessons.some(l=>scopeCovers(e.scope,{id:l.course_id,series:id,lesson:l.lesson}))));n.textContent='学习记录：'+(records.length?'已记录'+records.length+'讲／已发布'+lessons.length+'讲；完成比例请查看我的课程。':'暂无该系列学习记录。')+' 当前权益：'+(free?'基础课程永久免费':grants.length?[...new Set(grants.map(sourceLabel))].join('、'):viewer.profile.role==='admin'?'管理员访问':'首讲免费试听；暂无其他授权');}}
 catch(e){for(const n of cards)n.textContent='个人权益或学习记录读取失败：'+e.message;}}
export async function mountCourseOffers(root,courseId){const targets=[...root.querySelectorAll('[data-course-offers]')];if(!targets.length)return;try{const [c,v]=await Promise.all([getLivePricing(true),getViewer(true)]);for(const t of targets)if(t.isConnected)t.innerHTML=offersHTML(c,'lesson',courseId,v);}catch(e){for(const t of targets)if(t.isConnected)t.textContent='价格或权限读取失败：'+e.message;}}

window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
