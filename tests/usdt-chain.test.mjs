// Deterministic protocol records generated here are never sent to mainnet or credited.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {chainReader,NETWORKS,TRANSFER_TOPIC,tronAddressFromHex,addressFor} from '../server/usdt-chain.mjs';
let checks=0;const check=(v,s)=>{assert(v,s);checks++;};
const tx=randomBytes(32).toString('hex'),recipient=randomBytes(20).toString('hex'),blockHash=randomBytes(32).toString('hex'),stamp=1795910400000;
const tron=await tronAddressFromHex(recipient),tronContract=(await addressFor('TRC20',NETWORKS.TRC20.contract)).hex;
function setup(network,change={}){
 const id=(network==='ERC20'?'0x':'')+tx,order={network,recipient_address:network==='ERC20'?'0x'+recipient:tron,recipient_hex:recipient,token_contract:NETWORKS[network].contract,usdt_atomic:'10000000',created_at:new Date(stamp-60000).toISOString(),expires_at:new Date(stamp+60000).toISOString(),start_block:10};
 const log={address:network==='ERC20'?NETWORKS.ERC20.contract:tronContract,topics:[(network==='ERC20'?'0x':'')+TRANSFER_TOPIC,'0'.repeat(64),(network==='ERC20'?'0x':'')+recipient.padStart(64,'0')],data:'0'.repeat(64-7)+'0989680',...change.log};
 const fetcher=async(url,opts)=>{const u=new URL(url),q=JSON.parse(opts.body||'{}');let result;
  if(network==='ERC20'){
   if(q.method==='eth_chainId')result=change.chainId||'0x1';
   if(q.method==='eth_getBlockByNumber')result=q.params[0]==='0x0'?{hash:change.genesis||NETWORKS.ERC20.genesis}:q.params[0]==='finalized'?{number:change.unfinalized?'0xa':'0x14',hash:'0x'+blockHash}:{number:'0xb',hash:'0x'+blockHash,timestamp:'0x'+(stamp/1000).toString(16),transactions:[id]};
   if(q.method==='eth_getTransactionReceipt')result=change.missing?null:{transactionHash:id,status:change.failed?'0x0':'0x1',blockNumber:'0xb',blockHash:change.reorg?'0x'+'f'.repeat(64):'0x'+blockHash,logs:[log]};
   return Response.json({jsonrpc:'2.0',id:q.id,result});
  }
  if(u.pathname==='/wallet/getblockbynum'&&q.num===0)result={blockID:change.genesis||NETWORKS.TRC20.genesis};
  else if(u.pathname.endsWith('/getnowblock'))result={blockID:blockHash,block_header:{raw_data:{number:change.unfinalized?10:20,timestamp:stamp}}};
  else if(u.pathname.endsWith('/gettransactioninfobyid'))result=change.missing||(change.unfinalized&&u.pathname.includes('walletsolidity'))?{}:{id:tx,blockNumber:11,blockTimeStamp:stamp,receipt:{result:change.failed?'REVERT':'SUCCESS'},log:[log]};
  else if(u.pathname.endsWith('/gettransactionbyid'))result=change.missing||(change.unfinalized&&u.pathname.includes('walletsolidity'))?{}:{txID:tx,ret:[{contractRet:'SUCCESS'}]};
  else if(u.pathname.endsWith('/getblockbynum'))result={blockID:blockHash,block_header:{raw_data:{number:11,timestamp:stamp}},transactions:change.reorg?[]:[{txID:tx}]};
  else throw Error('Unexpected read-only method');return Response.json(result);
 };
 return {order,id,reader:chainReader({fetcher})};
}
for(const network of ['TRC20','ERC20']){
 let t=setup(network),p=await t.reader.verify(t.order,t.id);check(p.state==='verified'&&p.finalized&&p.atomic_amount==='10000000','valid official USDT final receipt '+network);
 for(const c of [{missing:true},{failed:true},{unfinalized:true},{log:{address:'a'.repeat(40)}},{log:{topics:[TRANSFER_TOPIC,'0'.repeat(64),'0'.repeat(64)]}},{log:{data:'0'.repeat(63)+'1'}}]){t=setup(network,c);p=await t.reader.verify(t.order,t.id);check(p.state!=='verified','wrong/missing/nonfinal receipt does not verify '+network);}
 for(const c of [{genesis:'wrong-genesis'},{reorg:true}]){t=setup(network,c);let failed=false;try{await t.reader.verify(t.order,t.id);}catch{failed=true;}check(failed,'wrong chain or noncanonical receipt refused '+network);}
 t=setup(network);p=await t.reader.verify({...t.order,created_at:new Date(stamp+1000).toISOString()},t.id);check(p.state==='review'&&p.reason==='PAYMENT_BEFORE_ORDER','historical payment cannot pay a new invoice '+network);
 t=setup(network);p=await t.reader.verify({...t.order,expires_at:new Date(stamp-1000).toISOString()},t.id);check(p.state==='review'&&p.reason==='PAYMENT_LATE','late payment held for review '+network);
}
console.log(JSON.stringify({isolatedChainChecks:checks,networks:['TRC20','ERC20'],broadcasts:0}));
