import {writeFile} from 'node:fs/promises';
import {config} from '../dist/config.js';
import {validatePricingCatalog} from '../dist/pricing-model.js';
const r=await fetch(config.supabaseUrl+'/functions/v1/pricing-catalog',{signal:AbortSignal.timeout(20000)});
if(!r.ok)throw Error('Public pricing backend unavailable: '+r.status);
const c=validatePricingCatalog(await r.json());
const privateKeys=['created_by','updated_by','user_id','scope','payload','body','password','key_hash'];
function scan(v){if(!v||typeof v!=='object')return;for(const [k,x]of Object.entries(v)){if(privateKeys.includes(k))throw Error('Private field in public pricing export');scan(x);}}
scan(c);
await writeFile(new URL('../content/pricing-catalog.json',import.meta.url),JSON.stringify(c,null,2)+'\n');
console.log(JSON.stringify({series:c.series.length,publishedLessons:c.lessons.length,products:c.products.length,checkoutEnabled:c.checkout_enabled}));
