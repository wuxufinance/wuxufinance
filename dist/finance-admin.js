// Archived settlement data only. New sales use the USDT catalog and stage4+ services.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export async function mountFinanceAdmin(root,{api}){
 const panel=root.querySelector('#finance-admin');if(!panel)return;
 panel.innerHTML='<section class="white-card"><h2>旧结算模块已停用</h2><p>余额充值、余额购买、自动扣款、旧报价和非USDT商品配置不再开放。历史记录保留，不转换为新的商业购买权益。</p><p>正式下单、收款和会员续费继续关闭。</p><a href="/wuxufinance/pricing/">查看后台正式USDT课程价格</a><div data-legacy-history role="status">正在读取管理员可见的历史记录…</div></section>';
 const target=panel.querySelector('[data-legacy-history]');
 try{const result=await api('finance_admin');if(!panel.isConnected)return;target.innerHTML='<p>旧链上核对记录：'+Number(result.totals?.settlements||0)+' 条。以下仅为历史付款单，不代表当前课程正式订单或销售收入。</p>'+(result.invoices?.length?'<div class="table-scroll"><table><thead><tr><th>旧付款单编号</th><th>网络</th><th>状态</th><th>时间</th></tr></thead><tbody>'+result.invoices.map(i=>'<tr><td>'+esc(i.invoice_no)+'</td><td>'+esc(i.network)+'</td><td>'+esc(i.state)+'</td><td>'+esc(i.created_at)+'</td></tr>').join('')+'</tbody></table></div>':'<p>暂无历史链上付款单。</p>');}catch{target.textContent='历史记录暂不可用。此异常不会改变课程权限或启用付款。';}
}
