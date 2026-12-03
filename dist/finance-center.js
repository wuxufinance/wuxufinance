// Retired legacy settlement UI. No requests, stored balance, invoices or renewal actions.
export const PAYMENT_POLICY_VERSION='2026-12-03-purchase-v2';
export const refundNotice=()=>'<section class="payment-notice"><h2>退款与消费者权利</h2><p>链上转账不可逆不排除法定退款及其他消费者权利。请在本人订单详情提交退款或异常款项核对申请；实际资金退款须经人工核验，申请不代表已经退回。</p><a href="/wuxufinance/payment-policy/">查看支付与退款政策</a></section>';
export function financeHTML(){return '<section class="white-card"><h2>旧结算模块已停用</h2><p>不提供充值、余额购买或自动扣款。既有历史记录保留，不转换为新的商业购买权益。</p><p>课程购买及30天月度会员请使用正式USDT订单界面，实际状态以服务端为准。</p><div class="actions"><a class="button secondary" href="/wuxufinance/orders/">我的订单</a><a class="button secondary" href="/wuxufinance/membership/">月度会员</a></div></section>'+refundNotice();}
export async function mountFinanceCenter(panel){if(panel)panel.innerHTML=financeHTML();}
