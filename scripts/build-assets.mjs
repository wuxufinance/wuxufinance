import {build} from 'esbuild';
import {readFile,writeFile,readdir,rm} from 'node:fs/promises';
import {resolve,relative,dirname} from 'node:path';
const root=resolve('dist'),pages=[];let previous=[],previousManifest=[];try{previousManifest=JSON.parse(await readFile('content/asset-manifest.json','utf8'));}catch{}try{previous=JSON.parse(await readFile('content/asset-current.json','utf8'));}catch{}async function scan(dir){for(const e of await readdir(dir,{withFileTypes:true})){if(e.name==='assets')continue;const path=resolve(dir,e.name);if(e.isDirectory())await scan(path);else if(path.endsWith('.html'))pages.push(path);}}await scan(root);
const entries=new Set(),sourcePages=new Map();
const sourcePath=(path,url)=>url.startsWith('/wuxufinance/')?resolve(root,url.slice('/wuxufinance/'.length).split('?')[0]):resolve(dirname(path),url.split('?')[0]);
for(const path of pages){let html=await readFile(path,'utf8');html=html.replace(/(src|href)="[^"]*" data-source="([^"]*)"/g,(_,attr,source)=>attr+'="'+source+'"');sourcePages.set(path,html);
 for(const match of html.matchAll(/<(script|link)\b[^>]*?\b(src|href)="([^"#]+\.(?:js|css)(?:\?[^"#]*)?)"[^>]*>/g)){const url=match[3];if(/^(?:https?:|\/\/)/.test(url))continue;entries.add(sourcePath(path,url));}}
// Retain one previous generation for tabs opened before deployment.
const result=await build({entryPoints:[...entries],outdir:resolve(root,'assets'),bundle:true,splitting:true,format:'esm',minify:true,target:['es2022'],entryNames:'[name]-[hash]',chunkNames:'chunk-[hash]',assetNames:'asset-[hash]',metafile:true,legalComments:'none',plugins:[{name:'canonical-source-base',setup(b){b.onLoad({filter:/\.js$/},async args=>({contents:(await readFile(args.path,'utf8')).replaceAll('import.meta.url',JSON.stringify('https://wuxufinance.github.io/wuxufinance/'+relative(root,args.path).replaceAll('\\','/'))),loader:'js'}));}}]});
const outputs=new Map();for(const [path,info] of Object.entries(result.metafile.outputs))if(info.entryPoint)outputs.set(resolve(info.entryPoint.split('?')[0]),resolve(path));
for(const [path,html] of sourcePages){const next=html.replace(/<(script|link)\b[^>]*?\b(src|href)="([^"#]+\.(?:js|css)(?:\?[^"#]*)?)"[^>]*>/g,(tag,kind,attr,url)=>{if(/^(?:https?:|\/\/)/.test(url))return tag;const output=outputs.get(sourcePath(path,url));if(!output)throw Error('Missing output '+url);let href=relative(dirname(path),output).replaceAll('\\','/');if(!href.startsWith('.'))href='./'+href;return tag.replace(attr+'="'+url+'"',attr+'="'+href+'" data-source="'+url+'"');});await writeFile(path,next);}
const outputFiles=Object.keys(result.metafile.outputs).map(x=>relative(root,resolve(x)).replaceAll('\\','/'));
const unchanged=JSON.stringify(outputFiles)===JSON.stringify(previous);const older=unchanged?previousManifest.filter(p=>!previous.includes(p)):previous;const retained=[...new Set([...outputFiles,...older])];for(const name of await readdir(resolve(root,'assets')))if(!retained.includes('assets/'+name))await rm(resolve(root,'assets',name));
await writeFile('content/asset-current.json',JSON.stringify(outputFiles,null,2)+'\n');
await writeFile('content/asset-manifest.json',JSON.stringify(retained,null,2)+'\n');
const bytes=Object.values(result.metafile.outputs).reduce((n,x)=>n+x.bytes,0);console.log(JSON.stringify({entryPoints:entries.size,bundledFiles:outputFiles.length,bytes}));
