import {beginTiming} from './performance.js?v=20261206-opt1';
import {accessRequest,configureAccessToken} from './access-client.js?v=20261206-opt1';
import {showAuthPage,rememberLearningTarget,learningTarget} from './auth-ui.js?v=20261206-opt1';
import {authRoute,publicAuthError} from './auth-utils.js?v=20261206-opt1';
const publicHome=new URL('./',import.meta.url).href,learningHome=new URL('./learn/',import.meta.url).href;
import {config} from './config.js?v=20261206-opt1';
import {accountReads} from './session-reads.js?v=20261206-opt1';
import {clearVerifiedCourses,rememberVerifiedCourse,canUseVerifiedCourse} from './course-memory.js?v=20261206-opt1';
import {courses,setCurriculum} from './courses.js?v=20261206-opt1';
import {mergeState} from './state-merge.js?v=20261206-opt1';
const $=s=>document.querySelector(s),esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sessionKey='zhiben-auth-v1',deviceStorageKey='zhiben-browser-v1';
let current=null,refreshing,revision=0,baseState={},pendingState,queue=Promise.resolve(),timer,heartbeat;
try{current=JSON.parse(sessionStorage.getItem(sessionKey)||localStorage.getItem(sessionKey));}catch{}
const persistSession=value=>{if(!value){accountReads.clear();clearVerifiedCourses();}current=value;sessionStorage.removeItem(sessionKey);localStorage.removeItem(sessionKey);if(value)(value.remember?localStorage:sessionStorage).setItem(sessionKey,JSON.stringify(value));};
function clearPrivateSession(){const id=platform.profile?.id;if(id)for(const suffix of ['',':base',':pending'])localStorage.removeItem('zhiben-learning-'+id+suffix);persistSession(null);}
const signal=(status)=>{window.dispatchEvent(new CustomEvent('learning-sync',{detail:status}));};
async function fetchWithTimeout(url,options){
 try{return await fetch(url,{...options,signal:AbortSignal.timeout(15000)});}
 catch(error){if(['TimeoutError','AbortError'].includes(error.name))throw Error('连接超时，请重试。');throw Error('网络连接异常，请检查网络后重试。');}
}
async function auth(path,body){
  const response=await fetchWithTimeout(config.supabaseUrl+'/auth/v1/'+path,{method:'POST',headers:{apikey:config.publishableKey,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const result=await response.json();
  if(!response.ok)throw new Error(publicAuthError(result));
  if(result.access_token){result.expires_at=Date.now()+result.expires_in*1000;result.remember=current?.remember===true;result.session_expires_at=current?.session_expires_at;persistSession(result);}return result;
}
async function token(){
  if(!current?.access_token)throw new Error('请先登录。');
  if(current.expires_at<Date.now()+60000){
    if(!refreshing)refreshing=auth('token?grant_type=refresh_token',{refresh_token:current.refresh_token}).finally(()=>refreshing=null);
    await refreshing;
  }return current.access_token;
}
configureAccessToken(async()=>current?.access_token?token():null);
export async function api(action,data={},publicCall=false){
  const headers={'Content-Type':'application/json',apikey:config.publishableKey};
  if(!publicCall)headers.Authorization='Bearer '+await token();
  const response=await fetchWithTimeout(config.apiUrl,{method:'POST',headers,body:JSON.stringify({action,...data}),signal:AbortSignal.timeout(15000)});
  let result;try{result=await response.json();}catch{throw new Error('服务暂时不可用，请稍后重试。');}
  if(!response.ok){const e=new Error(result.error||'操作未完成。');e.code=result.code;e.status=response.status;if(['SESSION_EXPIRED','AUTH_REQUIRED'].includes(e.code))persistSession(null);throw e;}return result;
}
function updateLocalFromServer(data){
  revision=data.revision;baseState=structuredClone(data.state);
  window.dispatchEvent(new CustomEvent('learning-remote-state',{detail:data.state}));
}
async function saveSnapshot(snapshot){
  signal('saving');
  for(let attempt=0;attempt<4;attempt++){
    const result=await api('state_save',{state:snapshot,revision});
    if(result.conflict){snapshot=mergeState(baseState,snapshot,result.state);revision=result.revision;baseState=structuredClone(result.state);continue;}
    revision=result.revision;baseState=structuredClone(result.state);localStorage.setItem(platform.storageKey+':base',JSON.stringify(baseState));const stored=localStorage.getItem(platform.storageKey+':pending');if(stored===JSON.stringify(snapshot))localStorage.removeItem(platform.storageKey+':pending');window.dispatchEvent(new CustomEvent('learning-server-metrics',{detail:result.state.courses}));signal('saved');return result;
  }throw new Error('其他设备正在更新记录，请刷新后继续。');
}
export const platform={
  profile:null,device:null,state:null,
  acceptMfaSession(value){if(!value?.access_token||value.user?.id!==this.profile?.id)throw Error('多因素会话无效。');persistSession({...value,expires_at:Date.now()+value.expires_in*1000,remember:current?.remember===true,session_expires_at:current?.session_expires_at});},
  get sessionAvailable(){return Boolean(current?.access_token);},
  get storageKey(){return 'zhiben-learning-'+this.profile.id;},
  saveState(state){this.state=structuredClone(state);localStorage.setItem(this.storageKey+':pending',JSON.stringify(state));pendingState=structuredClone(state);clearTimeout(timer);signal('saving');timer=setTimeout(()=>{const snapshot=pendingState;pendingState=null;queue=queue.catch(()=>{}).then(()=>saveSnapshot(snapshot)).catch(e=>{signal('error');console.warn('Learning progress could not be saved.');});},500);},
  async flush(){clearTimeout(timer);if(pendingState){const snapshot=pendingState;pendingState=null;queue=queue.catch(()=>{}).then(()=>saveSnapshot(snapshot));}return queue;},
  async submitQuiz(course,answers){await this.flush();const result=await accessRequest('grade',{course_id:course.id,course_revision:course.revision,answers,attempt_id:crypto.randomUUID()});updateLocalFromServer(result);signal('saved');return result.state.courses[course.id];},
  async downloadWorkbook(courseId){const file=await accessRequest('download',{course_id:courseId,file_id:'workbook'});const bytes=Uint8Array.from(atob(file.base64),c=>c.charCodeAt(0));const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));const a=document.createElement('a');a.href=url;a.download=file.filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);},
  async logout(){clearInterval(heartbeat);clearTimeout(timer);await this.flush();try{await api('auth_logout');}catch(error){if(!['SESSION_EXPIRED','AUTH_REQUIRED'].includes(error.code))throw error;}clearPrivateSession();location.href=learningHome;},
  async changePassword(data){await this.flush();const result=await api('auth_change_password',data);clearPrivateSession();location.href=learningHome+'#/auth/login';return result;},
  get currentState(){return this.state;}

};
window.platform=platform;
const browserLabel=()=>{const ua=navigator.userAgent;let browser=/Edg\//.test(ua)?'Edge':/Chrome\//.test(ua)?'Chrome':/Firefox\//.test(ua)?'Firefox':/Safari\//.test(ua)?'Safari':'浏览器';return browser+' · '+(/Android/.test(ua)?'Android':/iPhone|iPad/.test(ua)?'iOS':/Windows/.test(ua)?'Windows':/Macintosh/.test(ua)?'macOS':'设备');};
function gateShell(content){$('#app').innerHTML=`<main class="auth-page"><section class="auth-story"><a class="auth-brand" href="${publicHome}"><span>戊戌.</span><small>金融知识体系</small></a><div><span class="auth-eyebrow">UNDERSTAND, THEN DECIDE.</span><h1>把金融知识，<br>变成自己的判断。</h1><p>从货币、信用到资本与并购，<br>循序渐进理解钱的逻辑。</p><div class="auth-features"><span>系统课程</span><span>互动实验</span><span>复习与练习</span></div></div><small>让理解，成为你的底气。</small></section><section class="auth-panel">${content}</section></main>`;}
export async function showGate(admin=false){
  const bootDone=beginTiming('boot');
  rememberLearningTarget();
  const setup=new URLSearchParams(location.hash.slice(1)).get('setup');
  if(setup){
    history.replaceState(null,'',location.pathname);
    gateShell('<div class="auth-box"><span class="eyebrow">管理员首次开通</span><h2>为你的学习空间设置密码</h2><p class="muted">开通链接仅供管理员本人使用。</p><div id="setup-content" class="auth-form"><p>正在验证开通链接…</p></div></div>');
    try{
      const info=await api('setup_info',{setup_key:setup},true);
      $('#setup-content').innerHTML=`<form id="setup-form"><label>管理员邮箱<input value="${esc(info.email)}" readonly autocomplete="username"></label><label>显示名称<input name="display_name" value="管理员" required maxlength="80" autocomplete="name"></label><label>设置密码<input name="password" type="password" minlength="12" maxlength="128" required autocomplete="new-password"></label><label>再次输入密码<input name="confirm" type="password" minlength="12" required autocomplete="new-password"></label><p class="auth-error" role="alert"></p><button class="button primary" type="submit">开通管理员账号</button><p class="auth-hint">密码至少 12 个字符。开通后，用此邮箱和密码登录。</p></form>`;
      $('#setup-form').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;if(f.password.value!==f.confirm.value){$('.auth-error').textContent='两次输入的密码不一致。';return;}f.querySelector('button').disabled=true;try{await api('setup_admin',{setup_key:setup,password:f.password.value,display_name:f.display_name.value},true);gateShell('<div class="auth-box"><span class="eyebrow">开通成功</span><h2>你的学习空间已准备就绪</h2><p>请使用刚刚设置的邮箱和密码登录。</p><a class="button primary" href="/wuxufinance/learn/">前往登录</a></div>');}catch(err){$('.auth-error').textContent=err.message;f.querySelector('button').disabled=false;}});
    }catch(e){$('#setup-content').innerHTML=`<p class="auth-error">${esc(e.message)}</p><a class="button secondary" href="/wuxufinance/learn/">返回登录</a>`;}return;
  }
  if(!current?.access_token){
    const match=location.hash.match(/^#\/course\/([1-9]\d{0,5})/);
    if(!admin&&match){try{const catalog=await api('public_catalog',{},true),entry=catalog.courses.find(c=>c.id===Number(match[1]));if(entry?.mode==='public_free'){location.replace(new URL('./courses/'+entry.series+'/lesson-'+String(entry.lesson).padStart(2,'0')+'/#public-reading',import.meta.url).href);return;}}catch{}}
    await showAuthPage({gateShell,api,onSession:result=>{result.expires_at=Date.now()+result.expires_in*1000;persistSession(result);},onLogin:async()=>{if(admin){location.reload();return;}let dest=learningHome+learningTarget();if(new URL(location.href).searchParams.get('return')==='purchase'){const sku=sessionStorage.getItem('wuxu-commerce-return');if(/^(?:lesson:[1-9]\d{0,5}|series:(?:fund-management|valuation-modeling|global-macro|personal-wealth)|membership:site-monthly)$/.test(sku||''))dest=new URL('./purchase/?sku='+encodeURIComponent(sku),import.meta.url).href;sessionStorage.removeItem('wuxu-commerce-return');}if(new URL(location.href).searchParams.get('return')==='orders'){const number=sessionStorage.getItem('wuxu-order-return');dest=new URL(number&&/^WX-[A-F0-9]{24}$/.test(number)?'./order/?number='+encodeURIComponent(number):'./orders/',import.meta.url).href;sessionStorage.removeItem('wuxu-order-return');}const target=new URL(dest);if(target.pathname===location.pathname&&target.search===location.search){history.replaceState(null,'',dest);await showGate(admin);}else location.replace(dest);}});return;
  }
  gateShell('<div class="auth-box"><span class="eyebrow">正在准备你的学习空间</span><h2>正在确认账户与会话</h2><p class="muted">马上就好。</p></div>');
  try{
    // These are independently authenticated read endpoints; start them in parallel for the learner
    // but render nothing until status has explicitly confirmed the active account.
    const statusRequest=api('status',{label:browserLabel()});
    const preload=admin?null:Promise.all([accessRequest('catalog',{format:'metadata-v1'}),api('state_get')]);preload?.catch(()=>{});
    const directId=admin?0:Number(location.hash.match(/^#\/course\/([1-9]\d{0,5})(?:\/|$)/)?.[1]);
    const direct=directId?accessRequest('course',{course_id:directId}):null;direct?.catch(()=>{});
    const status=await statusRequest;platform.profile=status.profile;platform.device=status.device;
    if(status.profile.status!=='active'||(admin&&status.profile.role!=='admin')){
      gateShell(`<div class="auth-box"><h2>${admin&&status.profile.role!=='admin'?'此页面仅供管理员使用':'账户暂不可用'}</h2><p>请联系管理员检查账户状态。</p><div class="button-row"><button class="button secondary" id="gate-logout">退出登录</button><a href="${learningHome}">返回学习</a></div></div>`);$('#gate-logout').onclick=()=>platform.logout();return;
    }
    if(admin){clearInterval(heartbeat);heartbeat=setInterval(async()=>{if(document.hidden)return;try{const s=await api('status',{label:browserLabel()});if(s.profile.status!=='active'||s.profile.role!=='admin')location.reload();}catch(e){if(e.status===401||e.status===403)location.reload();}},45000);$('#app').innerHTML='';if(document.body.dataset.operations==='true')await import('./operations-entry.js?v=20261206-opt1');else await import('./admin.js?v=20261206-opt1');bootDone(true);return;}
    const [curriculum,saved]=await (preload||Promise.all([accessRequest('catalog',{format:'metadata-v1'}),api('state_get')]));
    if(!curriculum.courses.length)throw new Error('课程尚未发布，请稍后再来。');
    // A deep link gets its full lesson independently of the compact directory.
    const initialId=Number(location.hash.match(/^#\/course\/([1-9]\d*)/)?.[1]);
    const initialIndex=curriculum.courses.findIndex(c=>c.id===initialId&&c.catalog_only);
    if(initialIndex>=0){try{const fresh=await (initialId===directId&&direct?direct:accessRequest('course',{course_id:initialId}));if(fresh.id===initialId)curriculum.courses[initialIndex]=fresh;}catch{/* the course route presents a local retry */}}
    setCurriculum(curriculum);
    if(!curriculum.courses.some(c=>c.id===saved.state.last))saved.state.last=curriculum.courses.at(-1).id;
    platform.state=saved.state;revision=saved.revision;baseState=structuredClone(saved.state);
    const pending=localStorage.getItem(platform.storageKey+':pending');if(pending){try{const local=JSON.parse(pending),old=JSON.parse(localStorage.getItem(platform.storageKey+':base')||'{}');platform.state=mergeState(old,local,saved.state);platform.saveState(platform.state);}catch{}}localStorage.setItem(platform.storageKey,JSON.stringify(platform.state));
    $('#app').innerHTML='';
    let checking=false;const checkSession=async()=>{
     if(document.hidden||checking)return;checking=true;
     try{
      const s=await api('status',{label:browserLabel()});
      if(s.profile.status!=='active'||s.profile.role!==platform.profile.role){accountReads.clear();clearVerifiedCourses();location.reload();return;}
      const m=location.hash.match(/^#\/course\/([1-9]\d*)/),id=Number(m?.[1]),cached=courses.find(c=>c.id===id);
      if(m&&!canUseVerifiedCourse(cached)){
       const fresh=await accessRequest('course',{course_id:id});
       if(fresh.locked||fresh.access?.full!==true||fresh.revision!==cached?.revision){accountReads.clear();clearVerifiedCourses();location.reload();return;}
       if(cached&&courses.includes(cached)){cached.access=fresh.access;rememberVerifiedCourse(cached);}
      }
     }catch(e){if(e.status===401||e.status===403){accountReads.clear();clearVerifiedCourses();location.reload();}}finally{checking=false;}
    };clearInterval(heartbeat);heartbeat=setInterval(checkSession,45000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkSession();});
    await import('./app.js?v=20261206-opt1');bootDone(true);
  }catch(err){bootDone(false);gateShell(`<div class="auth-box"><h2>暂时无法进入学习空间</h2><p class="auth-error">${esc(err.message)}</p><div class="button-row"><button class="button primary" id="retry-entry">重新检查</button><button class="button secondary" id="gate-logout">退出登录</button></div></div>`);$('#retry-entry').onclick=()=>location.reload();$('#gate-logout').onclick=()=>platform.logout();}
}
window.addEventListener('online',()=>{const stored=platform.profile&&localStorage.getItem(platform.storageKey+':pending');if(stored){try{platform.saveState(JSON.parse(stored));}catch{}}});
window.addEventListener('storage',e=>{if(e.key===sessionKey)location.reload();});
window.addEventListener('pagehide',()=>{if(pendingState)platform.flush().catch(()=>{});});

window.addEventListener('hashchange',()=>{if(document.querySelector('#app')&&!platform.profile&&(!current?.access_token||authRoute(location.hash)))showGate(document.body.dataset.page==='admin');});
