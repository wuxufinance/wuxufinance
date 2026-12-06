import {config} from './config.js?v=20261206-wealth03';
import {api,platform} from './platform.js?v=20261206-wealth03';
import {accessRequest} from './access-client.js?v=20261206-wealth03';
import {validatePricingCatalog} from './pricing-model.js?v=20261206-wealth03';
import {validSKU} from './commerce-model.js?v=20261206-wealth03';
let pricing,viewer;
export function getLivePricing(force=false){if(force)pricing=null;return pricing??=fetch(config.supabaseUrl+'/functions/v1/pricing-catalog',{cache:'no-store',signal:AbortSignal.timeout(12000)}).then(async r=>{if(!r.ok)throw Error('商品价格读取失败，请稍后重试。');return validatePricingCatalog(await r.json());}).catch(e=>{pricing=null;throw e;});}
export function getViewer(force=false){if(force)viewer=null;if(!platform.sessionAvailable)return Promise.resolve(null);return viewer??=Promise.all([api('status'),accessRequest('summary'),api('state_get')]).then(([status,summary,saved])=>{if(status.profile.status!=='active')throw Error('账户暂不可用。');platform.profile=status.profile;return {profile:status.profile,summary,state:saved.state};}).catch(e=>{viewer=null;throw e;});}
export const purchaseURL=sku=>new URL('./purchase/?sku='+encodeURIComponent(sku),import.meta.url).href;
export function loginForPurchase(sku,register=false){if(!validSKU(sku))throw Error('商品不存在。');sessionStorage.setItem('wuxu-commerce-return',sku);return new URL('./learn/?return=purchase#/auth/'+(register?'register':'login'),import.meta.url).href;}
