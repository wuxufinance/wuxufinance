// Provider-neutral orchestration. This module never grants courses or calls legacy settlement.
export const paymentError=code=>{throw Object.assign(Error(code),{code});};
export const PAYMENT_NETWORKS=Object.freeze({TRC20:{contract:'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',decimals:6,finality:'tron_solidified'},ERC20:{contract:'0xdac17f958d2ee523a2206206994597c13d831ec7',decimals:6,finality:'ethereum_finalized'}});
export const atomicText=value=>{if(typeof value!=='string'||!/^\d{1,30}$/.test(value))paymentError('INVALID_PAYMENT_AMOUNT');const n=BigInt(value);return String(n/1000000n)+(n%1000000n?'.'+String(n%1000000n).padStart(6,'0').replace(/0+$/,''):'');};
export const paymentDigest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
export class UnconfiguredPaymentAdapter{
 name='unconfigured';environment='off';
 async create(){paymentError('PROVIDER_NOT_CONFIGURED');}async query(){paymentError('PROVIDER_NOT_CONFIGURED');}async verifyCallback(){return null;}async chainEvents(){paymentError('PROVIDER_NOT_CONFIGURED');}
}
export function createPaymentService({rpc,adapter=new UnconfiguredPaymentAdapter(),environment='production'}){
 const live=environment==='live'&&adapter.environment==='live'&&adapter.name==='nowpayments';
 const requireTest=()=>{if(!live&&(environment!=='isolated_test'||adapter.environment!=='isolated_test'||adapter.name!=='isolated_mock'))paymentError('PAYMENTS_CLOSED');};
 const expectedEnvironment=live?'live':'isolated_test',expectedScope=live?'nowpayments-api-key-scope':'isolated-merchant';
 const work=(action,data={})=>rpc('zb_payment5_worker',{p_action:action,p_data:data});
 async function synchronize(id){
  requireTest();let {payment,provider_payment_id,token_contract}=await work('lookup',{id});
  if(live&&!provider_payment_id)paymentError('PROVIDER_CREATE_UNCERTAIN');
  const response=await adapter.query(live?{...payment,id,provider_payment_id}:{id,provider_payment_id});
  if(!provider_payment_id&&response.id===id&&response.environment===expectedEnvironment&&response.merchant_id===expectedScope){const bound=await work('bind',{id,provider_payment_id:response.provider_payment_id,network:response.network,address:response.address,amount_atomic:response.amount_atomic,expires_at:response.expires_at,environment:response.environment});payment=bound.payment;provider_payment_id=response.provider_payment_id;}
  if(response.environment!==expectedEnvironment||response.merchant_id!==expectedScope||response.id!==id||response.provider_payment_id!==provider_payment_id||response.network!==payment.network||response.address!==payment.address||response.amount_atomic!==payment.amount_atomic||response.token_contract!==token_contract)paymentError('PROVIDER_IDENTITY_MISMATCH');
  if(!/^\d{1,30}$/.test(response.gross_atomic)||(!live&&(!/^\d{1,30}$/.test(response.fee_atomic)||!/^\d{1,30}$/.test(response.settled_atomic)||BigInt(response.settled_atomic)+BigInt(response.fee_atomic)>BigInt(response.gross_atomic))))paymentError('INVALID_PROVIDER_AMOUNT');
  const events=await adapter.chainEvents(response);if(!Array.isArray(events)||events.length>50)paymentError('INVALID_CHAIN_EVIDENCE');if(payment.state==='confirmed'&&!events.length){await work('anomaly',{id,reason:'CHAIN_EVIDENCE_DISAPPEARED'});paymentError('CHAIN_EVIDENCE_DISAPPEARED');}
  if(live&&!events.length&&['confirming','confirmed','sending','spending','finished','partially_paid'].includes(response.state))await work('provider_progress',{id,provider_state:response.state});
  for(const event of events){
   const n=PAYMENT_NETWORKS[payment.network];
   if(event.network!==payment.network||event.contract!==n.contract||event.recipient!==payment.address||event.decimals!==6||event.success!==true||event.finality!==n.finality||typeof event.canonical!=='boolean'||typeof event.finalized!=='boolean'){
    await work('anomaly',{id,reason:'INVALID_CHAIN_EVIDENCE'});paymentError('INVALID_CHAIN_EVIDENCE');
   }
   await work('observe',{id,environment:expectedEnvironment,merchant_id:response.merchant_id,provider_payment_id,response_state:response.state,provider_state:response.state,provider_gross_atomic:response.gross_atomic,provider_fee_atomic:response.fee_atomic,provider_settled_atomic:response.settled_atomic,event});
  }
  return work('lookup',{id});
 }
 async function command(actor,session,action,data){
  if(action==='refund_request'){if(!live)paymentError('PAYMENTS_CLOSED');return rpc('zb_payment8_refund_request',{p_actor:actor,p_session:session,p_data:data});}
  if(action==='create')requireTest();
  const result=await rpc('zb_payment5_command',{p_actor:actor,p_session:session,p_action:action,p_data:data});
  if(action==='create'&&result.create_claim){
   try{
    const p=result.payment,r=await adapter.create({id:p.id,order_number:p.order_number,network:p.network,amount_atomic:p.amount_atomic,expires_at:p.expires_at});
    if(r.id!==p.id)paymentError('PROVIDER_IDENTITY_MISMATCH');
    return work('bind',{id:p.id,provider_payment_id:r.provider_payment_id,network:r.network,address:r.address,amount_atomic:r.amount_atomic,expires_at:r.expires_at,provider_expires_at:r.provider_expires_at??null,environment:r.environment});
   }catch(e){await work('anomaly',{id:result.payment.id,reason:['PROVIDER_AMOUNT_MISMATCH','PROVIDER_IDENTITY_MISMATCH','PROVIDER_EXPIRY_UNVERIFIED'].includes(e.code)?e.code:'PROVIDER_CREATE_UNCERTAIN'});paymentError(['PROVIDER_AMOUNT_MISMATCH','PROVIDER_IDENTITY_MISMATCH','PROVIDER_REQUEST_FAILED','PROVIDER_EXPIRY_UNVERIFIED'].includes(e.code)?e.code:'PROVIDER_CREATE_UNCERTAIN');}
  }
  if(action==='check'||action==='admin_revalidate'){
   try{await synchronize(data.id);}catch(e){await work('anomaly',{id:data.id,reason:/^[A-Z_]{3,80}$/.test(e.message)?e.message:'PROVIDER_QUERY_FAILED'});throw e;}
   return rpc('zb_payment5_command',{p_actor:actor,p_session:session,p_action:action==='admin_revalidate'?'admin_get':'get',p_data:{id:data.id}});
  }
  return result;
 }
 async function callback(raw,headers){
  requireTest();const event=await adapter.verifyCallback(raw,headers);if(!event)paymentError('INVALID_PAYMENT_SIGNATURE');
  // Verified callback is only a wake-up signal; all financial data is re-queried.
  if(live)return rpc('zb_payment9_inbox_command',{p_action:'receive',p_data:{...event,order_ref:event.order_ref||event.request_id,source:'signed_ipn',signature_valid:true}});
  return work('enqueue',{request_id:event.request_id,provider_payment_id:event.provider_payment_id,event_key:event.event_key,payload_hash:event.payload_hash||await paymentDigest(raw),signature_valid:true});
 }
 async function drain(){
  requireTest();const jobs=await work('claim_callbacks');let done=0;
  for(const j of jobs){try{await synchronize(j.request_id);await work('complete_callback',{id:j.id,lock_token:j.lock_token,ok:true});done++;}catch(e){await work('complete_callback',{id:j.id,lock_token:j.lock_token,ok:false,error_code:/^[A-Z_]{3,80}$/.test(e.message)?e.message:'PROVIDER_QUERY_FAILED'});}}
  return {claimed:jobs.length,done};
 }
 return {command,callback,drain,synchronize};
}
