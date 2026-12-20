import {orderRequest,paymentRequest} from './access-client.js?v=20261206-opt1';
import {rememberLearningTarget} from './auth-ui.js?v=20261206-opt1';
import {api,platform} from './platform.js?v=20261206-opt1';
import {orderListHTML,orderDetailHTML,remainingClock,escapeOrder as esc,orderPolicy} from './order-model.js?v=20261206-opt1';
const base=new URL('./',import.meta.url);
export async function mountOrders(root,{detail=false,admin=false,request=orderRequest,identify=()=>api('status')}={}){
 if(!root)return;
 root.innerHTML='<p role="status">正在读取订单与账户状态…</p>';
 let timer;const number=new URLSearchParams(location.search).get('number');
 async function load(status='all',offset=0,force=false){
  clearInterval(timer);
  const filters=admin?Object.fromEntries(new FormData(root.querySelector('form')).entries()):{};
  if(detail){
   if(!/^WX-[A-F0-9]{24}$/.test(number||''))throw Error('订单编号无效，请从我的订单进入。');
   const result=await request('get',{number});root.innerHTML=orderDetailHTML(result.order,{payments_enabled:result.payments_enabled===true});
   if(result.payments_enabled){
    const form=document.createElement('form');form.className='auth-form';form.innerHTML='<h3>退款及异常款项核对</h3><p>只有已核实到账的款项才可进入退款审核。</p><label>说明申请原因<textarea name="reason" minlength="3" maxlength="1000" required></textarea></label><button class="btn button secondary" type="submit">提交退款审核申请</button><p role="status"></p><p>提交申请不代表已退款，不会直接撤销课程权益。实际退款须人工审核、验证退款网络及地址后执行。</p>';root.append(form);
    form.addEventListener('submit',async e=>{e.preventDefault();const b=form.querySelector('button');b.disabled=true;try{await paymentRequest('refund_request',{number,reason:form.elements.reason.value});form.querySelector('[role="status"]').textContent='申请已记录，等待人工审核；资金尚未退回。';}catch(err){form.querySelector('[role="status"]').textContent=err.code==='PAYMENT_NOT_FOUND'?'当前尚无已核实到账款项，请先查询到账状态。':err.message;b.disabled=false;}});
   }
   const el=root.querySelector('[data-order-countdown]');
   if(el){const seconds=remainingClock(result.order.remaining_seconds),tick=()=>{if(!root.isConnected){clearInterval(timer);return;}const n=seconds();el.textContent=Math.floor(n/60)+'分'+String(n%60).padStart(2,'0')+'秒';if(n===0){clearInterval(timer);const b=root.querySelector('[data-order-cancel]');if(b)b.disabled=true;el.textContent='有效期已到，正在向服务端核验…';load().catch(showError);}};tick();if(seconds()>0)timer=setInterval(tick,1000);}
   root.querySelector('[data-order-cancel]')?.addEventListener('click',async e=>{e.target.disabled=true;try{await request('cancel',{number});await load();}catch(err){showError(err);e.target.disabled=false;}});return;
  }
  const data=await request(admin?'admin_list':'list',{status,offset,...filters},force);
  const html='<p>'+(!data.creation_enabled?'订单创建尚未开放。':data.payments_enabled?'订单创建与USDT付款已开放。':'订单创建已由服务端开放；当前付款仍关闭。')+'</p>'+(data.payments_enabled?'<p>订单不代表到账，请在对应订单中选择网络并核对付款信息。</p>':orderPolicy)+'<label>订单状态 <select data-order-filter>'+[['all','全部订单'],['pending','待支付'],['cancelled','已取消'],['expired','已过期'],['payment_received','付款已核验'],['completed','购买与授权已完成'],['refunded','已退款'],['payment_review','待核对']].map(([v,t])=>'<option value="'+v+'" '+(status===v?'selected':'')+'>'+t+'</option>').join('')+'</select></label><div data-order-list>'+orderListHTML(data.orders)+'</div><div class="actions">'+(offset>0?'<button class="btn button secondary" data-page="'+Math.max(0,offset-50)+'">上一页</button>':'')+(data.orders.length===50?'<button class="btn button secondary" data-page="'+(offset+50)+'">下一页</button>':'')+'</div><p role="alert" data-order-error></p>';
  if(admin){root.querySelector('[data-admin-order-results]').innerHTML=html;for(const [i,a]of [...root.querySelectorAll('[data-order-list] a')].entries())a.addEventListener('click',e=>{e.preventDefault();adminDetail(data.orders[i].number).catch(showError);});}
  else root.innerHTML=html;
  if(!admin){const refresh=document.createElement('button');refresh.className='btn button secondary';refresh.textContent='刷新订单';refresh.addEventListener('click',()=>{refresh.disabled=true;load(status,offset,true).catch(showError).finally(()=>refresh.disabled=false);});root.prepend(refresh);}
  root.querySelector('[data-order-filter]').addEventListener('change',e=>load(e.target.value).catch(showError));
  root.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>load(status,Number(b.dataset.page)).catch(showError)));
 }
 function showError(e){const target=root.querySelector('[data-order-error]');if(target)target.textContent=e.message;else root.innerHTML='<p role="alert">'+esc(e.message)+'</p><a href="/wuxufinance/orders/">返回我的订单重试</a>';}
 async function adminDetail(n){
  const r=await request('admin_get',{number:n}),target=root.querySelector('[data-admin-order-detail]');target.innerHTML=orderDetailHTML(r.order)+'<h3>状态记录</h3><ul>'+r.events.map(e=>'<li>'+esc(e.created_at)+' · '+esc(e.old_status||'新建')+' → '+esc(e.new_status)+' · '+esc(e.source)+' · '+esc(e.reason)+'</li>').join('')+'</ul>';
  const button=target.querySelector('[data-order-cancel]');if(button){button.textContent='按原因取消待支付订单';const label=document.createElement('label');label.textContent='取消原因（3至300字）';const input=document.createElement('input');input.minLength=3;input.maxLength=300;label.append(input);button.before(label);button.addEventListener('click',async()=>{button.disabled=true;try{await request('admin_cancel',{number:n,reason:input.value});await adminDetail(n);await load();}catch(e){target.querySelector('[data-order-error]').textContent=e.message;button.disabled=false;}});}
 }
 try{
  if(admin){root.innerHTML='<h2>订单查询与异常取消</h2><p>仅查询或取消待支付订单，不提供确认付款、退款或授权操作。</p><form class="admin-query-form"><label>订单编号<input name="number" maxlength="27" placeholder="WX-…"></label><label>用户ID<input name="user_id" maxlength="36"></label><button class="btn button secondary">查询订单</button></form><section data-admin-order-results></section><section data-admin-order-detail></section>';root.querySelector('form').addEventListener('submit',e=>{e.preventDefault();load().catch(showError);});const original=request;request=(action,data)=>original(action,Object.fromEntries(Object.entries(data).filter(([,v])=>v!=='')));await load();return;}
  if(!platform.sessionAvailable){rememberLearningTarget('#/account/orders');sessionStorage.setItem('wuxu-order-return',detail&&/^WX-[A-F0-9]{24}$/.test(number||'')?number:'list');root.innerHTML='<h2>请先登录查看自己的订单</h2><p>订单信息仅对所属账户开放。</p><a class="btn button secondary" href="'+new URL('./learn/?return=orders#/auth/login',base).href+'">登录并返回我的订单</a>';return;}
  await identify();await load();
 }catch(e){showError(e);}
}
const root=document.querySelector('[data-order-center]');if(root)await mountOrders(root,{detail:root.dataset.orderCenter==='detail'});
