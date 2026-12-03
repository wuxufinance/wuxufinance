// No payment, wallet or refund execution. All processing requires an isolated backend.
export function createFulfillmentService({rpc,environment='production',revalidate}={}){
 const requireTest=()=>{if(!['isolated_test','live'].includes(environment)||typeof revalidate!=='function')throw Error('FULFILLMENT_CLOSED');};
 const command=async(actor,session,action,data={})=>{
  if(action==='admin_retry'&&!['isolated_test','live'].includes(environment))throw Error('FULFILLMENT_CLOSED');
  return rpc('zb_fulfill6_command',{p_actor:actor,p_session:session,p_action:action,p_data:data});
 };
 async function drain(){
  requireTest();const jobs=await rpc('zb_fulfill6_due',{});const results=[];
  for(const j of jobs){try{await revalidate(j.request_id);results.push(await rpc('zb_fulfill6_process',{p_job:j.id}));}catch{results.push(await rpc('zb_fulfill6_recheck_failed',{p_job:j.id}));}}
  try{await rpc('zb_fulfill6_notify',{});}catch{/* Durable business events remain available for notification retry. */}
  return {results};
 }
 return {command,drain};
}
