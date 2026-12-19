// In-memory read coalescing only. Never persist entitlements, private content or tokens.
export class SessionReads {
 constructor(){this.owner=null;this.items=new Map();}
 clear(){this.items.clear();this.owner=null;}
 get(owner,key,loader,{ttl=0,force=false,now=Date.now}={}){
  if(!owner)return Promise.reject(Error('请先登录。'));
  if(owner!==this.owner){this.clear();this.owner=owner;}
  const prior=this.items.get(key);
  if(prior?.pending)return prior.pending;
  if(!force&&prior?.value!==undefined&&now()-prior.at>=0&&now()-prior.at<ttl)return Promise.resolve(prior.value);
  const entry={};this.items.set(key,entry);
  entry.pending=Promise.resolve().then(loader).then(value=>{
   if(this.owner!==owner||this.items.get(key)!==entry)throw Error('账户已切换，请重新读取。');
   entry.value=value;entry.at=now();entry.pending=null;return value;
  },error=>{if(this.items.get(key)===entry)this.items.delete(key);throw error;});
  return entry.pending;
 }
}
export const accountReads=new SessionReads();
export function accountOwner(platform){return platform?.sessionAvailable&&platform.profile?.status==='active'?platform.profile.id:null;}
