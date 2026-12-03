// Native Auth email request preparation. Disabled until an operator verifies SMTP delivery.
// This does not alter existing signup, mark an email verified, reset a password or grant a role.
const validEmail=s=>typeof s==='string'&&s.length<=254&&/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(s);
export function createAuthMailBridge({configured=false,authBase,publishableKey,fetcher=fetch,limit=async()=>false}={}){
 const redirect='https://wuxufinance.github.io/wuxufinance/learn/';
 return {status:()=>({configured:configured===true,delivery_verified:false,existing_accounts_reverification:'requires_separate_migration'}),async request({kind,email}){
  if(configured!==true)throw Error('MAIL_NOT_CONFIGURED');
  if(!['recovery','signup_verification'].includes(kind)||!validEmail(email))throw Error('INVALID_MAIL_REQUEST');
  if(!await limit(kind,email.trim().toLowerCase()))throw Error('MAIL_RATE_LIMIT');
  // Email existence or provider rejection never appears in the public response.
  const path=kind==='recovery'?'/recover':'/resend',body=kind==='recovery'?{email:email.trim().toLowerCase()}:{type:'signup',email:email.trim().toLowerCase()};
  let response;try{response=await fetcher(authBase+path+'?redirect_to='+encodeURIComponent(redirect),{method:'POST',headers:{apikey:publishableKey,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});}catch{throw Error('MAIL_SERVICE_UNAVAILABLE');}
  if(response.status>=500)throw Error('MAIL_SERVICE_UNAVAILABLE');
  return {accepted:true,delivery_verified:false,message:'如果该账户符合条件，邮件服务将处理请求。请勿据此认定已成功投递。'};
 }};
}
