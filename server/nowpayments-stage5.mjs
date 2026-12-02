// Candidate-provider boundary. No commercial registration, secret generation or live request creation.
import {verifyIPN} from './nowpayments.mjs';
import {paymentError,atomicText} from './payment-service.mjs';
export function nowPaymentsStage5({key,ipnSecret,mode='off',fetcher=fetch}={}){
 if(!['off','sandbox'].includes(mode))paymentError('LIVE_PAYMENTS_NOT_APPROVED');
 return {name:'nowpayments',environment:mode,
  async create(){paymentError('NOWPAYMENTS_USDT_SNAPSHOT_NOT_VALIDATED');},
  async query(id){if(mode!=='sandbox'||!key||!/^\d{1,30}$/.test(String(id)))paymentError('PROVIDER_NOT_CONFIGURED');const r=await fetcher('https://api-sandbox.nowpayments.io/v1/payment/'+id,{headers:{'x-api-key':key},signal:AbortSignal.timeout(12000)});if(!r.ok)paymentError('PROVIDER_QUERY_FAILED');const d=await r.json();return {payment_id:String(d.payment_id),order_id:String(d.order_id),pay_currency:d.pay_currency,payment_status:d.payment_status,pay_address:d.pay_address,pay_amount:d.pay_amount,actually_paid:d.actually_paid,payin_hash:d.payin_hash};},
  async verifyCallback(raw,headers){let body;try{body=JSON.parse(raw);}catch{return false;}return verifyIPN(ipnSecret,body,headers.get('x-nowpayments-sig'));},
  amountText:atomicText
 };
}
