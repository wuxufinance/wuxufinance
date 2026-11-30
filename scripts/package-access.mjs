// Package only into a private directory outside this public repository.
import {readFile,writeFile,mkdir,realpath} from 'node:fs/promises';
import {resolve,relative,isAbsolute} from 'node:path';
const [modelsArg,outArg]=process.argv.slice(2);
if(!modelsArg||!outArg)throw Error('Usage: node scripts/package-access.mjs /private/private-course-models.mjs /private/deployment');
const root=await realpath(new URL('..',import.meta.url)),models=await realpath(resolve(modelsArg));
const inside=p=>{const r=relative(root,p);return !r||(!r.startsWith('..')&&!isAbsolute(r));};
if(inside(models)||inside(resolve(outArg)))throw Error('Private input and deployment output must be outside the public checkout.');
await mkdir(resolve(outArg),{recursive:true,mode:0o700});const out=await realpath(resolve(outArg));
if(inside(out))throw Error('Output resolves into the public checkout.');
const source=await readFile(models,'utf8');
if(!source.includes('privateModels')||/sb_secret_|BEGIN (RSA |EC )?PRIVATE KEY/.test(source))throw Error('Expected a private teaching-model module without credentials.');
for(const name of ['access-api.mjs','access-index.ts'])await writeFile(resolve(out,name),await readFile(new URL('../server/'+name,import.meta.url)),{mode:0o600});
await writeFile(resolve(out,'private-course-models.mjs'),source,{mode:0o600});
console.log(JSON.stringify({packaged:true,privateModelsBundled:true,publicCheckoutModified:false}));
