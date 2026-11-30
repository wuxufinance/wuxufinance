import {config} from './config.js?v=20261130-access4';
let getToken=async()=>null;
export function configureAccessToken(provider){getToken=provider;}
export async function accessRequest(action,data={}){
 const headers={'Content-Type':'application/json',apikey:config.publishableKey},token=await getToken();
 if(token)headers.Authorization='Bearer '+token;
 let response;try{response=await fetch(config.supabaseUrl+'/functions/v1/course-access',{method:'POST',headers,cache:'no-store',signal:AbortSignal.timeout(15000),body:JSON.stringify({...data,action})});}catch{throw Error('网络连接异常，请稍后重试。');}
 let result;try{result=await response.json();}catch{throw Error('课程服务暂不可用。');}
 if(!response.ok){const e=Error(result.error||'权限读取失败，请重试。');e.code=result.code;e.status=response.status;throw e;}return result;
}
