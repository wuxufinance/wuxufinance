import {createPricingHandler} from './pricing-api.mjs';
Deno.serve(createPricingHandler({url:Deno.env.get('SUPABASE_URL')!,key:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!}));
