// Bounded, memory-only diagnostics. No identities, URLs, search text or form values.
const records=[];const allowed=new Set(['boot','render','course','labs','tool','account','search','longtask']);
export function recordTiming(kind,duration,ok=true){if(!allowed.has(kind)||!Number.isFinite(duration))return;records.push({kind,ms:Math.round(Math.max(0,duration)),ok:!!ok});if(records.length>200)records.shift();}
export function performanceSummary(){return Object.fromEntries([...allowed].map(kind=>{const rows=records.filter(r=>r.kind===kind),times=rows.map(r=>r.ms).sort((a,b)=>a-b);return [kind,{count:rows.length,failures:rows.filter(r=>!r.ok).length,p50:times[Math.floor(times.length*.5)]??0,p95:times[Math.min(times.length-1,Math.floor(times.length*.95))]??0}];}));}
export function beginTiming(kind){const start=globalThis.performance?.now?.()??Date.now();return ok=>recordTiming(kind,(globalThis.performance?.now?.()??Date.now())-start,ok);}
export function installDiagnostics(){if(typeof PerformanceObserver!=='undefined')try{new PerformanceObserver(list=>{for(const r of list.getEntries())recordTiming('longtask',r.duration);}).observe({type:'longtask',buffered:true});}catch{}Object.defineProperty(window,'wuxuPerformance',{value:performanceSummary,configurable:true});}
export function debounce(fn,ms=180){let timer;const run=(...args)=>{clearTimeout(timer);timer=setTimeout(()=>fn(...args),ms);};run.cancel=()=>clearTimeout(timer);return run;}
export function buildSearchIndex(courses,makeLink){return courses.flatMap(c=>[{course:c,title:c.title,desc:c.subtitle,text:(c.title+c.subtitle+c.keywords.join(' ')).toLowerCase(),link:makeLink(c)},...c.sections.map(s=>({course:c,title:s.title,desc:s.body.replace(/<[^>]+>/g,'').slice(0,60)+'…',text:(s.title+s.body+(s.formula||'')).toLowerCase(),link:makeLink(c,'concepts',s.id)}))]);}
export function idleTask(fn){if(globalThis.navigator?.connection?.saveData||globalThis.navigator?.connection?.effectiveType==='2g')return;return globalThis.requestIdleCallback?requestIdleCallback(fn,{timeout:2500}):setTimeout(fn,700);}
export function routeKey(route){return route.view==='course'?[route.course.id,route.course.revision,route.pane].join(':'):null;}
function fieldKey(n,i){const lab=n.closest('[data-private-lab],[data-inline-lab]');return lab?(lab.dataset.privateLab||lab.dataset.inlineLab)+':'+n.name:n.id||((n.form?.id||'form')+':'+n.name+':'+i);}
export class PaneMemory{
 constructor(limit=6){this.limit=limit;this.entries=new Map();}
 save(key,root,y){if(!key||!root)return;const values=[...root.querySelectorAll('input,select,textarea')].filter(n=>!['password','file'].includes(n.type)).map((n,i)=>({key:fieldKey(n,i),value:n.value,checked:n.checked}));const units=[...root.querySelectorAll('[data-unit]')].filter(n=>!n.querySelector('.deferred-unit')).map(n=>n.dataset.unit);this.entries.delete(key);this.entries.set(key,{values,units,y});while(this.entries.size>this.limit)this.entries.delete(this.entries.keys().next().value);}
 restore(key,root){const entry=this.entries.get(key);if(!entry||!root)return null;[...root.querySelectorAll('input,select,textarea')].filter(n=>!['password','file'].includes(n.type)).forEach((n,i)=>{const v=entry.values.find(v=>v.key===fieldKey(n,i));if(v){n.value=v.value;if('checked'in n)n.checked=v.checked;}});return entry.y;}
}

// One deferred reading unit per frame. Detached routes are discarded before work.
export function createReadingQueue(schedule=fn=>globalThis.requestAnimationFrame?requestAnimationFrame(fn):setTimeout(fn,0)){
 const tasks=new Map();let pending=false;
 function tick(){pending=false;for(const[node,hydrate]of tasks){tasks.delete(node);if(!node.isConnected)continue;hydrate(node);break;}if(tasks.size){pending=true;schedule(tick);}}
 return (node,hydrate)=>{if(!node||tasks.has(node))return;tasks.set(node,hydrate);if(!pending){pending=true;schedule(tick);}};
}
export const queueReading=createReadingQueue();
