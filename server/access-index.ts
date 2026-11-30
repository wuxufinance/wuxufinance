// package-access.mjs injects the backed-up private teaching models into a private deployment directory.
import {createAccessHandler} from './access-api.mjs';
import {privateModels} from './private-course-models.mjs';
Deno.serve(createAccessHandler({url:Deno.env.get('SUPABASE_URL')!,key:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,privateModels}));

