/* global window, indexedDB, caches, document */
(async()=>{
const {phase,expected,initial}=window.fixture;
const name='as4-native-fixture';
const readDb=async()=>{
 if(!(await indexedDB.databases()).some(d=>d.name===name))return null;
 return new Promise((resolve,reject)=>{
  const q=indexedDB.open(name);q.onerror=reject;
  q.onsuccess=()=>{const db=q.result;const tx=db.transaction('markers','readonly');const r=tx.objectStore('markers').get('value');r.onsuccess=()=>resolve(r.result);r.onerror=reject;tx.oncomplete=()=>db.close()};
 })
};
const inspect=async()=>{
 const db=await readDb(), keys=await caches.keys();
 const hit=keys.includes(name)?await (await caches.open(name)).match('/marker'):null;
 const workers=await navigator.serviceWorker.getRegistrations();
 return {local:localStorage.getItem(name),db:db??null,cache:hit?await hit.text():null,cacheExists:keys.includes(name),worker:workers.length,dbExists:(await indexedDB.databases()).some(d=>d.name===name)};
};
const empty=x=>x.local===null&&x.db===null&&x.cache===null&&!x.dbExists&&!x.cacheExists&&x.worker===0;
const present=x=>x.local===expected&&x.db===expected&&x.cache===expected&&x.dbExists&&x.cacheExists&&x.worker===1;
let ok, stage='initial', failure='none', checks={};
try{
 stage='inspect-initial'; const prior=await inspect(); checks.initial=initial; checks.initialEmpty=empty(prior);
 if(phase.startsWith('seed-')){
  if(!initial||!empty(prior))throw Error('nonempty seed');
  stage='localStorage'; localStorage.setItem(name,expected); checks.local=localStorage.getItem(name)===expected; stage='indexedDB';
  await new Promise((resolve,reject)=>{
   const q=indexedDB.open(name,1);q.onupgradeneeded=()=>q.result.createObjectStore('markers');q.onerror=reject;
   q.onsuccess=()=>{const db=q.result;const tx=db.transaction('markers','readwrite');tx.objectStore('markers').put(expected,'value');tx.oncomplete=()=>{db.close();resolve()};tx.onerror=reject};
  });
  checks.db=await readDb()===expected; stage='cache'; await (await caches.open(name)).put('/marker',new Response(expected)); checks.cache=await (await (await caches.open(name)).match('/marker')).text()===expected; stage='worker';
  await navigator.serviceWorker.register('/worker.js');await navigator.serviceWorker.ready;
  checks.worker=(await navigator.serviceWorker.getRegistrations()).length===1; stage='inspect-final'; ok=present(await inspect());
 }else if(phase.startsWith('empty-')||phase.startsWith('after-empty-')||phase.startsWith('audit-empty-'))ok=initial&&empty(prior);
 else ok=initial&&present(prior);
}catch(e){ok=false;failure=["Error","SecurityError","QuotaExceededError","InvalidStateError","TypeError","NotFoundError","UnknownError","AbortError","InvalidAccessError"].includes(e?.name)?e.name:"other";}
const r=await fetch('/report?phase='+encodeURIComponent(phase),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ok,stage,failure,checks})});
document.getElementById('status').textContent=(r.ok&&ok)?'Fixture PASS':'Fixture FAIL';
})().catch(()=>{document.getElementById('status').textContent='Fixture FAIL'});