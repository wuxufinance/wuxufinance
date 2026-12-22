import {publicCourseUrl} from './course-series.js?v=20261206-opt1';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Learning metrics and authorized catalog metadata are already available from the session.
export function learningOverviewHTML(courses,state,progress){
 const available=courses.filter(c=>c.access?.full===true&&!c.locked),started=courses.filter(c=>{const p=progress(c);return p.pct>0&&!p.complete;}).length,done=courses.filter(c=>progress(c).complete).length;
 const recent=available.find(c=>c.id===state.last&&(state.courses?.[c.id]?.read?.length||state.courses?.[c.id]?.attempts));
 return '<section class="account-summary-grid"><article class="white-card"><b>'+available.length+'</b><span>可学习课程（本次已核验）</span></article><article class="white-card"><b>'+started+'</b><span>正在学习</span></article><article class="white-card"><b>'+done+'</b><span>已完成讲数</span></article></section>'+(recent?'<section class="white-card account-section"><h2>继续上次学习</h2><p>'+esc(recent.title)+'</p><a class="button primary" href="#/course/'+recent.id+'/concepts">继续学习</a></section>':'');
}
export function bookmarksHTML(courses,state){
 const bookmarks=(state.bookmarks||[]).map(key=>{const [id,section]=key.split(':'),c=courses.find(c=>c.id===Number(id));if(!c)return '';return '<li><a href="#/course/'+c.id+'/'+(section==='all'?'overview':'concepts/'+encodeURIComponent(section))+'">'+esc(c.title)+(section!=='all'?' · '+esc(c.sections.find(s=>s.id===section)?.title||'知识单元'):'')+'</a></li>';}).join('');
 return '<section class="white-card account-section"><h2>课程与知识收藏</h2>'+(bookmarks?'<ul>'+bookmarks+'</ul>':'<p>暂无收藏。可在课程和知识单元中点击“加入复习”。</p>')+'</section>';
}
export function accountInitialHTML(tab,courses,state,progress){
 const pending='<div data-account-live role="status"><p class="muted small">正在同步最新账户信息…</p></div>';
 if(tab==='home')return learningOverviewHTML(courses,state,progress)+pending;
 if(tab==='records')return bookmarksHTML(courses,state)+pending;
 if(tab==='courses')return '<section class="white-card account-section"><h2>本次已核验的课程</h2><ul>'+courses.filter(c=>c.access?.full===true&&!c.locked).map(c=>'<li><a href="#/course/'+c.id+'/overview">'+esc(c.title)+'</a> · '+progress(c).pct+'%</li>').join('')+'</ul></section>'+pending;
 return pending;
}
export function accountCenterHTML(course,context){
 const active=course?'courses':context?.tab||'home',initial=context?accountInitialHTML(active,context.courses,context.state,context.progress):'<div data-account-live role="status"><p class="muted small">正在同步最新账户信息…</p></div>';

 return '<div class="page-eyebrow">YOUR LEARNING ACCOUNT<span>账户、课程与学习记录</span></div><div class="page-heading"><div><h1>'+(course?'课程授权情况':'我的学习中心')+'</h1><p>'+(course?esc(course.title):'课程权限、学习进度与账户设置。')+'</p></div></div><nav class="filter-tabs account-tabs" aria-label="个人中心"><a href="#/account" data-account-tab="home">学习概览</a><a href="#/account/courses" data-account-tab="courses">我的课程</a><a href="#/account/records" data-account-tab="records">测试与收藏</a><a href="#/account/memberships" data-account-tab="memberships">会员状态</a><a href="#/account/orders" data-account-tab="orders">我的订单</a><a href="#/account/purchases" data-account-tab="purchases">购买记录</a><a href="#/account/notifications" data-account-tab="notifications">站内通知</a><a href="#/account/settings" data-account-tab="settings">账户设置</a></nav><div id="account-center">'+initial+'</div>';
}
export function lockedCourseHTML(c){
 const reader=publicCourseUrl(c)+'#public-reading';
 return '<div class="page-eyebrow">COURSE ACCESS<span>课程介绍与权限</span></div><div class="page-heading"><div><h1>'+esc(c.title)+'</h1><p>'+esc(c.description)+'</p></div></div><section class="white-card access-summary"><h2>暂无完整课程学习权限</h2><p>完整正文、案例、测试及资料由后端按有效授权提供；可先阅读公开介绍、目录及已开放的试听。</p><div class="button-row"><a class="button secondary" href="'+publicCourseUrl(c)+'">公开课程介绍</a><a class="button secondary" href="#/account/courses">查看我的课程权限</a>'+(c.access?.preview_sections.length?'<a class="button secondary" href="'+reader+'">阅读试听单元</a>':'')+'</div><p class="muted">课程暂未开通。授权到期或被撤销后，已有学习记录仍由账户保存。</p></section><section class="white-card"><h2>本讲知识目录</h2><ol>'+c.sections.map(s=>'<li>'+esc(s.title)+(c.access?.preview_sections.includes(s.id)?' <span class="access-badge">可试听</span>':'')+'</li>').join('')+'</ol></section><section class="white-card" data-course-offers="'+c.id+'"><p>正在核对商品价格与权益…</p></section>';
}
