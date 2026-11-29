import {config} from './config.js?v=20261129-account02';
const nav=document.querySelector('[data-account-navigation]'),key='zhiben-auth-v1',base=new URL('./',import.meta.url);
if(nav){
 let session;try{session=JSON.parse(sessionStorage.getItem(key)||localStorage.getItem(key));}catch{}
 const clear=()=>{sessionStorage.removeItem(key);localStorage.removeItem(key);};
 if(session?.access_token){
  try{
   if(session.expires_at<Date.now()+60000&&session.refresh_token){const r=await fetch(config.supabaseUrl+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:config.publishableKey,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:session.refresh_token})});if(!r.ok)throw Error('expired');const fresh=await r.json();session={...fresh,remember:session.remember===true,session_expires_at:session.session_expires_at,expires_at:Date.now()+fresh.expires_in*1000};clear();(session.remember?localStorage:sessionStorage).setItem(key,JSON.stringify(session));}
   const result=await fetch(config.apiUrl,{method:'POST',headers:{'Content-Type':'application/json',apikey:config.publishableKey,Authorization:'Bearer '+session.access_token},body:JSON.stringify({action:'status'})});
   if(result.ok){const state=await result.json();if(state.profile.status==='active'){
    nav.replaceChildren();for(const [path,label]of [['learn/#/account','个人学习中心'],['learn/#/account/courses','我的课程'],['learn/#/account/settings','账户设置'],...(state.profile.role==='admin'?[['admin.html','管理后台']]:[])]){const a=document.createElement('a');a.href=new URL(path,base).href;a.textContent=label;nav.append(a);}
    const out=document.createElement('button');out.type='button';out.className='nav-account-out';out.textContent='退出登录';nav.append(out);out.addEventListener('click',async()=>{out.disabled=true;try{const r=await fetch(config.apiUrl,{method:'POST',headers:{'Content-Type':'application/json',apikey:config.publishableKey,Authorization:'Bearer '+session.access_token},body:JSON.stringify({action:'auth_logout'})});if(!r.ok)throw Error('logout');const id=state.profile.id;for(const suffix of ['',':base',':pending'])localStorage.removeItem('zhiben-learning-'+id+suffix);clear();location.reload();}catch{out.textContent='退出未完成，请重试';out.disabled=false;}});
   }}
  }catch{/* Public pages remain readable if the optional account status request is unavailable. */}
 }
}
