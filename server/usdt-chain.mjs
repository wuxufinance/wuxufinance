// Read-only mainnet verification. No signing, private keys, broadcasts or other tokens.
export const NETWORKS=Object.freeze({TRC20:{label:'USDT-TRC20（TRON）',contract:'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',genesis:'00000000000000001ebf88508a03865c71d452e25f4d51194196a1d22b6653dc'},ERC20:{label:'USDT-ERC20（Ethereum 主网）',contract:'0xdac17f958d2ee523a2206206994597c13d831ec7',genesis:'0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3'}});
export const TRANSFER_TOPIC='ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const clean=s=>String(s||'').toLowerCase().replace(/^0x/,'');
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const bytes=s=>Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16));
const digest=async b=>new Uint8Array(await crypto.subtle.digest('SHA-256',b));
const fail=code=>{throw Object.assign(new Error(code),{code});};
export function txidFor(network,txid){if(!Object.hasOwn(NETWORKS,network)||typeof txid!=='string')fail('INVALID_NETWORK');const v=clean(txid);if(!/^[a-f0-9]{64}$/.test(v))fail('INVALID_TXID');return network==='ERC20'?'0x'+v:v;}
export async function addressFor(network,address){
 if(network==='ERC20'){if(typeof address!=='string'||!/^0x[a-f0-9]{40}$/i.test(address))fail('INVALID_ADDRESS');return {address:address.toLowerCase(),hex:clean(address)};}
 if(network!=='TRC20'||typeof address!=='string'||!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address))fail('INVALID_ADDRESS');
 let n=0n;for(const c of address){const i=alphabet.indexOf(c);if(i<0)fail('INVALID_ADDRESS');n=n*58n+BigInt(i);}let raw=n.toString(16).padStart(50,'0');if(raw.length!==50||!raw.startsWith('41'))fail('INVALID_ADDRESS');
 const payload=bytes(raw.slice(0,42)),sum=hex(await digest(await digest(payload))).slice(0,8);if(sum!==raw.slice(42))fail('INVALID_ADDRESS');return {address,hex:raw.slice(2,42)};
}
export async function tronAddressFromHex(value){const v=clean(value).replace(/^41(?=[a-f0-9]{40}$)/,'');if(!/^[a-f0-9]{40}$/.test(v))fail('INVALID_ADDRESS');const payload=bytes('41'+v),checksum=hex(await digest(await digest(payload))).slice(0,8);let n=BigInt('0x41'+v+checksum),out='';while(n){out=alphabet[Number(n%58n)]+out;n/=58n;}return out;}
export function usdtText(atomic){const n=BigInt(atomic);if(n<0n)fail('INVALID_AMOUNT');return (n/1000000n)+'.'+(n%1000000n).toString().padStart(6,'0');}
export function decimalToUnits(value,decimals){if(typeof value!=='string'||!new RegExp('^\\d{1,12}(?:\\.\\d{1,'+decimals+'})?$').test(value))fail('INVALID_AMOUNT');const [a,b='']=value.split('.');return (BigInt(a)*10n**BigInt(decimals)+BigInt(b.padEnd(decimals,'0')||'0')).toString();}
export function quotedUsdt(usdMinor,rateMicrousd){const a=BigInt(usdMinor),r=BigInt(rateMicrousd);if(a<=0n||r<=0n)fail('INVALID_AMOUNT');return ((a*10000000000n+r-1n)/r).toString();}
function transfers(logs,contract,recipient){let amount=0n,events=0;for(const l of logs||[]){if(clean(l.address)!==contract||l.removed===true)continue;const t=l.topics||[];if(t.length!==3||clean(t[0])!==TRANSFER_TOPIC||!/^0{24}[a-f0-9]{40}$/.test(clean(t[2]))||clean(t[2]).slice(-40)!==recipient)continue;if(!/^[a-f0-9]{64}$/.test(clean(l.data)))fail('INVALID_CHAIN_DATA');amount+=BigInt('0x'+clean(l.data));events++;}return {amount,events};}
function finalProof(order,fields){
 const paidAt=new Date(fields.block_time).getTime(),created=Date.parse(order.created_at),expiry=Date.parse(order.expires_at);
 if(!Number.isFinite(paidAt)||!Number.isFinite(created)||!Number.isFinite(expiry))fail('INVALID_CHAIN_DATA');
 const reason=paidAt<created?'PAYMENT_BEFORE_ORDER':paidAt>expiry?'PAYMENT_LATE':fields.atomic_amount!==String(order.usdt_atomic)?'PAYMENT_AMOUNT_MISMATCH':null;
 return {...fields,state:reason?'review':fields.finalized?'verified':'confirming',reason};
}
export function chainReader({fetcher=fetch,tronUrl='https://api.trongrid.io',tronKey='',ethereumUrl='https://ethereum-rpc.publicnode.com'}={}){
 const endpoint=(url)=>{let u;try{u=new URL(url);}catch{fail('RPC_UNAVAILABLE');}if(u.protocol!=='https:'||u.username||u.password)fail('RPC_UNAVAILABLE');return u;};
 async function json(url,body,headers={}){const r=await fetcher(url,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(12000)});if(!r.ok)fail('RPC_UNAVAILABLE');let d;try{d=await r.json();}catch{fail('RPC_UNAVAILABLE');}if(d.Error||d.error)fail('RPC_UNAVAILABLE');return d;}
 const tron=(path,body={})=>json(new URL(path,endpoint(tronUrl)).href,body,tronKey?{'TRON-PRO-API-KEY':tronKey}:{});
 let rpcId=0;const eth=async(method,params)=>{const d=await json(endpoint(ethereumUrl).href,{jsonrpc:'2.0',id:++rpcId,method,params});if(!('result'in d))fail('RPC_UNAVAILABLE');return d.result;};
 async function head(network){
  if(network==='TRC20'){const [g,b]=await Promise.all([tron('/wallet/getblockbynum',{num:0}),tron('/walletsolidity/getnowblock')]);if(g.blockID!==NETWORKS.TRC20.genesis)fail('WRONG_CHAIN');const n=b.block_header?.raw_data?.number;if(!Number.isSafeInteger(n))fail('RPC_UNAVAILABLE');return {block:n,genesis:g.blockID};}
  if(network==='ERC20'){const [id,g,b]=await Promise.all([eth('eth_chainId',[]),eth('eth_getBlockByNumber',['0x0',false]),eth('eth_getBlockByNumber',['finalized',false])]);if(id!=='0x1'||g?.hash?.toLowerCase()!==NETWORKS.ERC20.genesis)fail('WRONG_CHAIN');const n=Number(BigInt(b?.number||'-1'));if(!Number.isSafeInteger(n)||n<0)fail('RPC_UNAVAILABLE');return {block:n,genesis:g.hash};}fail('INVALID_NETWORK');
 }
 async function verify(order,input){
  const network=order.network,txid=txidFor(network,input),to=await addressFor(network,order.recipient_address);
  if(order.token_contract!==NETWORKS[network].contract||to.hex!==order.recipient_hex)fail('INVALID_INVOICE');
  const chain=await head(network);
  if(network==='ERC20'){
   const r=await eth('eth_getTransactionReceipt',[txid]);if(!r)return {state:'pending',confirmations:0,finalized:false};
   if(r.transactionHash?.toLowerCase()!==txid||r.status!=='0x1')return {state:'review',reason:'TRANSACTION_FAILED',finalized:false};
   const blockNum=Number(BigInt(r.blockNumber)),b=await eth('eth_getBlockByNumber',[r.blockNumber,false]);if(!b||b.hash?.toLowerCase()!==r.blockHash?.toLowerCase()||!b.transactions?.some(x=>(typeof x==='string'?x:x.hash)?.toLowerCase()===txid))fail('NON_CANONICAL_BLOCK');
   const transfer=transfers(r.logs,clean(NETWORKS.ERC20.contract),to.hex);if(!transfer.events)return {state:'review',reason:'OFFICIAL_USDT_NOT_RECEIVED',finalized:false};
   return finalProof(order,{network,txid,token_contract:NETWORKS.ERC20.contract,recipient_address:to.address,recipient_hex:to.hex,atomic_amount:transfer.amount.toString(),block_number:blockNum,block_hash:b.hash.toLowerCase(),block_time:new Date(Number(BigInt(b.timestamp))*1000).toISOString(),confirmations:Math.max(0,chain.block-blockNum+1),finalized:blockNum<=chain.block,chain_identity:NETWORKS.ERC20.genesis,finality:'ethereum_finalized'});
  }
  let [r,t]=await Promise.all([tron('/walletsolidity/gettransactioninfobyid',{value:txid}),tron('/walletsolidity/gettransactionbyid',{value:txid})]);let solid=!!r.id&&!!t.txID;
  if(!solid){[r,t]=await Promise.all([tron('/wallet/gettransactioninfobyid',{value:txid}),tron('/wallet/gettransactionbyid',{value:txid})]);if(!r.id||!t.txID)return {state:'pending',confirmations:0,finalized:false};}
  if(r.id!==txid||t.txID!==txid||r.result==='FAILED'||r.receipt?.result!=='SUCCESS'||t.ret?.some(x=>x.contractRet!=='SUCCESS'))return {state:'review',reason:'TRANSACTION_FAILED',finalized:false};
  const blockNum=r.blockNumber,b=await tron(solid?'/walletsolidity/getblockbynum':'/wallet/getblockbynum',{num:blockNum});if(!Number.isSafeInteger(blockNum)||!b.transactions?.some(x=>x.txID===txid))fail('NON_CANONICAL_BLOCK');
  const contract=await addressFor('TRC20',NETWORKS.TRC20.contract),transfer=transfers(r.log,contract.hex,to.hex);if(!transfer.events)return {state:'review',reason:'OFFICIAL_USDT_NOT_RECEIVED',finalized:false};
  return finalProof(order,{network,txid,token_contract:NETWORKS.TRC20.contract,recipient_address:to.address,recipient_hex:to.hex,atomic_amount:transfer.amount.toString(),block_number:blockNum,block_hash:b.blockID,block_time:new Date(b.block_header.raw_data.timestamp).toISOString(),confirmations:Math.max(0,chain.block-blockNum+1),finalized:solid&&blockNum<=chain.block,chain_identity:NETWORKS.TRC20.genesis,finality:'tron_solidified'});
 }
 async function discover(order){
  if(order.network==='ERC20'){const h=await head('ERC20'),start=Number(order.start_block),end=Math.min(h.block,start+4999);if(end<start)return [];const logs=await eth('eth_getLogs',[{fromBlock:'0x'+start.toString(16),toBlock:'0x'+end.toString(16),address:NETWORKS.ERC20.contract,topics:['0x'+TRANSFER_TOPIC,null,'0x'+order.recipient_hex.padStart(64,'0')]}]);return [...new Set((logs||[]).filter(x=>!x.removed).map(x=>x.transactionHash))].slice(0,10);}
  if(order.network==='TRC20'){const u=new URL('/v1/accounts/'+encodeURIComponent(order.recipient_address)+'/transactions/trc20',endpoint(tronUrl));u.search=new URLSearchParams({only_confirmed:'true',only_to:'true',contract_address:NETWORKS.TRC20.contract,min_timestamp:String(Date.parse(order.created_at)),max_timestamp:String(Date.parse(order.expires_at)),limit:'50'});const d=await json(u.href,undefined,tronKey?{'TRON-PRO-API-KEY':tronKey}:{});return [...new Set((d.data||[]).map(t=>t.transaction_id))].slice(0,10);}fail('INVALID_NETWORK');
 }
 return {head,verify,discover};
}
