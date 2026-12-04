import {getLivePricing,getViewer} from './commerce-data.js?v=20261204-membership-ui2';
import {offersHTML} from './commerce-ui.js?v=20261204-membership-ui2';
import {config} from './config.js';
import {validatePricingCatalog,renderPricing} from './pricing-model.js?v=20261203-live8';
const targets=[...document.querySelectorAll('[data-pricing-kind]')];
if(targets.length){
 try{
  const catalog=await getLivePricing();
  for(const node of targets)node.innerHTML=renderPricing(catalog,node.dataset.pricingKind,node.dataset.pricingId||'');
  let viewer;try{viewer=await getViewer();}catch(e){for(const n of document.querySelectorAll('[data-pricing-status]'))n.textContent='个人权益读取失败，未开放商品选择：'+e.message;viewer=undefined;}
  if(viewer!==undefined)for(const node of targets)node.insertAdjacentHTML('beforeend',offersHTML(catalog,node.dataset.pricingKind,node.dataset.pricingId||'',viewer));
  if(viewer!==undefined)for(const n of document.querySelectorAll('[data-pricing-status]'))n.textContent='正式价格已与后台目录核对。支付服务尚未开放。';
 }catch{
  for(const n of document.querySelectorAll('[data-pricing-status]'))n.textContent='暂时无法刷新后台目录，以下保留最近发布的定价展示；购买服务尚未开放。';
 }
}
