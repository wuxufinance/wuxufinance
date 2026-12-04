import {usdtPrice} from './pricing-model.js?v=20261203-live8';
export const escapeOrder=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const esc=escapeOrder;
export const statusName=s=>({pending:'待支付',cancelled:'已取消',expired:'已过期',payment_received:'付款已核验，等待课程授权',payment_review:'付款或权益待复核',completed:'购买及授权已完成',refunded:'已退款并处理对应权益',rights_revoked:'对应购买权益已撤销'}[s]||'未知状态，请刷新');
const kindName=s=>({lesson:'单讲课程',series:'整套课程',monthly_membership:'全站月度会员'}[s]||'商品');
export const orderDate=v=>v?new Intl.DateTimeFormat('zh-CN',{dateStyle:'medium',timeStyle:'short'}).format(new Date(v)):'—';
export const orderLink=n=>new URL('./order/?number='+encodeURIComponent(n),import.meta.url).href;
export const orderPolicy='<p class="callout notice">支付服务尚未开放，暂不接受实际付款。创建订单不代表支付成功，也不会开通课程或会员权益。</p>';
export function remainingClock(seconds,clock=()=>performance.now()){
 const start=clock(),initial=Math.max(0,Number(seconds)||0);return ()=>Math.max(0,Math.floor(initial-(clock()-start)/1000));
}
export function orderListHTML(orders){
 if(!orders.length)return '<p class="empty-state">暂无符合条件的订单。尚无订单不影响你的免费课程或已有课程权益。</p>';
 return '<div class="cards">'+orders.map(o=>'<article class="card white-card"><span class="tag status-tag">'+esc(statusName(o.status))+'</span><h2>'+esc(o.snapshot.name)+'</h2><p>'+esc(kindName(o.snapshot.kind))+' · '+usdtPrice(o.amount_atomic)+'</p><p class="order-number">订单编号：'+esc(o.number)+'</p><p>创建：'+esc(orderDate(o.created_at))+'<br>到期：'+esc(orderDate(o.expires_at))+'</p><a class="btn button secondary" href="'+orderLink(o.number)+'">查看订单详情'+(o.can_cancel?'与取消选项':'')+'</a></article>').join('')+'</div>';
}
export function orderDetailHTML(o,{payments_enabled=false}={}){
 const s=o.snapshot;
 const rights=s.kind==='monthly_membership'?'未来支付确认并授权后获得30天全站月度会员。不自动扣款；有效期内续费在原到期时间增加30天，到期后购买从授权时计算30天。':s.kind==='series'?'未来支付确认并授权后获得指定课程规划范围内已发布及后续讲次、配套学习工具与学习文件的长期权益，仅覆盖指定课程。':'未来支付确认并授权后获得指定讲次及配套学习资料的长期权益，不包含整套或其他专业课程。';
 return '<h2>'+esc(s.name)+'</h2><p class="tag status-tag">'+esc(statusName(o.status))+'</p><dl class="order-facts">'+[['订单编号',o.number],['商品类型',kindName(s.kind)],['所属课程',s.series_name||'全站专业课程'],['关联讲次',s.course_id?'第'+String(s.lesson_number||s.course_id)+'讲 · '+s.lesson_title:'—'],['正式价格快照',usdtPrice(s.list_price_atomic)],['应付金额',usdtPrice(o.amount_atomic)],['创建时间',orderDate(o.created_at)],['到期时间',orderDate(o.expires_at)],['商品版本',s.product_revision],['购买条款版本',s.terms_version]].map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>'+(s.kind==='series'?'<p>规划'+esc(s.planned_lessons)+'讲，下单时已发布'+esc(s.published_lessons)+'讲。后续课程仍在更新，不承诺具体发布时间。</p>':'')+'<p>'+rights+'</p><p>长期指网站运营期间。单讲金额不抵扣整套价格，会员金额不抵扣独立课程价格。</p>'+(o.status==='pending'?'<p>剩余有效时间：<strong data-order-countdown>'+Math.max(0,Math.floor(Number(o.remaining_seconds)||0))+'秒</strong>（以服务端判断为准）</p>':'<p>'+esc(o.status==='completed'?'购买记录及对应授权已建立，可查看权益结果。':o.status==='refunded'||o.status==='rights_revoked'?'该订单对应权益已处理，其他合法权益不受影响。':o.status==='payment_review'?'付款或权益正在核对，请勿重复付款。':o.status==='payment_received'?'付款已核验，课程权限正在处理中，请勿重复付款。':o.status==='expired'?'订单已失效，不能重新激活。':'订单已取消，不能继续作为有效付款订单。')+'</p>')+'<div class="actions">'+(o.can_cancel?'<button class="btn button secondary" data-order-cancel>取消此待支付订单</button>':'')+(payments_enabled?'':'<button class="btn button primary" disabled>支付服务尚未开放</button>')+'<a class="btn button primary" href="/wuxufinance/payment/?number='+encodeURIComponent(o.number)+'">查看支付信息</a><a class="btn button secondary" href="/wuxufinance/result/?number='+encodeURIComponent(o.number)+'">查看购买与授权结果</a><a class="btn button secondary" href="/wuxufinance/orders/">我的订单</a></div>'+orderPolicy+'<p role="alert" data-order-error></p>';
}
