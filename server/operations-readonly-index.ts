import {createReadonlyOperationsHandler} from './operations-readonly-api.mjs';
Deno.serve(createReadonlyOperationsHandler({url:Deno.env.get('SUPABASE_URL')!,key:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!}));
