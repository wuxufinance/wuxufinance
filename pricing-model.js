const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function usdtPrice(value){
 if(typeof value!=='string'||!/^\d{1,18}$/.test(value))throw Error('价格数据格式无效');
 const n=BigInt(value),fraction=(n%1000000n).toString().padStart(6,'0').replace(/0+$/,'');
 return (n/1000000n).toString()+(fraction?'.'+fraction:'')+' USDT';
}
export function validatePricingCatalog(c){
 if(!c||c.version!==1||c.stage!==1||c.currency!=='USDT'||c.amount_scale!==6||typeof c.checkout_enabled!=='boolean'||!Array.isArray(c.series)||!Array.isArray(c.lessons)||!Array.isArray(c.products))throw Error('价格目录格式无效');
 const ids=new Set(),skus=new Set();
 for(const s of c.series){if(ids.has(s.id)||!Number.isInteger(s.planned_lessons)||!Number.isInteger(s.published_lessons)||s.published_lessons<0||typeof s.enabled!=='boolean'||typeof s.purchasable!=='boolean')throw Error('课程价格目录无效');ids.add(s.id);usdtPrice(s.lesson_price_atomic);usdtPrice(s.series_price_atomic);}
 for(const p of c.products){if(skus.has(p.sku)||p.currency!=='USDT'||p.amount_scale!==6||typeof p.checkout_enabled!=='boolean'||!['lesson','series','monthly_membership'].includes(p.type))throw Error('商品目录无效');skus.add(p.sku);usdtPrice(p.price_atomic);}
 for(const l of c.lessons){if(!ids.has(l.series_id)||l.published!==true||typeof l.purchasable!=='boolean'||!Number.isInteger(l.course_id)||!['free','preview','paid'].includes(l.pricing_class))throw Error('讲次价格无效');if(l.price_atomic!==null)usdtPrice(l.price_atomic);}
 if(!c.membership||c.membership.days!==30||c.membership.currency!=='USDT'||typeof c.membership.purchasable!=='boolean')throw Error('月度会员数据无效');
 usdtPrice(c.membership.price_atomic);return c;
}
const closed='<p class="pricing-scope-note">当前仅展示正式定价，购买服务尚未开放。免费及试听标识是定价属性；现有课程访问、账号权限和学习记录保持不变。</p>';
const unavailable='<button class="btn" type="button" disabled aria-disabled="true">购买服务尚未开放</button>';
const seriesTitle=s=>esc(s.name)+(s.flagship?' <span class="price-badge flagship">旗舰核心课程</span>':'');
export function renderPricing(c,kind='catalog',id=''){
 validatePricingCatalog(c);
 const closedNotice=c.checkout_enabled?'<p>购买已开放，请登录核对商品、权益与订单后选择支付网络。</p>':closed;
 const checkoutButton=c.checkout_enabled?'<a class="btn" href="/wuxufinance/purchase/?sku=membership%3Asite-monthly">购买30天月度会员</a>':unavailable;
 if(kind==='lesson'){
  const l=c.lessons.find(l=>l.course_id===Number(id));if(!l)return '';
  if(l.pricing_class==='paid'&&l.price_atomic===null)return '<h2>本讲定价</h2><p>正式价格暂不可用，暂不提供单讲选择。</p>';
  const s=c.series.find(s=>s.id===l.series_id),label=l.pricing_class==='free'?'永久免费':l.pricing_class==='preview'?'永久免费试听':'单讲正式价格';
  return '<h2>本讲定价</h2><p class="price-line"><span class="price-badge">'+label+'</span> <strong>'+usdtPrice(l.price_atomic||'0')+'</strong></p><p>所属整套课程：'+usdtPrice(s.series_price_atomic)+'；规划'+s.planned_lessons+'讲，已发布'+s.published_lessons+'讲。</p>'+closedNotice+'<a href="/wuxufinance/pricing/">查看课程与月度会员正式价格</a>';
 }
 if(kind==='series'){
  const s=c.series.find(s=>s.id===id);if(!s)return '';
  return '<h2>'+ (s.flagship?'旗舰课程正式价格':'课程正式价格')+'</h2><p class="price-line">'+(s.is_free?'<span class="price-badge">40讲永久免费</span>':'单讲 '+usdtPrice(s.lesson_price_atomic)+' · 第一讲永久免费试听')+'</p><p>整套：<strong>'+usdtPrice(s.series_price_atomic)+'</strong>；规划'+s.planned_lessons+'讲，已发布'+s.published_lessons+'讲。</p>'+closedNotice+'<a href="/wuxufinance/pricing/">查看完整定价目录</a>';
 }
 const m=c.membership;
 return '<p class="pricing-scroll-hint small">手机上可左右滑动表格查看全部价格。</p><div class="table-scroll"><table class="pricing-table"><caption>正式课程价格，统一使用USDT计价</caption><thead><tr><th scope="col">课程</th><th scope="col">规划／已发布</th><th scope="col">单讲正式价</th><th scope="col">整套正式价</th><th scope="col">免费规则</th></tr></thead><tbody>'+c.series.map(s=>'<tr'+(s.flagship?' class="pricing-flagship"':'')+'><th scope="row">'+seriesTitle(s)+'</th><td>'+s.planned_lessons+'讲／'+s.published_lessons+'讲</td><td>'+ (s.is_free?'免费':usdtPrice(s.lesson_price_atomic))+'</td><td>'+ (s.is_free?'免费':usdtPrice(s.series_price_atomic))+'</td><td>'+ (s.is_free?'全部40讲永久免费':'第一讲永久免费试听')+'</td></tr>').join('')+'</tbody></table></div><article class="price-membership"><span class="eyebrow">MONTHLY MEMBERSHIP</span><h3>'+esc(m.name)+'</h3><p class="price-line"><strong>'+usdtPrice(m.price_atomic)+'</strong> · 有效期'+m.days+'天</p><p>仅设置这一种月度会员商品；有效期30天，主动续费，不自动扣款。独立课程长期权益不受会员到期影响。</p>'+'<a href="/wuxufinance/membership/">查看月度会员权益</a>'+checkoutButton+'</article>'+closedNotice+'<p class="small">单讲、整套和月度会员独立定价。不设置上线优惠、早鸟、优惠券、折扣、补差价升级、历史消费抵扣或费用转换。未发布讲次没有可购买的单讲商品。</p>';
}
