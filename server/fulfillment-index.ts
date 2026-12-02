import {createFulfillmentHandler} from './fulfillment-api.mjs';
// Read-only production queries. No mock adapter or worker activation path.
Deno.serve(createFulfillmentHandler({url:Deno.env.get('SUPABASE_URL')!,key:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,environment:'production'}));
