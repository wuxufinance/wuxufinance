import {config} from './config.js';
import {validatePricingCatalog,renderPricing} from './pricing-model.js?v=20261129-pricing1';
const targets=[...document.querySelectorAll('[data-pricing-kind]')];
if(targets.length){
 try{
  const r=await fetch(config.supabaseUrl+'/functions/v1/pricing-catalog',{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('目录读取失败');
  const catalog=validatePricingCatalog(await r.json());
  for(const node of targets)node.innerHTML=renderPricing(catalog,node.dataset.pricingKind,node.dataset.pricingId||'');
  for(const n of document.querySelectorAll('[data-pricing-status]'))n.textContent='正式价格已与后台目录核对。购买服务尚未开放。';
 }catch{
  for(const n of document.querySelectorAll('[data-pricing-status]'))n.textContent='暂时无法刷新后台目录，以下保留最近发布的定价展示；购买服务尚未开放。';
 }
}
