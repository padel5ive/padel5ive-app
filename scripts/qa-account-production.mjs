import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {handleAccount} from '../netlify/helpers/account-store.mjs';
// Strong-read ETag model: the await boundary introduces concurrent races.
// No production users, tokens or tournament records are used.
export class MemoryBlobs {
 #map=new Map();
 async getWithMetadata(key){await Promise.resolve();return structuredClone(this.#map.get(key)||null)}
 async setJSON(key,data,opts={}){
  await Promise.resolve();
  const prior=this.#map.get(key);
  if(opts.onlyIfNew&&prior||opts.onlyIfMatch&&prior?.etag!==opts.onlyIfMatch)return {modified:false};
  const etag=randomUUID();this.#map.set(key,{data:structuredClone(data),etag});return {modified:true,etag};
 }
 async delete(key){this.#map.delete(key)}
}
const store=new MemoryBlobs();
function client(label,ip){
 let cookie='';
 return async (action,arg={},expected=200)=>{
  const request=new Request('https://padel5ive.netlify.app/api/account',{method:'POST',headers:{'x-p5-app':'match-control','Content-Type':'application/json',cookie},body:JSON.stringify({action,deviceLabel:label,...arg})});
  const res=await handleAccount(request,store,{ip});
  if(res.headers.has('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];
  const out=await res.json();
  assert.equal(res.status,expected,action+' '+String(out.error||''));return out;
 };
}
const a=client('iPad','10.1.1.1'),b=client('iPhone','10.1.1.2'),other=client('Mac','10.1.1.3'),guest=client('Guest','10.1.1.4');
const creds={username:'qa.user',password:randomUUID()};
const uid=(await a('create',creds)).profile.uid;
await b('login',{...creds,password:randomUUID()},403);
assert.equal((await b('login',creds)).profile.uid,uid);
await other('create',{...creds,username:'other'});
const make=(data={version:24,session:'Intense',roster:[],rounds:[],stage:'registration'})=>({id:randomUUID(),rev:0,op:randomUUID(),kind:'u',data});
const r=make(),id=r.id,first=await a('save',r);
assert.equal(first.rev,1);assert.equal((await a('save',r)).rev,1);
assert.equal((await b('history')).sessions[0].title,'Intense');
assert.equal((await other('history')).sessions.length,0);
await other('read',{id},404);
assert.equal((await b('read',{id})).editing,false);
await b('save',{...r,rev:1,op:randomUUID()},409);
r.data.stage='stage1';r.data.rounds=[{matches:[{score:[3,2],confirmed:true}]}];
const ref={id:'test-result',token:'A'.repeat(48),revision:1};
const updated=await a('save',{...r,rev:1,op:randomUUID(),resultRef:ref});
assert.equal(updated.rev,2);
const act=await b('take',{id,rev:2,op:randomUUID()});
assert.deepEqual(act.data,r.data);assert.deepEqual(act.resultRef,ref);assert(act.editing);
await a('save',{...r,rev:2,op:randomUUID()},409);
await a('save',{...r,rev:3,op:randomUUID()},409);
const r2=make({...r.data,session:'Independent tournament'});await a('save',r2);
// Two simultaneous writes to different events must not overwrite each other.
const [ar,br]=await Promise.all([a('save',{...r2,rev:1,op:randomUUID()}),b('save',{...r,rev:3,op:randomUUID(),resultRef:ref})]);assert.equal(ar.rev,2);assert.equal(br.rev,4);
// Race for ownership: exactly one conditional transition is accepted.
const races=await Promise.all([a('take',{id,rev:4,op:randomUUID()}).then(()=>true,()=>false),b('take',{id,rev:4,op:randomUUID()}).then(()=>true,()=>false)]);
assert.equal(races.filter(Boolean).length,1);
const editor=races[0]?a:b;
const {invite}=await editor('share',{id,rev:5,op:randomUUID()});
const viewer=await guest('watch',{code:invite});assert.deepEqual(viewer.data,r.data);assert(!viewer.resultRef);assert(!viewer.editing);
await guest('take',{id,rev:6,op:randomUUID()},401);
await editor('share',{id,rev:6,op:randomUUID(),disable:true});
await guest('watch',{code:invite},404);
// Identical imported archives skip duplicates. UI changes don't duplicate scores.
const imp=make({...r.data,session:'Existing local history',stage:'champion'});
await a('import',imp);assert((await a('import',{...imp,id:randomUUID(),op:randomUUID(),data:{...imp.data,ui:{modal:null},viewRound:2}})).duplicate);
const different=await a('import',{...imp,id:randomUUID(),op:randomUUID(),data:{...imp.data,rounds:[{matches:[{score:[4,1],confirmed:true}]}]}});
assert(!different.duplicate);
for(const kind of ['v','c']){
 const p={...make(),kind,data:{setup:{sessionName:'Showdown',competitionFormat:kind==='v'?'individual':'classic'},schedule:[],stage:'stage1'}};
 await b('import',p);assert.equal((await a('read',{id:p.id})).title,'Showdown');
}
const list=(await a('history')).sessions;assert.equal(list.length,6);
const devices=(await a('devices')).devices;assert.equal(devices.length,2);
await a('removeDevice',{id:devices.find(x=>x.label==='iPhone').id});
await b('read',{id},401);await b('login',creds);
const pass=randomUUID();await a('password',{password:pass,old:creds.password});
await b('history',{},401);await b('login',creds,403);await b('login',{...creds,password:pass});
await b('logout');await b('read',{id},401);
assert.equal((await a('history')).sessions.length,6);
for(const file of ['index.html','modes/unified/index.html','modes/club-match/index.html','modes/club-match/v097/index.html']){
 const html=fs.readFileSync('public/'+file,'utf8');
 assert(html.includes('/account/core.js?v=2'),file+' account bootstrap missing');
 assert(html.includes('pwa-register.js'),file+' PWA registration missing');
}
assert(fs.readFileSync('public/modes/unified/index.html','utf8').includes('P5PublicResults.showPublish(s)'));
assert(fs.readFileSync('public/modes/club-match/v097/index.html','utf8').includes("fetch('/api/results'"));
console.log('PASS account production: login, identity isolation, race fencing, simultaneous different events, viewer secrecy, JSON and legacy duplicate protection, share reference, revoke, logout, PWA and native share hooks');

// Run the real browser comparator without any user data or network requests.
// Mixed order reproduces the imported history shown on iPad.
const orderContext={URLSearchParams,location:{search:'',pathname:'/'},document:{documentElement:{classList:{add(){}}}},window:{addEventListener(){}},localStorage:{getItem(){return null}}};
vm.runInNewContext(fs.readFileSync('public/account/core.js','utf8'),orderContext);
const order=orderContext.window.P5Account.historyOrder;
const historyFixture=[
 {id:'sis',date:'2026-12-03',time:'',updated:8,past:true},
 {id:'jubilee',date:'2026-11-14',time:'',updated:7,past:true},
 {id:'utara2',date:'2026-12-02',time:'19:00',updated:6,past:true},
 {id:'utara9',date:'2026-12-09',time:'19:00',updated:5,past:true},
 {id:'fp15',date:'2026-12-15',time:'19:00',updated:4,past:true},
 {id:'fp24',date:'2026-11-24',time:'19:00',updated:3,past:true},
 {id:'utara18',date:'2026-11-18',time:'19:00',updated:2,past:true},
 {id:'five17',date:'2026-11-17',time:'19:00',updated:1,past:true}
];
assert.deepEqual(historyFixture.slice().sort(order).map(r=>r.id),['fp15','utara9','sis','utara2','fp24','utara18','five17','jubilee']);
const mixed=[...historyFixture,{id:'later',date:'2026-12-15',time:'21:00',updated:0,past:false},{id:'earlier',date:'2026-12-15',time:'09:00',updated:99,past:false},{id:'undated',date:'',updated:100,past:false},{id:'invalid',date:'2026-02-31',updated:101,past:false}];
assert.deepEqual(mixed.filter(x=>!x.past).sort(order).map(r=>r.id),['later','earlier','invalid','undated']);
assert.deepEqual(mixed.slice().sort(order).slice(0,3).map(r=>r.id),['later','fp15','earlier']);
assert(fs.readFileSync('public/account/home.js','utf8').includes(".sort(a.historyOrder)"),'account history sort not connected');
assert(fs.readFileSync('public/phase57/home-session-history.js','utf8').includes("P5Account.historyOrder"),'guest history sort not connected');
console.log('PASS chronological session history: imported mixed modes, All/Active/Past, same-day time, invalid/undated fallback');
