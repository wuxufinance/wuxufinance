import {api,platform} from './platform.js?v=20261206-wealth03';
import {accessRequest} from './access-client.js?v=20261206-wealth03';
import {membershipState} from './commerce-model.js?v=20261206-wealth03';
const nav=document.querySelector('[data-account-navigation]'),base=new URL('./',import.meta.url);
if(nav&&platform.sessionAvailable){try{const state=await api('status');platform.profile=state.profile;if(state.profile.status==='active'){
 nav.replaceChildren();for(const [path,label]of [['learn/#/account/settings','个人账户'],['learn/#/account/courses','我的课程'],['membership/','会员状态'],['orders/','我的订单'],...(state.profile.role==='admin'?[['admin.html','管理后台']]:[])]){const a=document.createElement('a');a.href=new URL(path,base).href;a.textContent=label;if(path==='membership/')a.dataset.membershipLabel='true';nav.append(a);}
 const out=document.createElement('button');out.type='button';out.className='nav-account-out';out.textContent='退出登录';nav.append(out);out.addEventListener('click',async()=>{out.disabled=true;try{await platform.logout();}catch{out.textContent='退出未完成，请重试';out.disabled=false;}});
 try{const s=await accessRequest('summary'),m=membershipState(s);nav.querySelector('[data-membership-label]').textContent=m.status==='active'?'月度会员有效':m.status==='expired'?'月度会员已到期':'会员状态';}catch{nav.querySelector('[data-membership-label]').textContent='会员状态待核验';}
}}catch{nav.dataset.accountError='true';}}
