import {usdtPrice} from './pricing-model.js?v=20261203-live8';
import {escapeOrder as esc,orderDate,remainingClock} from './order-model.js?v=20261203-live8';
export {remainingClock};
export const paymentState=s=>({creating:'正在分配支付请求',pending:'待支付',confirming:'支付确认中',confirmed:'支付已核验，等待课程授权',insufficient:'支付不足，等待核对',overpaid:'超额支付，等待核对',exception:'支付异常，等待核对',expired:'支付请求已过期',cancelled:'支付请求已取消',superseded:'已切换支付网络，保留原请求记录'}[s]||'状态待核实');
export const paymentWarning='<p class="notice">仅支持当前所选的USDT网络，务必核对地址与准确金额。发送端网络手续费由付款人承担；请确保实际转账金额满足应付金额。错误网络、币种或地址的转账可能无法追回。链上提交成功不等于商户已确认到账，确认时间取决于网络状态。超时到账进入异常核对，不自动恢复订单；这些说明不排除依法享有的消费者与退款权益。</p>';
export const paymentClosed='<div class="notice"><strong>支付服务尚未开放，暂不接受实际付款。</strong><p>正式商户及网络配置尚未通过验收。当前不提供收款地址或二维码；订单和支付记录不会自动开通课程或会员。</p></div><button class="btn primary" disabled>支付服务尚未开放</button>';
export function livePaymentConfiguration(cfg){return cfg?.deployment_environment==='production'&&cfg?.mode==='live'&&cfg?.live_payments===true&&cfg?.creation_enabled===true;}
export function paymentQRPayload(p,cfg){
 if(livePaymentConfiguration(cfg)&&p?.environment==='live'&&['TRC20','ERC20'].includes(p.network)){
  const valid=p.network==='ERC20'?/^0x[a-f0-9]{40}$/i.test(p.address||''):/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(p.address||'');
  if(!valid||p.state!=='pending'||p.payment_detected||Number(p.remaining_seconds)<=0)throw Error('此请求当前不能继续付款。');
  usdtPrice(p.amount_atomic);return p.address;
 }

 if(cfg?.deployment_environment!=='isolated_test'||cfg?.mode!=='isolated_test'||p?.environment!=='isolated_test'||!['TRC20','ERC20'].includes(p.network)||!/^TEST_ONLY_(TRC20|ERC20)_[a-f0-9-]{36}$/.test(p.address||'')||!p.address.startsWith('TEST_ONLY_'+p.network+'_'))throw Error('当前环境不允许生成支付二维码。');
 usdtPrice(p.amount_atomic);return 'WUXU_TEST_ONLY|'+p.network+'|'+p.address+'|'+p.amount_atomic;
}
export function paymentHTML(p,cfg){
 if(livePaymentConfiguration(cfg)&&p?.environment==='live'){
  const payable=!!p.address&&p.state==='pending'&&!p.payment_detected&&Number(p.remaining_seconds)>0;
  const qr=payable?paymentQRPayload(p,cfg):null;
  return '<h2>USDT付款信息</h2><p>'+esc(paymentState(p.state))+'</p><dl class="order-facts">'+[['订单编号',p.order_number],['商品',p.product_name],['应付金额',usdtPrice(p.amount_atomic)],['已核验链上金额',usdtPrice(p.confirmed_atomic)],['网络',p.network==='TRC20'?'USDT-TRC20（TRON主网）':'USDT-ERC20（Ethereum主网）'],['到期时间',orderDate(p.expires_at)]].map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>'+(qr?'<p>本订单收款地址：<code class="payment-address">'+esc(p.address)+'</code></p><div class="payment-qr" data-payment-qr></div><p>二维码仅包含地址；请在钱包中手动选择本页指定USDT网络并填写准确金额。</p><div class="actions"><button class="btn" data-payment-copy="address">复制收款地址</button><button class="btn" data-payment-copy="amount">复制应付金额</button></div>':'<p>'+esc(p.reason==='PROVIDER_AMOUNT_MISMATCH'?'服务商返回金额与订单不一致，正在核对费用和报价，请勿转账。':p.state==='creating'?'付款信息尚未分配成功，请重新获取。':'当前请求不能继续付款，请核对状态。')+'</p>')+'<p>剩余有效时间：<span data-payment-time>以服务端为准</span>。原订单有效期不会因切换网络而延长。</p>'+paymentWarning+'<button class="btn" data-payment-check>查询到账与授权状态</button><p role="status" data-payment-message></p>';
 }

 if(!p||cfg?.mode!=='isolated_test'||cfg?.deployment_environment!=='isolated_test'||p.environment!=='isolated_test')return paymentClosed;
 const payload=p.address?paymentQRPayload(p,cfg):null;
 return '<h2>隔离模拟支付 · 禁止实际转账</h2><p>'+esc(paymentState(p.state))+'</p><dl class="order-facts">'+[['订单编号',p.order_number],['商品',p.product_name],['商品类型',({lesson:'单讲课程',series:'整套课程',monthly_membership:'月度会员'})[p.product_kind]||'商品'],['应付金额',usdtPrice(p.amount_atomic)],['已核验链上金额（模拟）',usdtPrice(p.confirmed_atomic)],['网络',p.network==='TRC20'?'USDT-TRC20（推荐）':'USDT-ERC20'],['分配时间',orderDate(p.created_at)],['到期时间',orderDate(p.expires_at)]].map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+(payload?'<p>模拟地址（不可用于转账）：<code class="payment-address">'+esc(p.address)+'</code></p><div class="payment-qr" data-payment-qr></div><p>测试二维码不是钱包付款指令，内容包括网络、模拟地址和原子金额。未来钱包若不支持带金额二维码，仍须手动核对应付金额。</p><div class="actions"><button class="btn" data-payment-copy="address">复制模拟地址</button><button class="btn" data-payment-copy="amount">复制应付金额</button></div>':'<p>支付请求仍在分配或待核对，请勿重复创建。</p>')+'<p>剩余有效时间：<span data-payment-time>以服务端为准</span>。到期不会延长原订单的30分钟期限。</p><p>商户手续费与结算净额单独记录，不据结算净额减少误判用户支付不足。支付核验不代表课程授权完成。</p>'+paymentWarning+'<button class="btn" data-payment-check>向服务端重新核验</button><p role="status" data-payment-message></p>';
}
