import {safeLearningHash,authRoute,passwordValid,emailValid} from './auth-utils.js?v=20261206-opt1';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const returnKey='wuxu-learning-return-v1';
export const POLICY_VERSION='2026-11-29-v2';
export function rememberLearningTarget(hash=location.hash){if(!authRoute(hash)&&safeLearningHash(hash)===hash)try{sessionStorage.setItem(returnKey,hash);}catch{}}
export function learningTarget(){try{return safeLearningHash(sessionStorage.getItem(returnKey)||location.hash);}catch{return safeLearningHash(location.hash);}}
export function passwordField(label,name,autocomplete='new-password'){
 return '<label class="input-field"><span>'+label+'</span><span class="password-control"><input id="password-'+name+'" name="'+name+'" aria-label="'+label+'" type="password" minlength="'+(autocomplete==='current-password'?'1':'12')+'" maxlength="128" autocomplete="'+autocomplete+'" required><button type="button" class="password-toggle" data-password-toggle="password-'+name+'" aria-controls="password-'+name+'" aria-pressed="false">显示</button></span></label>';
}
export function wirePasswords(root){
 root.querySelectorAll('[data-password-toggle]').forEach(b=>b.addEventListener('click',()=>{const input=root.querySelector('#'+b.dataset.passwordToggle),show=input.type==='password';input.type=show?'text':'password';b.textContent=show?'隐藏':'显示';b.setAttribute('aria-pressed',String(show));}));
 const password=root.querySelector('[name=password]'),hint=root.querySelector('[data-password-strength]');
 if(password&&hint)password.addEventListener('input',()=>{const p=password.value,groups=[/[a-z]/,/[A-Z]/,/\d/,/[^a-zA-Z0-9]/].filter(r=>r.test(p)).length;hint.textContent=p.length<12?'至少12个字符，还需'+(12-p.length)+'个字符。':p.length>=20||groups>=3?'长度与字符组合较充分。建议使用独立的随机密码或较长口令。':'长度已满足。建议增加长度，或混合字母、数字及符号。';});
}
export function captchaHTML(){return '<fieldset class="captcha-field"><legend>图形验证码</legend><div class="captcha-image"><img width="190" height="58" alt="图形验证码，不区分字母大小写"><button type="button" class="button secondary compact" data-captcha-refresh>换一张</button></div><label>输入图片中的6位字符<input name="captcha" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" minlength="6" maxlength="6" required></label><p class="small muted" data-captcha-status role="status">正在获取验证码…</p></fieldset>';}
export function bindCaptcha(root,api,purpose){
 let challenge=null;const refresh=root.querySelector('[data-captcha-refresh]'),image=root.querySelector('.captcha-image img'),hint=root.querySelector('[data-captcha-status]'),input=root.querySelector('[name=captcha]');
 const load=async()=>{refresh.disabled=true;try{challenge=await api('auth_challenge',{purpose},true);image.src=challenge.image;input.value='';hint.textContent='3分钟内有效，每张图片只能验证一次。看不清可换一张。';}catch(error){challenge=null;hint.textContent=error.message;}finally{refresh.disabled=false;}};
 refresh.addEventListener('click',load);load();return {proof:()=>({challenge_id:challenge?.challenge_id||'',challenge_answer:input.value.trim().toUpperCase()}),refresh:load};
}
export async function showAuthPage({gateShell,api,onLogin,onSession}){
 const signup=location.hash==='#/auth/register',base=new URL('./',import.meta.url),label=signup?'注册学习账号':'登录你的学习空间';
 gateShell('<div class="auth-box"><span class="eyebrow">'+(signup?'从理解开始':'欢迎回到戊戌')+'</span><h2>'+label+'</h2><p class="muted">'+(signup?'建立普通学习账户，保存课程进度、测试和收藏。':'登录后继续课程，并同步你的学习记录。')+'</p><form id="auth-entry" class="auth-form">'+(signup?'<label>用户昵称<input name="display_name" required maxlength="80" autocomplete="nickname"></label>':'')+'<label>电子邮箱<input name="email" type="email" required maxlength="250" autocomplete="username"></label>'+passwordField('密码','password',signup?'new-password':'current-password')+(signup?'<p class="small muted" data-password-strength>密码至少12个字符。建议使用独立密码或较长口令。</p>'+passwordField('确认密码','confirm_password')+'<label class="checkline"><input type="checkbox" name="agreement" required> 我已阅读并同意<a href="'+new URL('terms/',base).href+'" target="_blank" rel="noopener">用户协议</a>和<a href="'+new URL('privacy/',base).href+'" target="_blank" rel="noopener">隐私政策</a></label>':'<label class="checkline"><input type="checkbox" name="remember"> 在此浏览器保持登录7天</label><p class="small muted">不勾选时使用当前页面会话，最长12小时。</p>')+captchaHTML()+'<div class="auth-honeypot" aria-hidden="true"><label>网站<input name="website" tabindex="-1" autocomplete="off"></label></div><p class="auth-error" role="alert"></p><p class="auth-result" role="status"></p><button class="button primary" type="submit">'+(signup?'注册普通账户':'登录学习')+'</button></form><p class="auth-notice">目前暂不支持自助找回密码，请妥善保管账户密码。登录后可验证当前密码并设置新密码。'+(signup?'<br>邮箱暂不验证，系统会记录“未经验证”；它不会自动获得管理员或课程特殊授权。':'')+'</p><nav class="auth-links" aria-label="账户入口"><a href="#/auth/login">登录</a><a href="#/auth/register">注册</a></nav><p class="auth-privacy">学习数据由后端按账户保存。登录安全记录用于防滥用，不收集精确位置。</p></div>');
 const form=document.querySelector('#auth-entry'),challenge=bindCaptcha(form,api,signup?'register':'login');wirePasswords(form);
 form.addEventListener('submit',async e=>{
  e.preventDefault();const submit=form.querySelector('button[type=submit]'),error=form.querySelector('[role=alert]'),result=form.querySelector('.auth-result');error.textContent='';result.textContent='';
  const email=form.email.value.trim().normalize('NFKC').toLowerCase();form.email.value=email;
  if(!emailValid(email)){error.textContent='请填写有效电子邮箱。';return;}
  if(signup&&(!passwordValid(form.password.value)||form.password.value!==form.confirm_password.value)){error.textContent='密码至少12个字符，且两次输入必须一致。';return;}
  if(form.website.value)return;submit.disabled=true;
  try{
   if(signup){await api('auth_register',{display_name:form.display_name.value.trim(),email,password:form.password.value,confirm_password:form.confirm_password.value,agreement:form.agreement.checked,terms_version:POLICY_VERSION,privacy_version:POLICY_VERSION,...challenge.proof()},true);form.reset();result.textContent='注册成功！邮箱记录为未经验证。请点击下方“登录”继续学习。';await challenge.refresh();}
   else{const session=await api('auth_login',{email,password:form.password.value,remember:form.remember.checked,...challenge.proof()},true);form.password.value='';onSession(session);await onLogin();}
  }catch(err){error.textContent=err.message;await challenge.refresh();}finally{submit.disabled=false;}
 });
}
