import {getLivePricing,getViewer} from './commerce-data.js?v=20261204-status-ui3';
import {offersHTML} from './commerce-ui.js?v=20261204-status-ui3';
import {config} from './config.js';
import {validatePricingCatalog,renderPricing} from './pricing-model.js?v=20261203-live8';
const targets=[...document.querySelectorAll('[data-pricing-kind]')];
if(targets.length){
 try{
  const catalog=await getLivePricing();
  for(const node of targets)node.innerHTML=renderPricing(catalog,node.dataset.pricingKind,node.dataset.pricingId||'');
  let viewer;try{viewer=await getViewer();}catch(e){for(const n of document.querySelectorAll('[data-pricing-status]'))n.textContent='个人权益读取失败，未开放商品选择：'+e.message;viewer=undefined;}
  if(viewer!==undefined)for(const node of targets)node.insertAdjacentHTML('beforeend',offersHTML(catalog,node.dataset.pricingKind,node.dataset.pricingId||'',viewer));
  if(viewer!==undefined)for(const n of document.querySelectorAll('[data-pricing-status]'))n.textContent=catalog.checkout_enabled?'正式价格已与后台目录核对。购买状态以商品页面和服务端校验为准。':'正式价格已与后台目录核对。支付服务尚未开放。';
 }catch{
  for(const n of document.querySelectorAll('[data-pricing-status]'))n.textContent='暂时无法刷新后台目录，以下为最近发布的价格。当前商品状态尚未核实，请刷新后再购买。';
 }
}
