// Authenticated, stateless IPN diagnostics only. No database, orders, funds or authorization.
export function diagnosticCanonical(value){
 if(Array.isArray(value))return '['+value.map(diagnosticCanonical).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+diagnosticCanonical(value[k])).join(',')+'}';
 return JSON.stringify(value);
}
async function validSignature(secret,body,signature){
 if(!/^[a-f0-9]{128}$/i.test(signature||''))return false;
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-512'},false,['verify']);
 return crypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g),x=>parseInt(x,16)),new TextEncoder().encode(diagnosticCanonical(body)));
}
const zero=v=>v===undefined||v===null||((typeof v==='string'||typeof v==='number')&&/^0(?:\.0{1,18})?$/.test(String(v)));
export function createNowpaymentsDiagnostic({secret,logger=()=>{},maxBytes=32768}={}){
 const configured=typeof secret==='string'&&!!secret.trim(),key=configured?secret.trim():null;
 const reply=(status,body)=>Response.json({...body,diagnostic_only:true,payment_processing:false,course_authorization:false},{status,headers:{'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
 return async req=>{
  if(req.method==='GET')return reply(200,{service:'WUXU NOWPayments initial-IPN diagnostics',signature_configured:configured,accepted_statuses:['waiting','expired']});
  if(req.method!=='POST')return reply(405,{code:'METHOD_NOT_ALLOWED'});
  const signature=req.headers.get('x-nowpayments-sig');if(!/^[a-f0-9]{128}$/i.test(signature||''))return reply(401,{code:'INVALID_SIGNATURE'});
  if(!configured)return reply(503,{code:'IPN_SECRET_NOT_CONFIGURED'});
  try{
   const reader=req.body?.getReader();if(!reader)return reply(400,{code:'INVALID_IPN'});let count=0;const chunks=[];
   for(;;){const {done,value}=await reader.read();if(done)break;count+=value.length;if(count>maxBytes){await reader.cancel();return reply(413,{code:'BODY_TOO_LARGE'});}chunks.push(value);}
   const bytes=new Uint8Array(count);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
   let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{return reply(400,{code:'INVALID_IPN'});}
   if(!body||Array.isArray(body)||typeof body!=='object')return reply(400,{code:'INVALID_IPN'});
   if(!await validSignature(key,body,signature))return reply(401,{code:'INVALID_SIGNATURE'});
   // Receiving an IPN is never evidence of finalized funds. Paid states are deliberately rejected.
   if(!['waiting','expired'].includes(body.payment_status))return reply(409,{code:'DIAGNOSTIC_INITIAL_STATUS_ONLY'});
   if(!['usdttrc20','usdterc20'].includes(body.pay_currency))return reply(422,{code:'UNSUPPORTED_PAYMENT_CURRENCY'});
   if(!zero(body.actually_paid)||!zero(body.actually_paid_at_fiat)||!zero(body.outcome_amount))return reply(409,{code:'PAYMENT_AMOUNT_NOT_ALLOWED'});
   const id=body.payment_id;if((typeof id!=='string'&&typeof id!=='number')||(typeof id==='number'&&!Number.isSafeInteger(id))||!/^\d{1,30}$/.test(String(id)))return reply(422,{code:'INVALID_PROVIDER_ID'});
   const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(diagnosticCanonical(body)))),b=>b.toString(16).padStart(2,'0')).join('');
   // No raw body, key, signature, address, payment ID, order ID or personal data in logs.
   try{logger({event:'nowpayments_diagnostic_ipn',status:body.payment_status,fingerprint,signature_verified:true});}catch{return reply(503,{code:'DIAGNOSTIC_LOG_UNAVAILABLE'});}
   // Replays have the same fingerprint and no financial or business side effects.
   return reply(200,{received:true,signature_verified:true,provider_status:body.payment_status,fingerprint,financial_validation:false});
  }catch{return reply(400,{code:'INVALID_IPN'});}
 };
}
