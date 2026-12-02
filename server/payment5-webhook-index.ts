import {createStage5Handlers} from './payment-api.mjs';
Deno.serve(createStage5Handlers({url:Deno.env.get('SUPABASE_URL')!,key:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,environment:'production'}).webhook);
