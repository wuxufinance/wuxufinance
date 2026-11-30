import {createOrderHandler} from './order-api.mjs';
Deno.serve(createOrderHandler({url:Deno.env.get('SUPABASE_URL')!,key:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!}));
