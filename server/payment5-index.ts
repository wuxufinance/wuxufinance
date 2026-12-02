import {createStage5Handlers} from './payment-api.mjs';
// No mock adapter is imported here. No production merchant activation path exists in stage 5.
Deno.serve(createStage5Handlers({url:Deno.env.get('SUPABASE_URL')!,key:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,environment:'production'}).api);
