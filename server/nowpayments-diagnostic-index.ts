import {createNowpaymentsDiagnostic} from './nowpayments-diagnostic.mjs';
// Only the existing merchant IPN secret is read. No API key, database key or live-mode switch.
Deno.serve(createNowpaymentsDiagnostic({secret:Deno.env.get('NOWPAYMENTS_IPN_SECRET'),logger:event=>console.info(JSON.stringify(event))}));
