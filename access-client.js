import {beginTiming} from './performance.js?v=20261206-opt1';
import {config} from './config.js?v=20261206-opt1';
let getToken=async()=>null;
export function configureAccessToken(provider){getToken=provider;}
export async function accessRequest(action,data={},options={}){
 const done=beginTiming(['course','labs','tool'].includes(action)?action:'account');
 const headers={'Content-Type':'application/json',apikey:config.publishableKey},token=await getToken();
 if(token)headers.Authorization='Bearer '+token;
 let response;try{response=await fetch(config.supabaseUrl+'/functions/v1/course-access',{method:'POST',headers,cache:'no-store',signal:options.signal?AbortSignal.any([options.signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000),body:JSON.stringify({...data,action})});}catch(error){done(false);if(options.signal?.aborted)throw error;throw Error('网络连接异常，请稍后重试。');}
 let result;try{result=await response.json();}catch{throw Error('课程服务暂不可用。');}
 done(response.ok);if(!response.ok){const e=Error(result.error||'权限读取失败，请重试。');e.code=result.code;e.status=response.status;throw e;}return result;
}
// Reuses the existing refreshed session provider; never accepts an owner or price.
export async function orderRequest(action,data={}){
 const token=await getToken();if(!token){const e=Error('请先登录。');e.code='AUTH_REQUIRED';throw e;}
 let r;try{r=await fetch(config.supabaseUrl+'/functions/v1/order-management',{method:'POST',headers:{'Content-Type':'application/json',apikey:config.publishableKey,Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(15000),body:JSON.stringify({action,data})});}catch{throw Error('网络连接异常，请稍后重试。');}
 let value;try{value=await r.json();}catch{throw Error('订单服务暂不可用。');}
 if(!r.ok){const e=Error(value.error||'订单查询失败，请重试。');e.code=value.code;e.status=r.status;throw e;}return value;
}
export async function paymentRequest(action,data={}){
 const token=await getToken();if(!token){const e=Error('请先登录。');e.code='AUTH_REQUIRED';throw e;}
 let r;try{r=await fetch(config.supabaseUrl+'/functions/v1/payment-service',{method:'POST',headers:{'Content-Type':'application/json',apikey:config.publishableKey,Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(15000),body:JSON.stringify({action,data})});}catch{throw Error('支付服务网络连接异常，请稍后重试。');}
 let result;try{result=await r.json();}catch{throw Error('支付服务暂不可用。');}if(!r.ok){const e=Error(result.error||'支付信息读取失败。');e.code=result.code;e.status=r.status;throw e;}return result;
}
export async function fulfillmentRequest(action,data={}){
 const token=await getToken();if(!token)throw Object.assign(Error('请先登录。'),{code:'AUTH_REQUIRED'});
 let r;try{r=await fetch(config.supabaseUrl+'/functions/v1/fulfillment-service',{method:'POST',headers:{'Content-Type':'application/json',apikey:config.publishableKey,Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(15000),body:JSON.stringify({action,data})});}catch{throw Error('购买权益服务连接异常，请稍后重试。');}
 let d;try{d=await r.json();}catch{throw Error('购买权益服务暂不可用。');}if(!r.ok)throw Object.assign(Error(d.error||'权益查询失败。'),{code:d.code,status:r.status});return d;
}

export async function operationsRequest(action,data={},current_password){
 const token=await getToken();if(!token)throw Error('请先登录。');
 let response;try{const service=['session','statistics','dashboard','config','list','detail','announcements'].includes(action)?'operations-readonly-service':'operations-service';response=await fetch(config.supabaseUrl+'/functions/v1/'+service,{method:'POST',headers:{'Content-Type':'application/json',apikey:config.publishableKey,Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(20000),body:JSON.stringify({action,data,...(current_password?{current_password}:{})})});}catch{throw Error('管理服务连接异常，请稍后重试。');}
 let value;try{value=await response.json();}catch{throw Error('管理服务返回异常，请稍后重试。');}if(!response.ok)throw Object.assign(Error(value.error||'操作未执行。'),{code:value.code});return value;
}
