import {accountReads,accountOwner} from './session-reads.js?v=20261206-opt1';
import {performanceSummary} from './performance.js?v=20261206-opt1';
import {mountFulfillment} from './fulfillment-page.js?v=20261206-opt1';
import {mountOrders} from './order-page.js?v=20261206-opt1';
import {accessRequest} from './access-client.js?v=20261206-opt1';
import {myCoursesHTML,wireCourseFilter,accountRightsHTML,membershipHTML} from './commerce-ui.js?v=20261206-opt1';
import {getLivePricing} from './commerce-data.js?v=20261206-opt1';
import {publicCourseUrl,seriesOf} from './course-series.js?v=20261206-opt1';
import {passwordField,wirePasswords,captchaHTML,bindCaptcha} from './auth-ui.js?v=20261206-opt1';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=v=>v?new Intl.DateTimeFormat('zh-CN',{dateStyle:'medium',timeStyle:'short'}).format(new Date(v)):'网站运营期间长期有效';
export const money=(n,currency)=>new Intl.NumberFormat('zh-CN',{style:'currency',currency}).format(Number(n)/100);
export const scopeLabel=s=>s.type==='all'?'全站课程':s.type==='series'?'课程系列':s.type==='bundle'?'课程包':'单讲课程';
export const futureLabel=s=>s.include_future?'包含所选范围内未来新增课程':'仅含授权建立时已发布的范围';
const sourceLabel=s=>s==='internal'?'免费授权':s==='purchase'?'购买授权':'课程手动授权';
export {accountCenterHTML,lockedCourseHTML} from './account-shell.js?v=20261206-opt1';
export function warmAccountSummary(platform){
 return accountReads.get(accountOwner(platform),'summary',()=>accessRequest('summary'),{ttl:15000});
}
export async function mountAccountCenter(root,{api,courses,progress,course,state={},platform}){
 const panel=root.querySelector('#account-center');if(!panel)return;
 const financeTab=location.hash.split('/')[2],activeTab=course?'courses':financeTab||'home',owner=accountOwner(platform);
 const current=()=>panel.isConnected&&accountOwner(platform)===owner;
 const live=()=>panel.querySelector('[data-account-live]')||panel;
 const summaryRead=(force=false)=>accountReads.get(owner,'summary',()=>accessRequest('summary'),{ttl:15000,force});
 const detailsRead=()=>accountReads.get(owner,'details',()=>api('account_details'));
 root.querySelector('[data-account-tab="'+activeTab+'"]')?.setAttribute('aria-current','page');
 try{
  if(financeTab==='orders'){await mountOrders(panel);return;}
  if(['purchases','notifications'].includes(financeTab)){await mountFulfillment(panel,{kind:financeTab});return;}
  if(financeTab==='wallet'){panel.innerHTML='<p>本阶段未开放余额、订单及付款记录功能。</p><a href="/wuxufinance/courses/">返回课程中心</a>';return;}
  if(activeTab==='home'){
   // Render the local learning overview before making any account request.
   const summary=await summaryRead();if(!current())return;
   const grants=summary.entitlements;
   const rights='<section class="white-card account-section"><h2>课程授权与有效期</h2>'+(grants.length?'<div class="account-cards">'+grants.map(e=>'<article class="entitlement-card"><span class="access-badge">'+(e.active===true&&!e.revoked_at?'已获得授权':e.revoked_at?'已撤销':'授权已到期或尚未生效')+'</span><h3>'+sourceLabel(e.source)+' · '+scopeLabel(e.scope)+'</h3><p>'+futureLabel(e.scope)+'</p><p>有效期限：'+date(e.expires_at)+'</p><p class="small">授权时覆盖 '+(e.scope.snapshot_ids||[]).length+' 讲已发布课程</p></article>').join('')+'</div>':'<p>暂无单独授权记录，免费课程仍可正常学习。</p>')+'</section>';
   live().innerHTML=accountRightsHTML(summary)+rights;return;
  }
  if(activeTab==='courses'){
   // Use the already authenticated catalog and live learning state. Explicit refresh still requests live data.
   const renderCourses=(catalog,summary)=>{panel.innerHTML=myCoursesHTML(catalog,summary,state);wireCourseFilter(panel);
    const refresh=document.createElement('button');refresh.className='button secondary';refresh.textContent='刷新服务端课程权益';
    refresh.onclick=async()=>{refresh.disabled=true;try{const [fresh,rights]=await Promise.all([accessRequest('catalog',{format:'metadata-v1'}),summaryRead(true)]);if(current())renderCourses(fresh.courses,rights);}catch(error){if(current()){refresh.disabled=false;const note=document.createElement('p');note.className='auth-error';note.textContent=error.message;panel.prepend(note);}}};panel.prepend(refresh);
   };
   const summary=await summaryRead();if(current())renderCourses(courses,summary);return;
  }
  if(activeTab==='memberships'){
   const [summary,catalog]=await Promise.all([summaryRead(true),getLivePricing(true)]);if(!current())return;
   panel.innerHTML=membershipHTML(catalog,summary)+accountRightsHTML(summary);const history=document.createElement('div');panel.append(history);await mountFulfillment(history,{kind:'membership'});return;
  }
  if(activeTab==='records'){
   const details=await detailsRead();if(!current())return;live().innerHTML='<section class="white-card account-section"><h2>历史测试记录</h2>'+(details.attempts.length?'<div class="table-scroll"><table><thead><tr><th>课程</th><th>成绩</th><th>课程版本</th><th>提交时间</th></tr></thead><tbody>'+details.attempts.map(a=>'<tr><td>'+esc(courses.find(c=>c.id===a.course_id)?.title||'课程 '+a.course_id)+'</td><td>'+a.score+' / '+a.total+' · '+(a.total?Math.round(a.score/a.total*100):0)+'分</td><td>'+a.course_revision+'</td><td>'+date(a.created_at)+'</td></tr>').join('')+'</tbody></table></div>':'<p>暂无测试记录。完成课程随堂测试后，成绩由服务器评分并保存。</p>')+'</section>';return;
  }
  const [details,summary]=await Promise.all([detailsRead(),summaryRead()]);if(!current())return;
  const me=details.profile,tab=activeTab;
  const settings='<section class="white-card account-section"><h2>我的账户</h2><dl class="account-profile"><dt>用户昵称</dt><dd>'+esc(me.display_name)+'</dd><dt>电子邮箱</dt><dd>'+esc(me.email)+' · '+(me.email_state==='verified'?'已验证':'未经验证')+'</dd><dt>用户ID</dt><dd><code>'+esc(me.id)+'</code></dd><dt>注册时间</dt><dd>'+date(me.created_at)+'</dd><dt>账户类型</dt><dd>'+(me.role==='admin'?'管理员':summary.internal_account?'内部授权账户':'普通账户')+'</dd><dt>账户状态</dt><dd>'+(me.status==='active'?'正常':'不可用')+'</dd></dl><p class="small muted">邮箱暂不验证，不能作为特殊授权或账户所有权的自动证明。</p><button class="button secondary" data-account-logout>退出登录</button></section><section class="white-card account-section"><h2>修改密码</h2><p>先验证当前密码。修改成功后所有旧会话失效，需要使用新密码重新登录。</p><form id="account-password" class="auth-form">'+passwordField('当前密码','current_password','current-password')+passwordField('新密码','password')+'<p class="small muted" data-password-strength>新密码至少12个字符。</p>'+passwordField('确认新密码','confirm_password')+captchaHTML()+'<p class="auth-error" role="alert"></p><button class="button primary" type="submit">验证并修改密码</button></form></section>';
  panel.innerHTML=settings+accountRightsHTML(summary);
  if(tab==='settings'){const diagnostics=document.createElement('details');diagnostics.className='white-card';diagnostics.innerHTML='<summary>查看本次页面加载诊断</summary><p>仅统计本次页面的耗时和失败次数，不记录账号、输入内容或搜索词，关闭页面后清除。</p><button class="button secondary" type="button">刷新诊断</button><pre></pre>';const refresh=()=>{diagnostics.querySelector('pre').textContent=Object.entries(performanceSummary()).filter(([,v])=>v.count).map(([name,v])=>({boot:'进入学习空间',render:'页面显示',course:'课程读取',labs:'工具加载',tool:'工具计算',account:'账户读取',search:'搜索',longtask:'界面繁忙'}[name]+'：'+v.count+'次，典型耗时'+v.p50+'毫秒，较慢耗时'+v.p95+'毫秒，失败'+v.failures+'次')).join('\n')||'暂无记录';};diagnostics.querySelector('button').onclick=refresh;diagnostics.addEventListener('toggle',refresh);panel.append(diagnostics);}
  const filter=panel.querySelector('#learning-filter');if(filter)filter.addEventListener('change',()=>panel.querySelectorAll('[data-learning-row]').forEach(row=>{row.hidden=filter.value!=='all'&&row.dataset[filter.value]!=='true';}));
  panel.querySelector('[data-account-logout]')?.addEventListener('click',()=>platform.logout());
  const form=panel.querySelector('#account-password');if(form){wirePasswords(form);const challenge=bindCaptcha(form,api,'password');form.addEventListener('submit',async e=>{e.preventDefault();const button=form.querySelector('button[type=submit]'),error=form.querySelector('[role=alert]');button.disabled=true;error.textContent='';try{if(form.password.value!==form.confirm_password.value)throw Error('两次新密码输入不一致。');await platform.changePassword({current_password:form.current_password.value,password:form.password.value,confirm_password:form.confirm_password.value,...challenge.proof()});}catch(err){error.textContent=err.message;await challenge.refresh();button.disabled=false;}});}
 }catch(error){if(!current())return;const area=live();area.innerHTML='<p class="auth-error" role="alert">'+esc(error.message)+'</p>';const retry=document.createElement('button');retry.className='button secondary';retry.textContent='重试此区域';retry.onclick=()=>mountAccountCenter(root,{api,courses,progress,course,state,platform});area.append(retry);}
}
