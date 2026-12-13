import {queueReading} from './performance.js?v=20261213-reading';
import {accessRequest} from './access-client.js?v=20261206-opt1';
import {renderBody,renderFormulaLines,mountInlineLabs} from './course-content.js?v=20261206-opt1';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const readers=new WeakMap();
const fullUnit=(s,document)=>'<div class="prose">'+renderBody(s.body,document)+'</div>'+(s.formula?renderFormulaLines(s.formula):'')+(s.meaning?'<p>'+esc(s.meaning)+'</p>':'')+(s.takeaway?'<p>'+esc(s.takeaway)+'</p>':'');
const pendingUnit='<div class="deferred-public-unit"><p>本节将在接近阅读位置时载入。</p><button type="button" class="btn" data-read-public>阅读本节</button></div>';
function readableUnits(course){const full=course.access?.mode==='public_free'&&course.access.full;return [...(full?course.sections:course.sections.filter(s=>course.access?.preview_sections.includes(s.id))),...(full?course.cases||[]:[])];}
export function publicReaderHTML(course,document){
 const units=readableUnits(course),full=course.access?.mode==='public_free'&&course.access.full;
 if(!units.length)return '<h2>本讲阅读方式</h2><p>当前未配置公开正文或试听单元，可从上方登录入口进入完整课程。</p>';
 return '<h2>'+(full?'公开课程全文':'公开试听单元')+'</h2><p class="notice">'+(full?'本讲由管理员设为公开免费。登录后可以同步进度、参加测试并按权限下载资料。':'仅展示管理员选定的试听单元；完整课程、测试及配套资料仍需相应权限。')+'</p>'+units.map((s,i)=>'<article class="concept-card" data-public-entry="'+i+'"'+(s.id?' id="public-unit-'+esc(s.id)+'"':'')+'><h3>'+esc(s.title)+'</h3><div class="public-unit-content">'+(i===0?fullUnit(s,document):pendingUnit)+'</div></article>').join('');
}
export function mountPublicReader(root,course){
 const previous=readers.get(root);previous?.observer?.disconnect();if(previous)root.removeEventListener('click',previous.click);
 root.innerHTML=publicReaderHTML(course,root.ownerDocument);mountInlineLabs(root,{courseId:course.id});
 const units=readableUnits(course),hydrate=node=>{if(!root.contains(node)||!node.querySelector('.deferred-public-unit'))return;const unit=units[Number(node.dataset.publicEntry)];if(!unit)return;node.querySelector('.public-unit-content').innerHTML=fullUnit(unit,root.ownerDocument);mountInlineLabs(node,{courseId:course.id});};
 const click=e=>{const button=e.target.closest('[data-read-public]');if(button)hydrate(button.closest('[data-public-entry]'));};root.addEventListener('click',click);
 const nodes=[...root.querySelectorAll('[data-public-entry]')].filter(n=>n.querySelector('.deferred-public-unit'));
 const observer=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{for(const e of entries)if(e.isIntersecting){observer.unobserve(e.target);queueReading(e.target,hydrate);}},{rootMargin:'160px'});
 if(observer)nodes.forEach(n=>observer.observe(n));
 // Without IntersectionObserver the explicit read button remains available.
 readers.set(root,{observer,click});
 const hash=root.ownerDocument.defaultView?.location?.hash;if(hash?.startsWith('#public-unit-')){const target=root.ownerDocument.getElementById(hash.slice(1));if(target&&root.contains(target)){hydrate(target);target.scrollIntoView({block:'start'});}}

 if(!course.access?.full)return;
 const extras=root.ownerDocument.createElement('section');extras.className='public-learning-extras';
 extras.innerHTML='<h2>免费练习与配套资料</h2><p>游客练习不保存到账号。登录后可跨设备同步学习记录。</p>'+(course.downloads||[]).map(d=>'<button class="btn" type="button" data-guest-download>'+esc(d.label||'下载配套学习文件')+'</button>').join('')+(course.quiz?.length?'<form data-guest-quiz>'+course.quiz.map((q,i)=>'<fieldset><legend>'+(i+1)+'. '+esc(q.q)+'</legend>'+q.options.map((o,j)=>'<label style="display:block"><input type="radio" name="'+esc(q.id)+'" value="'+j+'" required> '+esc(o)+'</label>').join('')+'</fieldset>').join('')+'<button class="btn primary" type="submit">提交服务器评分</button></form>':'')+'<div data-guest-result aria-live="polite"></div>';
 root.append(extras);const result=extras.querySelector('[data-guest-result]');
 extras.querySelector('[data-guest-download]')?.addEventListener('click',async e=>{e.target.disabled=true;try{const f=await accessRequest('download',{course_id:course.id,file_id:'workbook'});const u=URL.createObjectURL(new Blob([Uint8Array.from(atob(f.base64),c=>c.charCodeAt(0))],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));const a=root.ownerDocument.createElement('a');a.href=u;a.download=f.filename;a.click();setTimeout(()=>URL.revokeObjectURL(u),30000);result.textContent='配套资料已准备下载。';}catch(err){result.textContent=err.message;}finally{e.target.disabled=false;}});
 extras.querySelector('[data-guest-quiz]')?.addEventListener('submit',async e=>{e.preventDefault();const f=e.target,b=f.querySelector('button');b.disabled=true;result.textContent='正在评分…';try{const answers=Object.fromEntries([...f.querySelectorAll('input:checked')].map(i=>[i.name,Number(i.value)]));const g=await accessRequest('grade',{course_id:course.id,course_revision:course.revision,answers});result.innerHTML='<h3>本次成绩：'+g.score+' / '+g.total+'</h3><ol>'+(g.feedback||[]).map(q=>'<li>'+esc(course.quiz.find(x=>x.id===q.id)?.q)+'<p>'+esc(q.explain)+'</p></li>').join('')+'</ol>';}catch(err){result.textContent=err.message;}finally{b.disabled=false;}});
}
