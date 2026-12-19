import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {canReuseCourse} from '../dist/navigation.js';
import {renderBody,mountInlineLabs} from '../dist/course-content.js';
const source=await readFile(new URL('../dist/platform.js',import.meta.url),'utf8');
const store=()=>{const values=new Map();return {getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};};
const listeners={},app={innerHTML:''};let authOptions,actions=[],loaded=false,heartbeatCallback;
const location={href:'https://example.test/learn/#/auth/login',pathname:'/learn/',search:'',hash:'#/auth/login',replace(){throw Error('Unexpected full navigation');},reload(){throw Error('Unexpected manual reload');}};
const context=vm.createContext({beginTiming:()=>()=>{},URL,URLSearchParams,Date,JSON,Map,Promise,Error,structuredClone,AbortSignal,clearTimeout,setTimeout,clearInterval,setInterval:fn=>{heartbeatCallback=fn;return 1;},console,
 location,history:{replaceState(_,__,dest){location.href=dest;location.hash=new URL(dest).hash;}},sessionStorage:store(),localStorage:store(),navigator:{userAgent:'Synthetic test'},
 document:{body:{dataset:{}},querySelector:()=>app,addEventListener:()=>{}},window:{addEventListener:(n,f)=>listeners[n]=f,dispatchEvent:()=>{}},CustomEvent:class{},
 courses:[],accountReads:{clear(){}},clearVerifiedCourses(){},rememberVerifiedCourse(){},canUseVerifiedCourse(){return false;},configureAccessToken:()=>{},rememberLearningTarget:()=>{},learningTarget:()=>'#/catalog',authRoute:h=>h.startsWith('#/auth/'),publicAuthError:()=>'',mergeState:(_,a)=>a,
 config:{apiUrl:'https://example.test/api'},setCurriculum:()=>{},showAuthPage:async opts=>{authOptions=opts;},accessRequest:async()=>({courses:[{id:1}],sources:[]}),loadApp:async()=>{loaded=true;},
 fetch:async(_,opts)=>{const {action}=JSON.parse(opts.body);actions.push(action);return {ok:true,json:async()=>action==='status'?{profile:{id:'test',status:'active',role:'learner'},device:{}}:{state:{last:1,courses:{}},revision:1}};}
});
const executable=source.replace(/^import .*;\n/gm,'').replaceAll('import.meta.url',"'https://example.test/platform.js'").replace(/export /g,'').replace(/await import\([^)]*\)/g,'await loadApp()');
vm.runInContext(executable,context);await vm.runInContext('showGate()',context);
authOptions.onSession({access_token:'synthetic',expires_in:3600});await authOptions.onLogin();
assert.equal(location.hash,'#/catalog');assert.equal(loaded,true);assert.deepEqual(actions,['status','state_get']);context.document.hidden=true;await heartbeatCallback();assert.equal(actions.length,2);context.document.hidden=false;await heartbeatCallback();assert.equal(actions.filter(x=>x==='status').length,2);
const appSource=await readFile(new URL('../dist/app.js',import.meta.url),'utf8');
const saveStart=appSource.indexOf('let lastSavedState=');const saveEnd=appSource.indexOf('\nfunction record(',saveStart);let writes=0;
const saveContext=vm.createContext({JSON,state:{last:1,notes:{}},KEY:'synthetic',localStorage:{setItem:()=>writes++},window:{platform:{saveState:()=>writes++}},storageOk:true,toast:()=>{}});
vm.runInContext(appSource.slice(saveStart,saveEnd),saveContext);vm.runInContext('save(); save();',saveContext);assert.equal(writes,0);
vm.runInContext('state.notes.a="changed";save();save();',saveContext);assert.equal(writes,2);
const course={id:1,access:{expires_at:null}},previous={view:'course',course,pane:'concepts'},next={...previous,pane:'quiz'};
assert.equal(canReuseCourse(course,previous,next,1000,2000),true);assert.equal(canReuseCourse(course,previous,next,1000,31000),false);
assert.equal(canReuseCourse(course,{view:'catalog'},next,1000,2000),false);assert.equal(canReuseCourse({...course,access:{expires_at:new Date(1500).toISOString()}},previous,next,1000,2000),false);
const {document}=parseHTML('<html><body></body></html>');const body='<p>公式：R=E\\times M</p><table><tr><td>synthetic</td></tr></table>';
const first=renderBody(body,document),create=document.createElement;document.createElement=()=>{throw Error('Repeated DOM parsing');};assert.equal(renderBody(body,document),first);document.createElement=create;
let observer,requests=[];globalThis.IntersectionObserver=class{constructor(fn){this.fn=fn;observer=this;}observe(){}unobserve(){}disconnect(){}};
const fetchBefore=globalThis.fetch;globalThis.fetch=async(_,opts)=>{const data=JSON.parse(opts.body);requests.push(data.action);return Response.json(data.action==='labs'?{labs:[{id:'emergencyreserve',title:'Synthetic',fields:[],note:''},{id:'emergencyrunway',title:'Synthetic',fields:[],note:''}]}:{stats:[['result','10']]});};
const root=document.createElement('div');root.innerHTML='<div data-private-lab="emergencyreserve"></div><div data-private-lab="emergencyrunway"></div>';document.body.append(root);
mountInlineLabs(root,{courseId:1003});assert.equal(requests.length,0);
observer.fn([...root.children].map(target=>({target,isIntersecting:true})));
for(let i=0;i<30&&requests.filter(x=>x==='tool').length<2;i++)await new Promise(r=>setTimeout(r,5));
assert.equal(requests.filter(x=>x==='labs').length,1);assert.equal(requests.filter(x=>x==='tool').length,2);
globalThis.fetch=fetchBefore;delete globalThis.IntersectionObserver;
console.log('PASS login boots without refresh; route expiry bounds; render reuse; lazy labs coalesce schema requests');
