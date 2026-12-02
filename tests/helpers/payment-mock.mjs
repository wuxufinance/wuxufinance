// Isolated simulation ONLY. Never imported or bundled by production Edge entrypoints.
import {PAYMENT_NETWORKS,paymentError} from '../../server/payment-service.mjs';
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const hmac=async(secret,text)=>{const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(text)));};
export function isolatedPaymentAdapter({secret=crypto.randomUUID(),clock=()=>Date.now()}={}){
 const payments=new Map();let creates=0,queries=0;
 return {name:'isolated_mock',environment:'isolated_test',payments,get creates(){return creates;},get queries(){return queries;},
  async create(p){if(payments.has(p.id))return structuredClone(payments.get(p.id));creates++;const r={...p,provider_payment_id:'sim-'+p.id,address:'TEST_ONLY_'+p.network+'_'+p.id,environment:'isolated_test',merchant_id:'isolated-merchant',token_contract:PAYMENT_NETWORKS[p.network].contract,state:'waiting',gross_atomic:'0',fee_atomic:'0',settled_atomic:'0',events:[]};payments.set(p.id,r);return structuredClone(r);},
  async query({id}){queries++;if(!payments.has(id))paymentError('PROVIDER_PAYMENT_NOT_FOUND');return structuredClone(payments.get(id));},
  async chainEvents(r){return structuredClone(r.events);},
  async sign(event,{timestamp=Math.floor(clock()/1000),nonce=crypto.randomUUID()}={}){const raw=JSON.stringify({...event,timestamp,nonce});return {raw,headers:new Headers({'x-wuxu-test-signature':await hmac(secret,raw)})};},
  async verifyCallback(raw,headers){let e;try{e=JSON.parse(raw);}catch{return null;}if(!Number.isInteger(e.timestamp)||Math.abs(clock()/1000-e.timestamp)>300||!/^[-a-f0-9]{36}$/.test(e.nonce||'')||!/^[-a-f0-9]{36}$/.test(e.request_id||'')||!/^sim-[-a-f0-9]{36}$/.test(e.provider_payment_id||'')||!/^[a-zA-Z0-9:_-]{1,140}$/.test(e.event_key||''))return null;const actual=headers.get('x-wuxu-test-signature')||'',expected=await hmac(secret,raw);if(actual.length!==expected.length)return null;let diff=0;for(let i=0;i<actual.length;i++)diff|=actual.charCodeAt(i)^expected.charCodeAt(i);return diff?null:e;}
 };
}
