import {validateScope} from './commerce-validation.mjs';
const uuid=s=>{if(typeof s!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s))throw Error('用户或授权编号无效。');return s;};
const text=(s,max=1000)=>{if(typeof s!=='string'||s.length>max||/[<>]/.test(s))throw Error('请填写有效纯文本。');return s.trim();};
const expiry=s=>{if(s===null)return null;if(typeof s!=='string'||!Number.isFinite(Date.parse(s)))throw Error('INVALID_EXPIRY');return new Date(s).toISOString();};
export const accountActions=new Set(['account_details','account_overview','users_query','security_logs','user_permissions','user_status_set','user_role_set','entitlement_batch','entitlement_extend','entitlement_revoke','entitlement_revoke_batch']);
export function validateAccount(action,b){
 if(['account_details','account_overview'].includes(action))return {};
 if(action==='users_query'){
  const role=b.role||'',status=b.status||'';if(!['','admin','student'].includes(role)||!['','active','blocked','pending'].includes(status))throw Error('筛选条件无效。');
  const offset=b.offset??0;if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)throw Error('分页无效。');return {query:text(b.query||'',150),role,status,offset};
 }
 if(action==='user_permissions')return {user_id:uuid(b.user_id)};
 if(action==='security_logs')return b.user_id?{user_id:uuid(b.user_id)}:{};
 if(action==='user_status_set'){if(!['active','blocked'].includes(b.status))throw Error('账户状态无效。');return {user_id:uuid(b.user_id),status:b.status,note:text(b.note||'')};}
 if(action==='user_role_set'){if(!['admin','student'].includes(b.role))throw Error('账户角色无效。');return {user_id:uuid(b.user_id),role:b.role,note:text(b.note||''),reauthenticated:true};}
 if(action==='entitlement_batch'){
  if(!Array.isArray(b.user_ids)||!b.user_ids.length||b.user_ids.length>100||!['manual','internal'].includes(b.source))throw Error('授权对象或来源无效。');
  return {user_ids:[...new Set(b.user_ids.map(uuid))],source:b.source,request_key:uuid(b.request_key),scope:validateScope(b.scope),expires_at:expiry(b.expires_at),note:text(b.note||'')};
 }
 if(action==='entitlement_revoke_batch'){if(!Array.isArray(b.entitlement_ids)||!b.entitlement_ids.length||b.entitlement_ids.length>100)throw Error('授权编号无效。');return {entitlement_ids:[...new Set(b.entitlement_ids.map(uuid))],note:text(b.note||'')};}
 if(action==='entitlement_revoke')return {entitlement_id:uuid(b.entitlement_id),note:text(b.note||'')};
 if(action==='entitlement_extend')return {entitlement_id:uuid(b.entitlement_id),expires_at:expiry(b.expires_at),note:text(b.note||'')};
 throw Error('UNKNOWN_ACTION');
}
