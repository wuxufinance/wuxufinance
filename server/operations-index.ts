import {createOperationsHandler} from './operations-api.mjs';
Deno.serve(createOperationsHandler({url:Deno.env.get('SUPABASE_URL')!,key:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!}));
