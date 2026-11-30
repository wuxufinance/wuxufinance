import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {inlineLabs,runInlineLab,privateLabIds} from '../dist/inline-labs.js';
import {wealthLabs} from '../dist/wealth-labs.js';
import {parseHTML} from 'linkedom';
import {renderBody} from '../dist/course-content.js';
const {document}=parseHTML('<html><body></body></html>');
for(const id of privateLabIds){
 assert(!wealthLabs[id]);assert.equal(inlineLabs[id].private,true);assert.equal(inlineLabs[id].run,undefined);
 assert.throws(()=>runInlineLab(id,{}),/服务端/);
 const html=renderBody('<p>互动工具：'+id+'</p>',document);assert(html.includes('data-private-lab="'+id+'"'));assert(!html.includes('<input'));
}
const client=await readFile(new URL('../dist/access-client.js',import.meta.url),'utf8');
assert(client.includes("cache:'no-store'"));assert(!client.includes('service_role'));
const platform=await readFile(new URL('../dist/platform.js',import.meta.url),'utf8');
for(const a of ['catalog','grade','download'])assert(platform.includes("accessRequest('"+a+"'"));
const renderer=await readFile(new URL('../dist/course-content.js',import.meta.url),'utf8');
assert(renderer.includes("accessRequest('labs'"));assert(renderer.includes("accessRequest('tool'"));assert(renderer.includes('run!==seq'));
const source=await readFile(new URL('../dist/wealth-labs.js',import.meta.url),'utf8');
for(const name of ['incomeStress','wealthAccumulation','wealthvariance:','wealthincomestress:','wealthcost:','wealthsinking:'])assert(!source.includes(name));
console.log(JSON.stringify({protectedTools:privateLabIds.size,publicExclusiveModelImplementations:0,serverChecksPerCalculation:true}));
// Deliberately public standalone endpoints cannot select arbitrary course models.
const {createAccessHandler}=await import('../server/access-api.mjs');let privilegedCalls=0;
const handler=createAccessHandler({url:'https://isolated.invalid',key:'isolated',fetcher:async()=>{privilegedCalls++;return Response.json({message:'COURSE_ACCESS_REQUIRED'},{status:403});},privateModels:{1002:{wealthbudget:{title:'Synthetic public tool',fields:[{key:'n',label:'Synthetic',min:0,max:10}],run:d=>[['Result',String(d.n)]]},wealthvariance:{fields:[],run:()=>[['PRIVATE','SENTINEL']]}}}});
const request=body=>new Request('https://isolated.invalid',{method:'POST',body:JSON.stringify(body)});
let response=await handler(request({action:'public_tool',tool_id:'household-budget',inputs:{n:3},course_id:99999}));assert.equal(response.status,200);assert.deepEqual((await response.json()).stats,[['Result','3']]);assert.equal(privilegedCalls,0);
assert.equal((await handler(request({action:'public_tool',tool_id:'wealthvariance',inputs:{}}))).status,404);
assert.equal((await handler(request({action:'public_tool',tool_id:'household-budget',inputs:{n:11}}))).status,400);
assert.equal((await handler(request({action:'tool',course_id:1002,tool_id:'wealthvariance',inputs:{}}))).status,403);assert.equal(privilegedCalls,1);
