import {NETWORKS,TRANSFER_TOPIC,addressFor,txidFor} from './usdt-chain.mjs';
import {PAYMENT_NETWORKS,paymentError} from './payment-service.mjs';
const clean=s=>String(s||'').toLowerCase().replace(/^0x/,'');
const safeInt=v=>{let n;try{n=Number(typeof v==='string'?BigInt(v):v);}catch{paymentError('INVALID_CHAIN_EVIDENCE');}if(!Number.isSafeInteger(n)||n<0)paymentError('INVALID_CHAIN_EVIDENCE');return n;};
// Read-only receipts, token metadata and finalized blocks. Never signs/broadcasts transactions.
export function createTransferReader({ethereumUrl,tronUrl,tronKey='',fetcher=fetch,policy={TRC20:'tron_solidified',ERC20:'ethereum_finalized'}}={}){
 let id=0;
 const endpoint=url=>{let u;try{u=new URL(url);}catch{paymentError('CHAIN_RPC_NOT_CONFIGURED');}if(u.protocol!=='https:'||u.username||u.password)paymentError('CHAIN_RPC_NOT_CONFIGURED');return u;};
 const json=async(url,body,headers={})=>{const r=await fetcher(url,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});if(!r.ok)paymentError('CHAIN_RPC_UNAVAILABLE');const d=await r.json();if(d.error||d.Error)paymentError('CHAIN_RPC_UNAVAILABLE');return d;};
 const eth=async(method,params)=>{const d=await json(endpoint(ethereumUrl).href,{jsonrpc:'2.0',id:++id,method,params});if(!Object.hasOwn(d,'result'))paymentError('CHAIN_RPC_UNAVAILABLE');return d.result;};
 const tron=(path,data)=>json(new URL(path,endpoint(tronUrl)).href,data,tronKey?{'TRON-PRO-API-KEY':tronKey}:{});
 async function metadata(network){
  if(network==='ERC20'){
   if(policy.ERC20!=='ethereum_finalized')paymentError('FINALITY_POLICY_UNVERIFIED');
   const [chain,genesis,decimals,finalized]=await Promise.all([eth('eth_chainId',[]),eth('eth_getBlockByNumber',['0x0',false]),eth('eth_call',[{to:NETWORKS.ERC20.contract,data:'0x313ce567'},'finalized']),eth('eth_getBlockByNumber',['finalized',false])]);
   if(chain!=='0x1'||genesis?.hash?.toLowerCase()!==NETWORKS.ERC20.genesis)paymentError('WRONG_CHAIN');if(safeInt(decimals)!==6)paymentError('TOKEN_PRECISION_MISMATCH');
   return {network,contract:NETWORKS.ERC20.contract,decimals:6,finality:policy.ERC20,finalized_block:safeInt(finalized?.number),genesis:genesis.hash};
  }
  if(network==='TRC20'){
   if(policy.TRC20!=='tron_solidified')paymentError('FINALITY_POLICY_UNVERIFIED');
   const [genesis,decimals,solid]=await Promise.all([tron('/wallet/getblockbynum',{num:0}),tron('/wallet/triggerconstantcontract',{owner_address:NETWORKS.TRC20.contract,contract_address:NETWORKS.TRC20.contract,function_selector:'decimals()',visible:true}),tron('/walletsolidity/getnowblock',{})]);
   if(genesis?.blockID!==NETWORKS.TRC20.genesis)paymentError('WRONG_CHAIN');if(decimals.result?.result!==true||safeInt('0x'+decimals.constant_result?.[0])!==6)paymentError('TOKEN_PRECISION_MISMATCH');
   return {network,contract:NETWORKS.TRC20.contract,decimals:6,finality:policy.TRC20,finalized_block:safeInt(solid.block_header?.raw_data?.number),genesis:genesis.blockID};
  }paymentError('INVALID_NETWORK');
 }
 async function events({network,tx_hash,recipient}){
  if(!PAYMENT_NETWORKS[network])paymentError('INVALID_NETWORK');const tx=txidFor(network,tx_hash),address=await addressFor(network,recipient),meta=await metadata(network);let receipt,block,logs,block_number,finalized;
  if(network==='ERC20'){
   receipt=await eth('eth_getTransactionReceipt',[tx]);if(!receipt)return [];
   if(receipt.transactionHash?.toLowerCase()!==tx||receipt.status!=='0x1')paymentError('TRANSACTION_FAILED');
   block_number=safeInt(receipt.blockNumber);block=await eth('eth_getBlockByNumber',[receipt.blockNumber,false]);
   if(!block||block.hash?.toLowerCase()!==receipt.blockHash?.toLowerCase()||safeInt(block.number)!==block_number||!block.transactions?.some(t=>(typeof t==='string'?t:t.hash)?.toLowerCase()===tx))paymentError('CHAIN_REORG');
   logs=receipt.logs;finalized=block_number<=meta.finalized_block;
  }else{
   let [r,t]=await Promise.all([tron('/walletsolidity/gettransactioninfobyid',{value:tx}),tron('/walletsolidity/gettransactionbyid',{value:tx})]);finalized=!!r.id&&!!t.txID;
   if(!finalized){[r,t]=await Promise.all([tron('/wallet/gettransactioninfobyid',{value:tx}),tron('/wallet/gettransactionbyid',{value:tx})]);if(!r.id||!t.txID)return [];}
   if(r.id!==tx||t.txID!==tx||r.result==='FAILED'||r.receipt?.result!=='SUCCESS'||!Array.isArray(t.ret)||!t.ret.length||t.ret.some(x=>x.contractRet!=='SUCCESS'))paymentError('TRANSACTION_FAILED');
   receipt=r;block_number=safeInt(r.blockNumber);block=await tron(finalized?'/walletsolidity/getblockbynum':'/wallet/getblockbynum',{num:block_number});
   if(safeInt(block.block_header?.raw_data?.number)!==block_number||!block.transactions?.some(t=>t.txID===tx))paymentError('CHAIN_REORG');
   logs=r.log;finalized=finalized&&block_number<=meta.finalized_block;
  }
  if(!Array.isArray(logs))paymentError('INVALID_CHAIN_EVIDENCE');
  const contract=network==='ERC20'?clean(meta.contract):(await addressFor(network,meta.contract)).hex;
  const result=[];for(const [i,log]of logs.entries()){
   if(clean(log.address)!==contract)continue;
   if(log.removed===true)paymentError('CHAIN_REORG');const topics=log.topics||[];
   if(topics.length!==3||clean(topics[0])!==TRANSFER_TOPIC||!/^0{24}[a-f0-9]{40}$/.test(clean(topics[2]))||clean(topics[2]).slice(-40)!==address.hex)continue;
   if(!/^[a-f0-9]{64}$/.test(clean(log.data)))paymentError('INVALID_CHAIN_EVIDENCE');
   if(network==='ERC20'&&(log.transactionHash?.toLowerCase()!==tx||log.blockHash?.toLowerCase()!==block.hash.toLowerCase()))paymentError('CHAIN_REORG');
   const amount=BigInt('0x'+clean(log.data));if(amount<=0n)continue;
   result.push({network,tx_hash:tx,event_index:network==='ERC20'?safeInt(log.logIndex):i,contract:meta.contract,recipient:address.address,amount_atomic:amount.toString(),decimals:6,success:true,block_number,block_hash:network==='ERC20'?block.hash.toLowerCase():block.blockID,block_time:new Date(network==='ERC20'?safeInt(block.timestamp)*1000:safeInt(block.block_header.raw_data.timestamp)).toISOString(),canonical:true,finalized,finality:meta.finality});
  }
  if(!result.length)paymentError('OFFICIAL_USDT_EVENT_NOT_FOUND');return result;
 }
 return {metadata,events};
}
