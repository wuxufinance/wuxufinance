// Independent, read-only catalog. Never dispatches auth, purchase or payment actions.
export function createPricingHandler({url,key,fetcher=fetch}){
 const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'public, max-age=0, must-revalidate','Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,HEAD,OPTIONS','X-Content-Type-Options':'nosniff'};
 return async req=>{
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(!['GET','HEAD'].includes(req.method))return Response.json({code:'READ_ONLY_CATALOG'},{status:405,headers});
  try{
   const r=await fetcher(url+'/rest/v1/rpc/zb_public_pricing_catalog',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(5000)});
   if(!r.ok)throw Error('catalog unavailable');
   const data=await r.json();
   if(data.version!==1||data.stage!==1||data.currency!=='USDT'||typeof data.checkout_enabled!=='boolean'||!Array.isArray(data.products))throw Error('invalid catalog');
   return req.method==='HEAD'?new Response(null,{headers}):Response.json(data,{headers});
  }catch{return Response.json({code:'PRICING_UNAVAILABLE'},{status:503,headers});}
 };
}
