import {createOperationsHandler} from './operations-api.mjs';
import {liveRuntime} from './payments-live-runtime-index.ts';
Deno.serve(createOperationsHandler({url:Deno.env.get('SUPABASE_URL')!,key:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,performVerifiedAction:async(action,data)=>{if(action==='reverify'){await liveRuntime.run();await liveRuntime.payment.synchronize(data.id);return {queried:true};}await liveRuntime.run();return {worker_triggered:true,check_job_for_result:true};}}));
