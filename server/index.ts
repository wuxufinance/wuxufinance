import {createHandler} from './api.mjs';
Deno.serve(createHandler({
  url:Deno.env.get('SUPABASE_URL')!,
  key:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  financeSettings:{nowpaymentsKey:Deno.env.get('NOWPAYMENTS_API_KEY'),providerMode:Deno.env.get('NOWPAYMENTS_ENV')||'live',callbackUrl:'https://rplkepzclatvshvzjejz.supabase.co/functions/v1/payment-webhook',mode:Deno.env.get('USDT_PAYMENTS_MODE')||'off',merchantReady:Deno.env.get('USDT_MERCHANT_READY')==='true',tronUrl:Deno.env.get('TRON_RPC_URL'),tronKey:Deno.env.get('TRONGRID_API_KEY'),ethereumUrl:Deno.env.get('ETHEREUM_RPC_URL')},
  allowedOrigins:['https://wuxufinance.github.io','http://127.0.0.1:4173','http://localhost:4173']
}));
