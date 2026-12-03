/* PADEL 5IVE v1.5.2 — actual headless Chromium button & touch regression.
   Isolated localhost only. No browser packages, online sessions or Cloud writes. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),net=require('node:net');
const {spawn,spawnSync}=require('node:child_process'),{setTimeout:nap}=require('node:timers/promises');
let server,chrome,ws,profile;
const webRoot=path.resolve('public');
const sharedResults=new Map();
async function cleanup(){try{ws?.close()}catch{}try{chrome?.kill('SIGKILL')}catch{}try{server?.close()}catch{}try{if(profile)fs.rmSync(profile,{recursive:true,force:true})}catch{}}
async function startup(){
 server=http.createServer((req,res)=>{
  try{
   const request=new URL(req.url,'http://localhost');
   const reqPath=decodeURIComponent(request.pathname);
   if(reqPath==='/api/unified-results'){
    const data=sharedResults.get(request.searchParams.get('id'));
    return res.writeHead(data?200:404,{'content-type':'application/json'}).end(JSON.stringify(data?{data}:{error:'Fixture not found'}));
   }
   if(reqPath.startsWith('/u/')&&sharedResults.has(reqPath.slice(3))){
    res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
    return fs.createReadStream(path.join(webRoot,'results/unified/index.html')).pipe(res);
   }
   const file=path.resolve(webRoot,'.'+reqPath);
   if(!file.startsWith(webRoot+path.sep)){res.writeHead(403);return res.end();}
   const f=fs.statSync(file).isDirectory()?path.join(file,'index.html'):file;
   const ext=path.extname(f),type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'}[ext]||'text/plain';
   res.writeHead(200,{'content-type':type+'; charset=utf-8','cache-control':'no-store'});
   fs.createReadStream(f).pipe(res);
  }catch{res.writeHead(404);res.end('Not found');}
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 let bin;
 for(const b of ['google-chrome','google-chrome-stable','chromium','chromium-browser']){const w=spawnSync('which',[b],{encoding:'utf8'});if(w.status===0){bin=w.stdout.trim();break}}
 assert(bin,'Missing browser executable for true UI regression');
 profile=fs.mkdtempSync(path.join(os.tmpdir(),'padel5ive-browser-'));
 const debuggingPort=await new Promise((ok,fail)=>{const probe=net.createServer();probe.on('error',fail);probe.listen(0,'127.0.0.1',()=>{const n=probe.address().port;probe.close(()=>ok(n))})});
 let chromeErrors='';
 chrome=spawn(bin,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--no-first-run','--disable-background-networking','--remote-debugging-address=127.0.0.1','--remote-debugging-port='+debuggingPort,'--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe']});
 chrome.stderr?.on('data',chunk=>{chromeErrors+=String(chunk);if(chromeErrors.length>12000)chromeErrors=chromeErrors.slice(-12000)});
 let tabs;
 for(let i=0;i<140;i++){
  await nap(160);
  try{
   const res=await fetch('http://127.0.0.1:'+debuggingPort+'/json/list',{signal:AbortSignal.timeout(700)});
   if(res.ok){tabs=await res.json();if(tabs.some(x=>x.type==='page'))break}
  }catch{}
  if(chrome.exitCode!==null)throw Error('Chromium exited ('+chrome.exitCode+'): '+chromeErrors.slice(-2000));
 }
 assert(tabs?.length,'Chrome debugging port unavailable: '+bin+' ('+chrome.exitCode+'). '+chromeErrors.slice(-2200));
 const tab=tabs.find(t=>t.type==='page');assert(tab?.webSocketDebuggerUrl);
 ws=new WebSocket(tab.webSocketDebuggerUrl);
 await new Promise((ok,fail)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',fail,{once:true})});
 let id=0;const pending=new Map();
 ws.addEventListener('message',e=>{const msg=JSON.parse(e.data),p=pending.get(msg.id);if(!p)return;pending.delete(msg.id);msg.error?p.reject(Error(JSON.stringify(msg.error))):p.resolve(msg.result)});
 const cmd=(method,params={})=>new Promise((resolve,reject)=>{const k=++id;pending.set(k,{resolve,reject});ws.send(JSON.stringify({id:k,method,params}))});
 await cmd('Page.enable');await cmd('Runtime.enable');
 return {cmd,url:'http://127.0.0.1:'+server.address().port+'/modes/unified/index.html'};
}
async function main(){
 const {cmd,url}=await startup();
 async function val(expr){const r=await cmd('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error('Browser JS '+JSON.stringify(r.exceptionDetails));return r.result.value}

 async function checkScorePickers(selector){
  const shape=await val('('+function(selector){
   const root=document.querySelector(selector),fields=[...(root?.querySelectorAll('select.p5-score-control')||[])];
   if(fields.length!==2)return {count:fields.length};
   const [a,b]=fields.map(e=>e.getBoundingClientRect());
   const divider=root.querySelector('.p5-score-divider')?.getBoundingClientRect();
   return {count:2,styled:fields.every(e=>{const s=getComputedStyle(e);return s.appearance==='none'&&s.backgroundImage.includes('image/svg+xml')&&s.textAlignLast==='center'}),
    height:a.height,aligned:Math.abs(a.y-b.y)<=1&&Math.abs(a.width-b.width)<=1,
    centered:!!divider&&Math.abs(a.y+a.height/2-divider.y-divider.height/2)<=1,
    fits:a.x>=0&&b.right<=document.documentElement.clientWidth+1
   };
  }.toString()+')('+JSON.stringify(selector)+')');
  assert(shape.count===2&&shape.styled&&shape.height>=44&&shape.aligned&&shape.centered&&shape.fits,
   'Score picker layout drift '+selector+' '+JSON.stringify(shape));
 }
 async function pickScore(a,b,value){
  return val('('+function(a,b,value){
   const field=document.querySelector(a);
   field.value=value;field.dispatchEvent(new Event('change',{bubbles:true}));
   return [field.value,document.querySelector(b).value];
  }.toString()+')('+[a,b,value].map(JSON.stringify).join(',')+')');
 }
 const state=()=>val('P5App.getState()'),isModal=()=>val('!!document.querySelector("#p5-modal-root .p5-v2-modal")'),isStats=()=>val('!!document.querySelector("#p5ps-layer")');
 async function until(f,msg){for(let i=0;i<90;i++){try{if(await f())return}catch{}await nap(160)}let debug='';try{debug=JSON.stringify(await val('({stage:P5App?.getState()?.stage,body:document.querySelector("#americano")?.innerHTML?.slice(0,320),alert:document.querySelector("#toast")?.textContent,hasStats:!!document.querySelector(".p5-b41-leaderboard"),ready:document.readyState})'))}catch(e){debug=String(e)}const renderError=await val('(()=>{try{P5UI.render(P5App.getState());return "render successful"}catch(e){return e.stack||e.message}})()');throw Error('UI not ready: '+msg+' debug '+debug+' render '+renderError)}
 async function size(w,h){await cmd('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:w<700?3:2,mobile:w<700});await cmd('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1})}
 async function tap(sel){
  const loc=await val('(()=>{const e=document.querySelector('+JSON.stringify(sel)+');if(!e)return {missing:true};e.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,h=document.elementFromPoint(x,y);return {x,y,visible:r.width>0&&r.height>0,covered:!(h&&(h===e||e.contains(h))),hit:h?.outerHTML?.slice(0,120)}})()');
  assert(!loc.missing,'Missing button '+sel);assert(loc.visible,'Hidden button '+sel);assert(!loc.covered,'Covered button '+sel+' by '+loc.hit);
  await cmd('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:loc.x,y:loc.y}]});
  await cmd('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await nap(200);
 }

 async function checkSharedKnockout(id,snapshot){
  sharedResults.set(id,snapshot);
  const resultURL=new URL('/u/'+id,url);
  await cmd('Page.navigate',{url:resultURL.href});
  await until(()=>val('location.pathname==='+JSON.stringify(resultURL.pathname)+'&&!!document.querySelector("#knockout")'),'published knockout bracket');
  await tap('.share-tabs a[href="#ko-match-history"]');
  const history=await val(`(()=>{
   const section=document.querySelector('#ko-match-history');
   const rows=[...section.querySelectorAll('[data-ko-history-match]')];
   return {title:section.querySelector('h2').textContent,hash:location.hash,bracket:!!document.querySelector('#knockout'),
    stage1:!!document.querySelector('#round-results'),actions:section.querySelectorAll('button, input').length,
    matches:rows.map(row=>({id:Number(row.dataset.koHistoryMatch),label:row.querySelector('small').textContent,
     names:row.querySelector('.result-text').textContent,score:row.querySelector('.score').textContent,visible:row.getBoundingClientRect().height>0}))
   };
  })()`);
  assert.equal(history.title,'Knockout Match History');
  assert.equal(history.hash,'#ko-match-history','Match History tab jumps to the official ledger');
  assert.equal(history.actions,0,'History is read-only');
  assert.equal(history.stage1,snapshot.mode!=='fp-knockout','Stage 1 help and history appear only for two-stage events');
  const ids=history.matches.map(m=>m.id);
  assert.equal(new Set(ids).size,snapshot.publicKO.length,'Each confirmed fixture appears once');
  assert.deepEqual(ids.slice().sort((a,b)=>a-b),snapshot.publicKO.map(m=>m.id).sort((a,b)=>a-b));
  const newest=snapshot.ko.history?.filter(id=>ids.includes(id)).at(-1);
  if(newest)assert.equal(ids[0],newest,'Latest recorded result first');
  for(const m of history.matches){
   const match=snapshot.publicKO.find(x=>x.id===m.id);
   assert.equal(m.score,match.score.join(' – '));
   assert(m.visible,'Confirmed match row can be seen');
   for(const team of [match.teamA,match.teamB]){
    assert(m.names.includes(team.map(member=>snapshot.roster.find(p=>p.id===member).names.join(' & ')).join(' & ')));
   }
  }
  for(const [matchId,label] of [[31,'Grand Final Reset'],[32,'Bronze Match']]){
   const special=history.matches.find(m=>m.id===matchId);
   if(special)assert.match(special.label,new RegExp(label));
  }
  await cmd('Page.navigate',{url});
  await until(()=>val('!!window.P5App?.getState()?.stage'),'returned to Match Control');
 }
 const name='#americano .p5-b41-leaderboard .live-standings tbody button.mc38-rename[data-act="manage-participant"]';
 const active='#p5-modal-root .p5-b31-status-choice [data-status="active"]',sitout='#p5-modal-root .p5-b31-status-choice [data-status="sitout"]';
 const save='#p5-modal-root [data-act="modal-save"]',cancel='#p5-modal-root [data-act="modal-cancel"]';
 await size(390,844);await cmd('Page.navigate',{url});
 await until(()=>val('!!window.P5App && !!window.P5EngineRegistry'),'boot');
 await until(()=>val('(()=>{try{return P5App.getState()?.version===24}catch{return false}})()'),'canonical app state initialized');
 // Setup parity: Match Flow starts blank and takes entire row, just like the other fields.
 await until(()=>val('P5App.getState().stage==="setup"&&!!document.querySelector("#setup-game")'),'initial setup');
 await val('(()=>{const game=document.querySelector("#setup-game");game.value="Americano";game.dispatchEvent(new Event("change",{bubbles:true}));})()');
 await until(()=>val('!!document.querySelector("#p5-match-flow-field")&&!document.querySelector("#p5-match-flow-field").hidden'),'Americano Match Flow visible');
 const flowSetup=await val('(()=>{const label=document.querySelector("#p5-match-flow-field"),court=document.querySelector("#setup-courts");return {empty:document.querySelector("#setup-match-flow").value==="",labelWidth:label.getBoundingClientRect().width,courtWidth:court.getBoundingClientRect().width,disabled:document.querySelector("[data-act=setup-next]").disabled}})()');
 assert(flowSetup.empty,'Fresh Americano must not preselect Match Flow');
 assert(flowSetup.labelWidth>flowSetup.courtWidth*1.5,'Match Flow takes full responsive setup row, no right-side gap');
 assert(flowSetup.disabled,'Continue is disabled without required Match Flow');

 const flowLabels=await val('(()=>({choices:Array.from(document.querySelectorAll("#setup-match-flow option")).map(x=>({value:x.value,label:x.textContent.trim()})),hint:document.querySelector("#p5-match-flow-field .p5-match-flow-help")?.textContent.trim()}))()');
 assert.equal(flowLabels.choices.find(x=>x.value==='rounds')?.label,'By Rounds');
 assert.equal(flowLabels.choices.find(x=>x.value==='continuous')?.label,'Court by Court');
 assert.equal(flowLabels.hint,'Choose how matches progress.');
 await val('(()=>{const flow=document.querySelector("#setup-match-flow");flow.value="rounds";flow.dispatchEvent(new Event("change",{bubbles:true}));})()');
 assert.equal(await val('document.querySelector("#p5-match-flow-field .p5-match-flow-help")?.textContent.trim()'),'All courts finish before the next round starts.');
 await val('(()=>{const flow=document.querySelector("#setup-match-flow");flow.value="continuous";flow.dispatchEvent(new Event("change",{bubbles:true}));})()');
 assert.equal(await val('document.querySelector("#p5-match-flow-field .p5-match-flow-help")?.textContent.trim()'),'Next match starts when a court becomes free.');
 console.log('PASS Match Flow setup: By Rounds / Court by Court, clear contextual one-line descriptions');

 await val('(()=>{const f=document.querySelector("#setup-match-flow");f.value="rounds";f.dispatchEvent(new Event("change",{bubbles:true}));const g=document.querySelector("#setup-game");g.value="Mexicano";g.dispatchEvent(new Event("change",{bubbles:true}));})()');
 assert(await val('document.querySelector("#p5-match-flow-field").hidden'),'Mexicano has no Continuous option');
 console.log('PASS setup: full-width Match Flow, blank default and Americano-only option');

 const fixture=[
  '(()=>{const s=P5App.getState(),roster=Array.from({length:8},(_,i)=>({id:i+1,names:["QA Player "+(i+1)]}));',
  'const rounds=P5EngineRegistry.engine("individual-americano").build(roster.map(x=>x.id),2,Math.random);',
  'Object.assign(s,{stage:"stage1",mode:"individual-americano",session:"QA Local Only",date:"2026-11-17",courts:2,matchFormat:"total5",koFormat:"none",',
  'roster,nextId:9,rounds,initialSchedule:JSON.parse(JSON.stringify(rounds)),initialCourts:2,currentRound:0,viewRound:0,sitout:[],sitoutPending:{},',
  'arrival:Object.fromEntries(roster.map(x=>[x.id,true]))});localStorage.setItem(P5App.key,JSON.stringify(s));location.reload();return rounds.length})()'
 ].join('');
 assert((await val(fixture))>0,'Failed to create isolated fixture');
 await until(()=>val('P5App?.getState()?.stage==="stage1"&&!!document.querySelector(".p5-b41-leaderboard")'),'stage1');
 await until(()=>val('!!document.querySelector('+JSON.stringify(name)+')'),'leaderboard names');
 await tap('[data-p5-pr36-tab="leaderboard"]');
 assert.equal(await val('document.querySelector("#americano").dataset.p5Pr36View'),'leaderboard','iPhone leaderboard tab must actually be selected');
 const id=await val('Number(document.querySelector('+JSON.stringify(name)+').dataset.id)');assert(Number.isInteger(id));
 const selectedName=name+'[data-id="'+id+'"]';
 await tap('#americano .p5-lb-privacy-toggle');
 assert(await val('document.querySelector(".p5-b41-leaderboard").classList.contains("p5-lb-private")'));
 await tap('#americano .p5-lb-privacy-toggle');
 assert(!(await val('document.querySelector(".p5-b41-leaderboard").classList.contains("p5-lb-private")')));
 console.log('PASS iPhone Privacy HIDE / SHOW');
 await tap(selectedName);await until(isStats,'player stats');await tap('[data-p5ps-status]');await until(isModal,'participation modal');
 assert.equal(await val('document.querySelector("#p5-modal-root").dataset.p5psContext'),'participation');
 async function participationHidden(){
  assert.equal(await val('getComputedStyle(document.querySelector("#p5-modal-root .p5-b3-participant-editor>label")).display'),'none','Name label exposed during Participation');
 }
 await participationHidden();
 assert.equal(await val('document.querySelectorAll("#p5-modal-root .p5-b31-dual-choice button").length'),2,'Active / Sit Out must both be real buttons');
 await tap(active);assert.equal(await val('document.querySelector('+JSON.stringify(active)+').getAttribute("aria-pressed")'),'true');
 await tap(sitout);assert.equal(await val('document.querySelector('+JSON.stringify(sitout)+').getAttribute("aria-pressed")'),'true');
 assert.equal((await state()).availabilityById[id],'ACTIVE','Draft changed canonical status before Confirm');
 await tap(cancel);await until(async()=>!(await isModal()),'Cancel participation');
 assert.equal((await state()).availabilityById[id],'ACTIVE','Cancel persisted draft');
 console.log('PASS iPhone Active / Sit Out / Cancel, no saved draft');
 await tap(selectedName);await until(isStats,'stats reopen');await tap('[data-p5ps-status]');await until(isModal,'participation reopen');
 await participationHidden();await tap(save);await until(async()=>!(await isModal()),'Confirm');
 assert.equal((await state()).availabilityById[id],'SIT_OUT','Confirm did not persist canonical Sit Out');
 assert((await state()).sitout.includes(id),'Sit Out must be excluded from active eligibility');
 assert((await state()).rounds.every(r=>r.matches.every(m=>!m||!m.confirmed)),'Confirmed scores changed from participation');
 console.log('PASS iPhone Confirm Participation, next-round queue and score protection');
 await tap(selectedName);await until(isStats,'stats for edit');await tap('[data-p5ps-edit]');await until(isModal,'edit name');
 assert.equal(await val('document.querySelector("#p5-modal-root").dataset.p5psContext'),'name');
 assert.equal(await val('getComputedStyle(document.querySelector("#p5-modal-root .p5-b31-status-editor")).display'),'none');
 await val('(()=>{const e=document.querySelector("#p5-modal-root [data-rename-id]");e.value="QA Name Updated";e.dispatchEvent(new Event("input",{bubbles:true}))})()');
 await tap(save);await until(async()=>!(await isModal()),'save name');
 assert.equal((await state()).roster.find(x=>x.id===id).names[0],'QA Name Updated');
 assert.equal((await state()).availabilityById[id],'SIT_OUT','Edit Name changed canonical availability');
 console.log('PASS iPhone Edit Name / Save, participation preserved');
 await tap(selectedName);await until(isStats,'stats close');await tap('.p5ps-close[data-p5ps-close]');await until(async()=>!(await isStats()),'close X');
 await tap('[data-p5-pr36-tab="rounds"]');
 if(await val('!!document.querySelector("#americano [data-act=score]")')){
  const before=JSON.stringify((await state()).rounds);
  await tap('#americano [data-act="score"]');await until(isModal,'score modal');
  const roundsModal=await val(`(()=>{
   const root=document.querySelector('#p5-modal-root .p5-cont-score-clean');
   const hint=root?.querySelector('#p5-score-dual-hint');
   const labels=root?.querySelectorAll('.p5-polish-team-label')||[];
   const duplicate=root?.querySelector('#modal-error');
   return {clean:!!root, hint:hint?.textContent?.trim(), labelsHidden:Array.from(labels).every(x=>getComputedStyle(x).display==='none'), formatHidden:!!duplicate&&getComputedStyle(duplicate).display==='none', formatCount:root?.querySelectorAll('.p5-polish-entry-overline span').length};
  })()`);
  assert(roundsModal.clean&&roundsModal.hint==='Enter one score; the other updates.'&&roundsModal.labelsHidden&&roundsModal.formatHidden&&roundsModal.formatCount===1,'By Rounds Americano must use the same clean score entry modal as Continuous: '+JSON.stringify(roundsModal));
  console.log('PASS By Rounds Americano score modal: single format, no Side A/B or duplicate help');
  await tap(cancel);await until(async()=>!(await isModal()),'score cancel');
  assert.equal(JSON.stringify((await state()).rounds),before,'Score Cancel modified matches');
  console.log('PASS iPhone Score Entry / Cancel');
 }
 await size(1180,820);await nap(250);
 await tap(selectedName);await until(isStats,'iPad stats');await tap('[data-p5ps-status]');await until(isModal,'iPad participation');
 await participationHidden();await tap(active);
 assert.equal(await val('document.querySelector('+JSON.stringify(active)+').getAttribute("aria-pressed")'),'true');
 await tap(cancel);await until(async()=>!(await isModal()),'iPad Cancel');
 console.log('PASS iPad landscape Participation Active / Cancel');

 // Verify the same Stage 1 score-entry presentation in all currently registered
 // Mexicano pairing modes. Keep the real scoring rules (Total and First-to) intact.
 await size(390,844);
 for(const mode of ['fp-mexicano','individual-mexicano','structured-mexicano']){
  const fmt=mode==='fp-mexicano'?'first4':'total5';
  await val('(()=>{const s=P5App.getState(),mode='+JSON.stringify(mode)+',fmt='+JSON.stringify(fmt)+';'+
   'const fixed=mode==="fp-mexicano",structured=mode==="structured-mexicano";'+
   'const roster=Array.from({length:8},(_,i)=>({id:i+1,names:fixed?["Mex "+(i+1)+" A","Mex "+(i+1)+" B"]:["Mex "+(i+1)],...(structured?{group:i<4?"A":"B"}:{})}));'+
   'const pairs=fixed?[[[1],[2]],[[3],[4]]]:structured?[[[1,5],[2,6]],[[[3,7],[4,8]]][0]]:[[[1,2],[3,4]],[[5,6],[7,8]]];'+
   'const matches=pairs.map((teams,i)=>({id:"mex-qa-"+i,teams,court:i+1,score:null,confirmed:false}));'+
   'const rounds=[{index:0,matches,eligibleIds:roster.map(x=>x.id)}];'+
   'Object.assign(s,{stage:"stage1",mode,matchFlow:"rounds",continuous:null,roster,nextId:9,courts:2,rounds,'+
   'currentRound:0,viewRound:0,initialSchedule:JSON.parse(JSON.stringify(rounds)),initialCourts:2,'+
   'sitout:[],sitoutPending:{},availabilityById:Object.fromEntries(roster.map(p=>[p.id,"ACTIVE"])),'+
   'arrival:Object.fromEntries(roster.map(p=>[p.id,true])),session:"Mexicano Score QA",date:"2026-11-19",matchFormat:fmt});'+
   'localStorage.setItem(P5App.key,JSON.stringify(s));location.reload();return true})()');
  await until(()=>val('P5App.getState().mode==='+JSON.stringify(mode)+'&&!!document.querySelector("#americano [data-act=score]")'),'Mexicano mode ready: '+mode);
  await tap('#americano [data-act="score"]');await until(isModal,'Mexicano score entry: '+mode);
  const view=await val(`(()=>{
   const root=document.querySelector('#p5-modal-root .p5-cont-score-clean');
   const format=root?.querySelector('.p5-polish-entry-overline span')?.textContent?.trim();
   const hint=root?.querySelector('#p5-score-dual-hint')?.textContent?.trim();
   const labels=root?.querySelectorAll('.p5-polish-team-label')||[];
   const duplicate=root?.querySelector('#modal-error');
   return {clean:!!root,format,hint,sideLabelsHidden:Array.from(labels).every(x=>getComputedStyle(x).display==='none'),duplicateHidden:!!duplicate&&getComputedStyle(duplicate).display==='none'};
  })()`);
  const expected=fmt==='total5'?'Enter one score; the other updates.':'Choose the losing score; winner scores 4.';
  assert(view.clean&&view.format===(fmt==='total5'?'TOTAL OF 5':'FIRST TO 4')&&view.hint===expected&&view.sideLabelsHidden&&view.duplicateHidden,'Mexicano shared score modal regression '+mode+': '+JSON.stringify(view));
  await tap(cancel);await until(async()=>!(await isModal()),'Mexicano cancel: '+mode);
  console.log('PASS Mexicano '+mode+' score input: shared compact UI, single format and original validation');
 }


 await until(()=>val('typeof window.P5App!=="undefined" && P5App.getState().stage==="stage1"'),'browser ready after Mexicano loop');
 // v0.1 isolated substitution acceptance: 12 players / 2 courts has resting substitutes.
 await size(1180,820);
 await val([
  '(()=>{const s=P5App.getState(),roster=Array.from({length:12},(_,i)=>({id:i+1,names:["SUB PLAYER "+(i+1)]}));',
  'const rounds=P5EngineRegistry.engine("individual-americano").build(roster.map(p=>p.id),2,Math.random);',
  'Object.assign(s,{stage:"stage1",mode:"individual-americano",matchFlow:"rounds",continuous:null,roster,nextId:13,courts:2,',
  'rounds,currentRound:0,viewRound:0,initialSchedule:JSON.parse(JSON.stringify(rounds)),initialCourts:2,',
  'sitout:[],sitoutPending:{},availabilityById:Object.fromEntries(roster.map(p=>[p.id,"ACTIVE"])),pendingParticipants:[],',
  'session:"SUB QA LOCAL",date:"2026-11-18",matchFormat:"total5"});',
  'localStorage.setItem(P5App.key,JSON.stringify(s));location.reload();return true})()'
 ].join(''));
 await until(()=>val('!!document.querySelector("#americano .p5-person-action")'),'player name actions in court card');
 const original=await state();
 const first=original.rounds[0].matches.filter(Boolean)[0],targetMatchId=first.id;
 const courtSlots=rounds=>rounds.map(r=>r.matches.map(m=>m && [m.id,m.court]));
 const future=courtSlots(original.rounds.slice(1));
 const selector='#americano .p5-match-names .p5-person-action';
 await tap(selector);await until(isModal,'Replace Player modal');
 assert.equal(await val('document.querySelector("#p5-modal-root .p5-v2-modal h2")?.textContent'),'REPLACE PLAYER');
 const available=await val('Array.from(document.querySelectorAll("#p5-replacement-select optgroup:first-of-type option")).filter(x=>x.value&&!x.disabled).map(x=>x.value)');
 assert(available.length>=1,'12 players / 2 courts should include eligible resting substitutes');
 const chosen=available[0],chosenId=Number(chosen.split(':')[0]);
 await val('(()=>{document.querySelector("#p5-replacement-select").value='+JSON.stringify(chosen)+'})()');
 await val('document.querySelector("#p5-replacement-select").dispatchEvent(new Event("change",{bubbles:true}))');
 assert.match(await val('document.querySelector("#p5-replacement-preview").textContent'),/upcoming fixture/i);
 assert.deepEqual((await state()).rounds,original.rounds,'Preview must leave fixtures intact');
 await tap('#p5-modal-root [data-act="replace-save"]');await until(async()=>!(await isModal()),'one-match replacement confirmed');
 const replaced=await state(),current=replaced.rounds[0].matches.find(m=>m?.id===targetMatchId);
 assert(current.substitutions?.length===1,'Substitution metadata recorded');
 assert.equal(current.teams[0][0],chosenId,'Individual replacement changes this one fixture');
 assert.deepEqual(courtSlots(replaced.rounds.slice(1)),future,'No full reshuffle of remaining matches');
 assert(replaced.rounds.every(rd=>rd.matches.filter(Boolean).every(m=>!m.confirmed)),'Substitution cannot fabricate confirmed scores');
 console.log('PASS one-match replacement: tap name, eligible resting player, Save, no future reshuffle');
 assert.equal(current.teams[0][1],first.teams[0][1],'Replacement must NOT overwrite teammate');
 assert.equal(current.substitutions[0].slot,0,'Replacement metadata stays on selected player slot only');
 const normalCardHeight=await val('document.querySelector("#americano .court.p5sm-card")?.getBoundingClientRect().height');
 assert(normalCardHeight>0,'Round-by-round scorecard size reference available');
 const firstCardSelector='#americano .p5-match-names';
 assert.equal(await val('document.querySelector('+JSON.stringify(firstCardSelector)+')?.querySelectorAll(".p5-sub-badge").length'),0,'Updated names appear without SUB badges');
 // Replace again within the SAME fixture; no global one-time limit.
 await tap(selector);await until(isModal,'second replacement in same match');
 const nextOptions=await val('Array.from(document.querySelectorAll("#p5-replacement-select optgroup:first-of-type option")).filter(x=>x.value&&!x.disabled).map(x=>x.value)');
 const second=nextOptions.find(x=>x!==chosen&&Number(x.split(':')[0])!==first.teams[0][0]);
 assert(second,'At least one different resting replacement should remain');
 await val('(()=>{document.querySelector("#p5-replacement-select").value='+JSON.stringify(second)+';document.querySelector("#p5-replacement-select").dispatchEvent(new Event("change",{bubbles:true}))})()');
 await tap('#p5-modal-root [data-act="replace-save"]');await until(async()=>!(await isModal()),'second replacement saved');
 const repeated=await state(),replacedAgain=repeated.rounds[0].matches.find(m=>m?.id===targetMatchId);
 assert.equal(replacedAgain.substitutions.length,1,'Repeated replacement updates same slot instead of duplicating substitution rows');
 assert.equal(replacedAgain.teams[0][0],Number(second.split(':')[0]),'Second replacement takes effect in target match');
 assert.equal(replacedAgain.teams[0][1],first.teams[0][1],'Original teammate preserved after repeated replacement');
 assert.deepEqual(courtSlots(repeated.rounds.slice(1)),future,'Repeated replacements must not reshuffle future rounds');
 console.log('PASS repeated per-match replacement, teammate identity, badge-free names and stable courts');

 // Cancel replacement from score entry must restore selected draft score.
 await tap('#americano .p5-score-tap');await until(isModal,'native score entry after replacement');
 const hasDual=await val('!!document.querySelector("#p5-score-a")');
 assert(hasDual,'Latest native score selector must remain present');
 await val('(()=>{document.querySelector("#p5-score-a").value="3";document.querySelector("#p5-score-b").value="2"})()');
 await tap('#p5-modal-root .p5-person-action');await until(()=>val('!!document.querySelector("#p5-replacement-select")'),'replace from score entry');
 await tap('#p5-modal-root [data-act="replace-cancel"]');await until(()=>val('!!document.querySelector("#p5-score-a")'),'score editor restored after cancel');
 assert.equal(await val('document.querySelector("#p5-score-a").value'),'3','Score draft A retained');
 assert.equal(await val('document.querySelector("#p5-score-b").value'),'2','Score draft B retained');
 await tap('#p5-modal-root [data-act="modal-cancel"]');await until(async()=>!(await isModal()),'close replacement score draft');
 console.log('PASS in-scoreboard replacement opens and Cancel restores draft inputs');

 // v0.1 Continuous Americano: fixed pairs, 2 courts, strict 15 unique fixtures.
 await size(390,844);
 await val([
  '(()=>{const s=P5App.getState(),roster=Array.from({length:6},(_,i)=>({id:i+1,names:["PAIR "+(i+1)+" A","PAIR "+(i+1)+" B"]}));',
  'Object.assign(s,{stage:"stage1",mode:"fp-americano",matchFlow:"continuous",roster,nextId:7,courts:2,',
  'rounds:[],currentRound:0,viewRound:0,sitout:[],sitoutPending:{},pendingParticipants:[],continuous:null,',
  'availabilityById:Object.fromEntries(roster.map(p=>[p.id,"ACTIVE"])),session:"CONTINUOUS QA LOCAL",',
  'date:"2026-11-18",matchFormat:"total5",initialSchedule:[],initialCourts:2});',
  'P5Continuous.create(s,[]);localStorage.setItem(P5App.key,JSON.stringify(s));location.reload();return true})()'
 ].join(''));
 await until(()=>val('!!document.querySelector("#americano .p5-cont-stage")'),'continuous shared dashboard');
 await until(()=>val('!!document.querySelector("#americano [data-p5-pr36-tab]")'),'native continuous mobile tab bar');
 assert(await val('document.querySelector("#americano").classList.contains("p5-pr36-mobile-active")'),'Continuous must use native iPhone Rounds/Leaderboard tabs');
 await tap('#americano [data-p5-pr36-tab="leaderboard"]');
 assert.equal(await val('document.querySelector("#americano").dataset.p5Pr36View'),'leaderboard');
 await tap('#americano [data-p5-pr36-tab="rounds"]');
 assert.equal(await val('document.querySelector("#americano").dataset.p5Pr36View'),'rounds');
 console.log('PASS Continuous iPhone native Rounds/Leaderboard navigation');

 const compactTitle=await val('document.querySelector("#americano .p5-cont-stage .p5-v26-round-title h2")?.textContent?.trim()');
 assert.equal(compactTitle,'CONTINUOUS ROUND','Continuous header must not repeat cycle, match format or court scoring');
 // Exercise Structured Pairing markup under real iPhone CSS. Two players must sit on a single row.
 const structuredLayout=await val(`(()=>{
  const host=document.querySelector('#americano .p5-cont-courts');
  const probe=document.createElement('div'); probe.className='court p5sm-card';
  probe.style.cssText='position:absolute;visibility:hidden;width:310px;left:0;top:0';
  probe.innerHTML='<div class="scorepair"><div class="pairname p5-match-names"><button class="p5-person-action"><span class="p5-person-label">1</span></button><span class="p5-name-join">&amp;</span><button class="p5-person-action"><span class="p5-person-label">A</span></button></div></div>';
  host.appendChild(probe);
  const names=probe.querySelectorAll('.p5-person-action');
  const first=names[0].getBoundingClientRect(),second=names[1].getBoundingClientRect(),row=probe.querySelector('.p5-match-names').getBoundingClientRect();
  const result={sameRow:Math.abs(first.top-second.top)<3,ordered:second.left>first.right,rowHeight:row.height};
  probe.remove();return result;
 })()`);
 assert(structuredLayout.sameRow&&structuredLayout.ordered&&structuredLayout.rowHeight<65,'Structured partners must display 1 & A on a single horizontal line: '+JSON.stringify(structuredLayout));
 console.log('PASS Continuous iPhone compact title and side-by-side Structured Pairing names');
 assert(await val('document.querySelector("#americano .p5-cont-history .p5-cont-round-head strong")?.textContent?.trim()')==='MATCH HISTORY','History header must not repeat the current Cycle');
 assert.equal(await val('document.querySelectorAll("#americano .p5-cont-cycle-buttons").length'),0,'Single-cycle Match History must not waste space on a Cycle picker');
 console.log('PASS Continuous Cycle 1 uses simplified Match History without redundant cycle selector');


 const start=await state();
 assert.equal(start.continuous.total,15,'6 pairs must play 15 unique fixtures');
 assert.equal(start.rounds.flatMap(r=>r.matches).filter(Boolean).length,2,'Two active courts dispatched');
 assert(await val('P5Continuous.verify(P5App.getState()).valid'),'Initial continuous scheduling valid');
 // iPhone substitution visual regression: fixed partner displays both names,
 // names remain within court cards and replacement participant stays physically busy.
 const fixedStart=await state(),fixedTarget=fixedStart.rounds.flatMap(r=>r.matches).find(m=>m&&!m.confirmed);
 const originalFixedId=fixedTarget.teams[0][0];
 await tap('#americano .p5-cont-courts .p5-person-action');
 await until(isModal,'iPhone fixed-partner replacement modal');
 assert.equal(await val('document.querySelector("#p5-modal-root .p5-v2-modal h2")?.textContent'),'REPLACE FIXED PAIR','Fixed Partner replacement must use whole-pair selector');
 const readyFixed=await val('Array.from(document.querySelectorAll("#p5-replacement-select optgroup:first-of-type option")).filter(x=>x.value&&!x.disabled).map(x=>x.value)');
 assert(readyFixed.length,'Resting fixed-pair players available for substitution');
 const picked=readyFixed[0],pickedId=Number(picked.split(':')[0]);
 await val('(()=>{document.querySelector("#p5-replacement-select").value='+JSON.stringify(picked)+';document.querySelector("#p5-replacement-select").dispatchEvent(new Event("change",{bubbles:true}))})()');
 await tap('#p5-modal-root [data-act="replace-save"]');await until(async()=>!(await isModal()),'fixed partner substitution confirmed');
 const fixedAfter=await state(),fixedChanged=fixedAfter.rounds.flatMap(r=>r.matches).find(m=>m?.id===fixedTarget.id);
 assert.equal(fixedChanged.teams[0][0],pickedId,'Fixed substitution replaces the complete pair ID');
 assert.notEqual(fixedChanged.teams[0][0],originalFixedId,'Original pair removed from selected fixture only');
 assert.equal(fixedChanged.substitutions?.filter(x=>x.wholePair).length,1,'Whole pair substitution recorded only once');
 const cycleFixtures=[...fixedAfter.continuous.queue,...fixedAfter.rounds.flatMap(r=>r.matches.filter(Boolean))];
 assert.equal(new Set(cycleFixtures.map(m=>m.teams.flat().sort((a,b)=>a-b).join(':'))).size,15,'Adaptive queue restores every unique matchup');
 const reshuffledFixtures=await val(`(()=>{
  const s=P5App.getState();
  P5Continuous.reshuffleOpening(s,()=>0.5);
  return [...s.continuous.queue,...P5Continuous.active(s)].map(m=>m.teams.flat().sort((a,b)=>a-b).join(':'));
 })()`);
 assert.deepEqual(reshuffledFixtures.sort(),cycleFixtures.map(m=>m.teams.flat().sort((a,b)=>a-b).join(':')).sort(),'Opening reshuffle restores the complete original cycle');
 await val('window.p5BeforeReplacementReload=true');
 await cmd('Page.reload',{ignoreCache:true});
 await until(()=>val('!window.p5BeforeReplacementReload&&!!window.P5App&&!!document.querySelector("#americano .p5-cont-courts .p5-person-action")'),'replacement after refresh');
 assert.deepEqual((await state()).rounds,fixedAfter.rounds,'Saved replacement survives reload');
 assert.deepEqual((await state()).continuous.queue,fixedAfter.continuous.queue,'Adjusted queue survives reload');
 assert.deepEqual(fixedAfter.rounds.slice(1),fixedStart.rounds.slice(1),'Replacement preserves the other live court');

 assert.equal(await val('document.querySelector("#americano .p5-pair-replace")?.innerText.includes("PAIR "+'+pickedId+')'),true,'Replacement renders both players from the new fixed pair');
 console.log('PASS Fixed Partner whole pair replacement, correct names, adaptive queue with unique opponents');

 assert.equal(await val('document.querySelectorAll("#americano .p5-cont-courts .p5-sub-badge").length'),0,'Fixed pair names appear without SUB badges');
 assert(await val('P5Continuous.busyIds(P5App.getState()).has('+pickedId+')'),'Substitute is marked busy for all courts');
 const continuousHeight=await val('document.querySelector("#americano .p5-cont-courts .court.p5sm-card")?.getBoundingClientRect().height');
 console.log('SCORECARD PARITY HEIGHT',JSON.stringify({rounds:normalCardHeight,continuous:continuousHeight}));
 assert(continuousHeight<=normalCardHeight*1.15+20,'Continuous scorecards must be as compact as native round-by-round cards');
 const tidyCards=await val('Array.from(document.querySelectorAll("#americano .p5-cont-courts .court")).every(x=>x.scrollWidth<=x.clientWidth+3)');
 assert(tidyCards,'Continuous scorecards must not overflow after a fixed-player substitution');
 console.log('PASS iPhone Continuous SUB: correct player slot, no overflow and no court double-booking');

 await tap('#americano .p5-score-tap');await until(isModal,'continuous score entry');

 const cleanModal=await val(`(()=>{
   const root=document.querySelector('#p5-modal-root .p5-cont-score-clean');
   const hint=root?.querySelector('#p5-score-dual-hint');
   const labels=root?.querySelectorAll('.p5-polish-team-label')||[];
   const formatError=root?.querySelector('#modal-error');
   return {scoped:!!root,hint:hint?.textContent?.trim(),sideLabelsHidden:Array.from(labels).every(x=>getComputedStyle(x).display==='none'),formatHintHidden:!!formatError&&getComputedStyle(formatError).display==='none'};
 })()`);
 assert(cleanModal.scoped&&cleanModal.hint==='Enter one score; the other updates.'&&cleanModal.sideLabelsHidden&&cleanModal.formatHintHidden,'Continuous score modal should show only a single format and one helper line: '+JSON.stringify(cleanModal));
 console.log('PASS Continuous score modal: no Side A/B, duplicate format or verbose help');

 const nameGeometry=await val('Array.from(document.querySelectorAll("#p5-modal-root .p5-score-dual-team strong")).map(x=>({border:getComputedStyle(x).borderTopWidth,w:x.getBoundingClientRect().width}))');
 assert(nameGeometry.length===2&&nameGeometry.every(x=>x.border==="0px"),'Score modal team names must be borderless');

 await val('(()=>{const a=document.querySelector("#p5-score-a"),b=document.querySelector("#p5-score-b");a.value="3";b.value="2";a.dispatchEvent(new Event("change",{bubbles:true}));b.dispatchEvent(new Event("change",{bubbles:true}))})()');
 await tap('#p5-modal-root [data-act="modal-save"]');
 await until(()=>val('!!document.querySelector("#p5-modal-root .p5-cont-score-review")'),'Continuous score review');
 assert.equal((await state()).rounds.flatMap(r=>r.matches).filter(m=>m?.confirmed).length,0,'Review step cannot auto-save a result');
 assert.equal((await state()).rounds.flatMap(r=>r.matches).filter(m=>m&&!m.confirmed).length,2,'Review cannot release the court');
 await tap('#p5-modal-root [data-act="continuous-score-edit"]');
 assert(!(await val('!!document.querySelector("#p5-modal-root .p5-cont-score-review")')),'Edit returns to score selection');
 await tap('#p5-modal-root [data-act="modal-save"]');await until(()=>val('!!document.querySelector("#p5-modal-root .p5-cont-score-review")'),'score review again');
 await tap('#p5-modal-root [data-act="continuous-score-confirm"]');await until(async()=>!(await isModal()),'confirmed continuous result');
 const after=await state();
 assert.equal(after.rounds.flatMap(r=>r.matches).filter(m=>m?.confirmed).length,1,'Confirmed fixture retained');
 assert.equal(after.rounds.flatMap(r=>r.matches).filter(m=>m&&!m.confirmed).length,2,'Finished court immediately receives next fixture');
 assert(await val('P5Continuous.verify(P5App.getState()).valid'),'No duplicate opponent or simultaneous assignment');
 // Team Showdown-style history: edit one confirmed score, keep other fixtures untouched.
 await tap('#americano [data-act="continuous-history-toggle"]');
 assert(await val('!!document.querySelector("#americano .p5-cont-history-panel:not([hidden])")'),'Match history drawer opens');
 const editButton='#americano .p5-cont-result-area button[data-act="score"]';
 await tap(editButton);await until(isModal,'historical score edit modal');
 const beforeEdit=await state();
 const beforeFixtures=beforeEdit.rounds.flatMap(r=>r.matches).filter(Boolean).map(m=>({id:m.id,teams:m.teams,score:m.score,confirmed:m.confirmed}));
 const editedId=beforeEdit.ui.modal.match.id;
 await val('(()=>{const a=document.querySelector("#p5-score-a"),b=document.querySelector("#p5-score-b");a.value="2";b.value="3";a.dispatchEvent(new Event("change",{bubbles:true}));b.dispatchEvent(new Event("change",{bubbles:true}))})()');
 await tap('#p5-modal-root [data-act="modal-save"]');await until(()=>val('!!document.querySelector("#p5-modal-root .p5-cont-score-review")'),'history score review');
 assert.equal((await state()).rounds.flatMap(r=>r.matches).find(m=>m?.id===editedId).score[0],3,'Historical score must remain saved until second confirm');
 await tap('#p5-modal-root [data-act="continuous-score-confirm"]');await until(async()=>!(await isModal()),'history correction confirmed');
 const corrected=await state();
 const afterFixtures=corrected.rounds.flatMap(r=>r.matches).filter(Boolean);
 assert.equal(afterFixtures.length,beforeFixtures.length,'Correcting history cannot dispatch or reshuffle fixtures');
 assert.equal(afterFixtures.find(m=>m.id===editedId).score[0],2,'Edit Score updates historical result');
 assert.equal(afterFixtures.find(m=>m.id===editedId).score[1],3,'Edit Score updates second team result');
 assert(afterFixtures.filter(m=>m.id!==editedId).every((m,i)=>JSON.stringify(m.teams)===JSON.stringify(beforeFixtures.filter(x=>x.id!==editedId)[i].teams)),'Score correction preserves all other teams');
 console.log('PASS Continuous Match History: review, correction and no remaining-round mutation');

 await tap('#americano [data-act="continuous-pause"]');
 assert.equal((await state()).continuous.paused,true,'Pause new dispatch');
 console.log('PASS iPhone Continuous: live dispatch per court, persisted score, unique opponents, pause');
 await size(1180,820);
 assert(await val('!!document.querySelector(".p5-cont-stage .p5-cont-courts")'),'iPad shared continuous dashboard rendered');
 console.log('PASS iPad landscape Continuous shared court layout');


 const availabilityBefore=await state();
 const liveIds=new Set((await val('P5Continuous.active(P5App.getState())')).flatMap(m=>m.teams.flat()));
 const restingId=availabilityBefore.roster.find(p=>!liveIds.has(p.id)).id;
 const playingId=liveIds.values().next().value;
 async function setContinuousParticipation(id,choice){
  await tap(name+'[data-id="'+id+'"]');
  await until(isStats,'continuous participant stats');
  await tap('[data-p5ps-status]');
  await until(isModal,'continuous participation dialog');
  await tap(choice);
  await tap(save);
 }
 await setContinuousParticipation(restingId,sitout);
 await until(async()=>!(await isModal()),'resting participant marked Sit Out');
 let availabilityAfter=await state();
 assert.equal(availabilityAfter.availabilityById[restingId],'SIT_OUT');
 assert.deepEqual(availabilityAfter.rounds,availabilityBefore.rounds,'Continuous Sit Out cannot rebuild live or scored matches');
 assert.deepEqual(availabilityAfter.continuous,availabilityBefore.continuous,'Continuous Sit Out keeps fixture IDs and pause state');
 await setContinuousParticipation(restingId,active);
 await until(async()=>!(await isModal()),'resting participant returned');
 assert.deepEqual((await state()).continuous,availabilityBefore.continuous);
 await setContinuousParticipation(playingId,sitout);
 await until(()=>val('P5App.getState().ui.modal?.title==="Participant Update Rejected"'),'on-court participant remains available for score confirmation');
 availabilityAfter=await state();
 assert.equal(availabilityAfter.availabilityById[playingId],'ACTIVE','Reject cannot commit a partial availability change');
 assert.deepEqual(availabilityAfter.rounds,availabilityBefore.rounds);
 assert.deepEqual(availabilityAfter.continuous,availabilityBefore.continuous);
 await tap(cancel);
 assert(await val('P5Continuous.verify(P5App.getState()).valid'));
 assert(await val('(()=>{const s=P5App.getState();s.continuous.queue[0].key=P5Continuous.active(s)[0].fixtureKey;return !P5Continuous.verify(s).valid;})()'),'Queue rejects keys that were already dispatched');
 console.log('PASS Continuous participation after replacement: preserve live courts, scores, pause and pending fixture keys');

 // The user must be able to finish a strict cycle then browse/edit it in Cycle 2.
 await val([
  '(()=>{const s=P5App.getState();s.continuous.paused=false;',
  'let steps=0;while(!P5Continuous.complete(s)&&steps++<200){',
  'const next=P5Continuous.active(s)[0];if(!next)break;next.score=[3,2];next.confirmed=true;P5Continuous.dispatch(s);}',
  'if(!P5Continuous.complete(s))throw Error("Could not complete Cycle 1");',
  'localStorage.setItem(P5App.key,JSON.stringify(s));location.reload();return true})()'
 ].join(''));
 await until(()=>val('!!document.querySelector("#americano .p5-cont-cycle-complete")'),'Cycle 1 completed buttons');
 const finishChoices=await val('Array.from(document.querySelectorAll("#americano .p5-cont-final-actions button")).map(x=>x.dataset.act)');
 assert.deepEqual(finishChoices,['continuous-next-cycle','continuous-finish','continuous-stage2'],'Three separate terminal choices required after complete cycle');
 const cycleOne=await state();
 assert.equal(cycleOne.rounds.flatMap(r=>r.matches).filter(m=>m?.cycle===1&&m.confirmed).length,15,'Full 15-fixture Cycle 1 preserved');
 await tap('#americano [data-act="continuous-next-cycle"]');
 await until(()=>val('P5App.getState().continuous.cycle===2'),'cycle 2 start');
 const cycleTwo=await state();
 assert.equal(await val('document.querySelectorAll("#americano .p5-cont-cycle-buttons [data-act=continuous-history-cycle]").length'),2,'Cycle picker must return when multiple cycles exist');

 assert.equal(cycleTwo.rounds.flatMap(r=>r.matches).filter(m=>m?.cycle===1&&m.confirmed).length,15,'Cycle 1 confirmed fixtures retained into Cycle 2');
 assert.equal(cycleTwo.continuous.total,15,'Second cycle repeats strict full-cycle target');
 assert.equal(cycleTwo.rounds.flatMap(r=>r.matches).filter(m=>m?.cycle===2&&!m.confirmed).length,2,'Second cycle immediately starts two eligible courts');
 assert(await val('P5Continuous.verify(P5App.getState()).valid'),'Cycle 2 dispatch integrity');
 console.log('PASS Cycle 2 begins without deleting Cycle 1 history');

 // Arrival + Reshuffle must be available until the first score of each fresh cycle.
 assert(await val('!!document.querySelector("#americano .p5-cont-arrival")'),'Pre-match arrival panel visible on Cycle 2');
 if(!(await val('!!document.querySelector("#americano .p5-cont-arrival-body:not([hidden])")')))await tap('#americano [data-act="continuous-arrival-open"]');
 const previousHistory=JSON.stringify(cycleTwo.rounds.flatMap(r=>r.matches).filter(m=>m?.cycle===1));
 const cycleTwoKeys=await val('P5App.getState().continuous.queue.concat(P5Continuous.active(P5App.getState()).map(m=>({key:m.fixtureKey}))).map(x=>x.key).sort().join("|")');
 await tap('#americano [data-act="continuous-arrival-toggle"][data-id="1"]');
 assert.equal((await state()).arrival[1],false,'Pair 1 marked Not Arrived');
 assert(await val('P5Continuous.active(P5App.getState()).every(m=>!m.teams.flat().includes(1))'),'Not Arrived pair removed from current courts');
 assert.equal(JSON.stringify((await state()).rounds.flatMap(r=>r.matches).filter(m=>m?.cycle===1)),previousHistory,'Reshuffle must never touch Cycle 1');
 await tap('#americano [data-act="continuous-arrival-toggle"][data-id="1"]');
 assert.equal((await state()).arrival[1],true,'Pair 1 can return Ready');
 await tap('#americano [data-act="continuous-reshuffle"]');
 assert(await val('P5Continuous.verify(P5App.getState()).valid'),'Reshuffled opening schedule remains conflict-free');
 const newKeys=await val('P5App.getState().continuous.queue.concat(P5Continuous.active(P5App.getState()).map(m=>({key:m.fixtureKey}))).map(x=>x.key).sort().join("|")');
 assert.equal(newKeys,cycleTwoKeys,'Reshuffle reorders fixtures, never changes fixed pair opponent roster');
 console.log('PASS Cycle 2 Arrival & Reshuffle: preserved Cycle 1 history and all RR opponents');

 // Late pair can check in after scoring starts; reshuffle must be locked.
 await tap('#americano [data-act="continuous-arrival-toggle"][data-id="1"]');
 assert.equal((await state()).arrival[1],false,'Pre-score Not Arrived is saved immediately');
 assert.equal((await state()).arrival[1],false,'Fixture pair marked Not Arrived before first Cycle 2 score');
 await val([
  '(()=>{const s=P5App.getState(),m=P5Continuous.active(s)[0];',
  'if(!m||m.teams.flat().includes(1))throw Error("Late pair incorrectly assigned before check-in");',
  'if(s.arrival[1]!==false)throw Error("Arrival got reset before first score");',
  'm.score=[3,2];m.confirmed=true;P5Continuous.dispatch(s);',
  'localStorage.setItem(P5App.key,JSON.stringify(s));if(JSON.parse(localStorage.getItem(P5App.key)).arrival[1]!==false)throw Error("Saved arrival not preserved");location.reload();return true})()'
 ].join(''));
 await until(()=>val('typeof P5App!=="undefined"&&P5App.getState().stage==="stage1"'),'reload after late match');
 const lateDiag=await val("({arrival:P5App.getState().arrival?.[1],flow:P5App.getState().matchFlow,cycle:P5App.getState().continuous?.cycle,stage:P5App.getState().stage,html:document.querySelector(\"#americano\")?.textContent?.includes(\"LATE ARRIVAL\"),panel:!!document.querySelector(\".p5-cont-arrival\"),scored:P5App.getState().rounds.flatMap(r=>r.matches).filter(m=>m?.cycle===2&&m.confirmed).length})");console.log('LATE ARRIVAL DIAG',lateDiag);
 await until(()=>val('!!document.querySelector("#americano .p5-cont-arrival")'),'late arrival panel remains after first result');
 assert(!(await val('!!document.querySelector("#americano [data-act=continuous-reshuffle]")')),'Reshuffle locked after cycle scoring');
 if(!(await val('!!document.querySelector("#americano .p5-cont-arrival-body:not([hidden])")')))await tap('#americano [data-act="continuous-arrival-open"]');
 const lateBefore=await state(),liveLate=lateBefore.rounds.flatMap(r=>r.matches).filter(m=>m?.cycle===2&&!m.confirmed).map(m=>m.id);
 const oldScore=lateBefore.rounds.flatMap(r=>r.matches).filter(m=>m?.cycle===2&&m.confirmed).map(m=>({id:m.id,score:m.score}));
 await tap('#americano [data-act="continuous-arrival-toggle"][data-id="1"]');
 const lateAfter=await state();
 assert.equal(lateAfter.arrival[1],true,'Late pair checked in successfully');
 assert(liveLate.every(id=>lateAfter.rounds.flatMap(r=>r.matches).some(m=>m?.id===id&&!m.confirmed)),'Late check-in cannot change already assigned courts');
 assert.deepEqual(lateAfter.rounds.flatMap(r=>r.matches).filter(m=>m?.cycle===2&&m.confirmed).map(m=>({id:m.id,score:m.score})),oldScore,'Late arrival preserves confirmed history');
 console.log('PASS late Check In after scores, reshuffle locked, active courts and results unchanged');


 // Browse the older Cycle 1 and safely correct its score while Cycle 2 is running.
 await tap('#americano [data-act="continuous-history-toggle"]');
 await tap('#americano [data-act="continuous-history-cycle"][data-cycle="1"]');
 const oldHistory=await state();
 assert.equal(oldHistory.ui.contHistoryCycle,1,'Cycle 1 selected in history');
 assert(await val('!!document.querySelector("#americano .p5-cont-fixture button[data-act=score]")'),'Archived results remain editable');
 const pastFixture=oldHistory.rounds.flatMap(r=>r.matches).find(m=>m?.cycle===1&&m.confirmed);
 const activeBefore=JSON.stringify(oldHistory.rounds.flatMap(r=>r.matches).filter(m=>m?.cycle===2));
 const queueBefore=JSON.stringify(oldHistory.continuous.queue);
 await tap('#americano .p5-cont-fixture button[data-act="score"]');
 await until(isModal,'Cycle 1 edit score');
 await val('(()=>{const a=document.querySelector("#p5-score-a"),b=document.querySelector("#p5-score-b");a.value="4";b.value="1";a.dispatchEvent(new Event("change",{bubbles:true}));b.dispatchEvent(new Event("change",{bubbles:true}));})()');
 await tap('#p5-modal-root [data-act="modal-save"]');
 await until(()=>val('!!document.querySelector("#p5-modal-root .p5-cont-score-review")'),'Cycle 1 historical score review');
 await tap('#p5-modal-root [data-act="continuous-score-confirm"]');
 await until(async()=>!(await isModal()),'Cycle 1 score corrected');
 const archivedCorrected=await state();
 assert(archivedCorrected.rounds.flatMap(r=>r.matches).some(m=>m?.cycle===1&&m.score?.[0]===4&&m.score?.[1]===1),'Cycle 1 corrected score retained');
 assert.equal(JSON.stringify(archivedCorrected.rounds.flatMap(r=>r.matches).filter(m=>m?.cycle===2)),activeBefore,'Historical score correction cannot regenerate Cycle 2 courts');
 assert.equal(JSON.stringify(archivedCorrected.continuous.queue),queueBefore,'Historical score correction cannot reorder Cycle 2 queue');
 console.log('PASS archived Cycle 1: selectable in Cycle 2, review/edit score, no reschedule');

 // Finish cycle 2 and exercise Stage 2 choice.
 await val([
  '(()=>{const s=P5App.getState();let steps=0;while(!P5Continuous.complete(s)&&steps++<200){',
  'const next=P5Continuous.active(s)[0];if(!next)break;next.score=[3,2];next.confirmed=true;P5Continuous.dispatch(s);}',
  'if(!P5Continuous.complete(s))throw Error("Could not complete Cycle 2");',
  'localStorage.setItem(P5App.key,JSON.stringify(s));location.reload();return true})()'
 ].join(''));
 await until(()=>val('!!document.querySelector("#americano .p5-cont-final-actions")'),'Cycle 2 complete');
 await val('localStorage.setItem("p5qaCompleteCycle",JSON.stringify(P5App.getState()))');
 await tap('#americano [data-act="continuous-stage2"]');
 await until(isModal,'Stage 2 confirmation');
 await tap('#p5-modal-root [data-act="modal-save"]');
 await until(()=>val('P5App.getState().stage==="stage1finished"'),'Stage 2 config transition');
 assert(await val('!!document.querySelector("#ko-format")'),'Stage 2 uses native Knockout format setup');
 assert.equal((await state()).rounds.flatMap(r=>r.matches).filter(m=>m?.cycle===1&&m.confirmed).length,15,'Stage 2 preserves Cycle 1');
 console.log('PASS Stage 2 action: canonical KO configuration without dropping prior cycles');
 // Independent Finish Tournament route must use the preserved cycle scores.
 await val('(()=>{localStorage.setItem(P5App.key,localStorage.getItem("p5qaCompleteCycle"));location.reload();return true})()');
 await until(()=>val('!!document.querySelector("#americano [data-act=continuous-finish]")'),'restore completed Continuous tournament');
 await tap('#americano [data-act="continuous-finish"]');
 await until(isModal,'Finish Tournament confirmation');
 await tap('#p5-modal-root [data-act="modal-save"]');
 await until(()=>val('P5App.getState().stage==="champion"'),'Finish Tournament champion reveal');
 const finalTournament=await state();
 assert.equal(finalTournament.ko.format,'none','Finish Tournament must NOT accidentally schedule Stage 2');
 assert.equal(finalTournament.rounds.flatMap(r=>r.matches).filter(m=>m?.confirmed).length,30,'Final result retains every scored match from two cycles');
 console.log('PASS Finish Tournament route: champion summary, no KO and both cycles retained');





 // Shared Stage 2 regression: all four pairing variants in both games,
 // plus partial Continuous in all Americano pairing variants.
 const stage2Original=await state();
 for(const game of ['americano','mexicano']){
  for(const pairing of ['normal','flexible','fp','structured']){
   const mode=(['normal','flexible'].includes(pairing)?'individual':pairing)+'-'+game;
   for(const flow of (game==='americano'?['rounds','continuous']:['rounds'])){
    for(const format of ['single','double']){
     const setup='('+function(mode,pairing,flow){
      const s=P5App.getState(),fixed=pairing==='fp',structured=pairing==='structured';
      const roster=Array.from({length:8},(_,i)=>({id:i+1,names:fixed?['P'+(i+1)+' A','P'+(i+1)+' B']:['P'+(i+1)],...(structured?{group:i<4?'A':'B'}:{})}));
      const teams=fixed?[[[1],[2]],[[3],[4]],[[5],[6]],[[7],[8]]]:structured?[[[1,5],[2,6]],[[3,7],[4,8]]]:[[[1,2],[3,4]],[[5,6],[7,8]]];
      const schedule=[];
      for(let i=0;i<teams.length;i+=2)schedule.push({index:schedule.length,eligibleIds:roster.map(p=>p.id),matches:teams.slice(i,i+2).map((t,j)=>({id:'stage2-'+i+'-'+j,court:j+1,teams:t,confirmed:true,score:[3,2]}))});
      Object.assign(s,{stage:'stage1',mode,matchFlow:flow,continuous:null,session:'Stage 2 QA',roster,nextId:9,courts:2,initialCourts:2,currentRound:schedule.length-1,viewRound:schedule.length-1,rounds:schedule,initialSchedule:schedule,matchFormat:'total5',ko:null,qualification:null,koFormat:'',koMatchFormat:'',koFinalFormat:'',sitout:[],sitoutPending:{},pendingParticipants:[],pendingCourts:null,groupConfig:{labels:['Left','Right']},rules:{...P5AdvancedRules.blank(),fixedEnabled:pairing==='flexible',pairs:pairing==='flexible'?[[1,2]]:[]},arrival:Object.fromEntries(roster.map(p=>[p.id,true])),availabilityById:Object.fromEntries(roster.map(p=>[p.id,'ACTIVE'])),ui:{...s.ui,modal:null,menuOpen:false,submenus:[],stageTab:'stage1'}});
      if(flow==='continuous'){
       const partialPlan=schedule.map(r=>({...r,matches:r.matches.map(m=>({...m,confirmed:false,score:null}))}));
       if(!fixed)partialPlan.push({index:partialPlan.length,matches:[{id:'future',court:1,teams:structured?[[1,6],[2,5]]:pairing==='flexible'?[[1,2],[5,6]]:[[1,3],[5,7]]}]});
       P5Continuous.create(s,partialPlan);
       s.continuous.paused=true;
       for(const m of P5Continuous.active(s)){m.score=[3,2];m.confirmed=true;}
       if(P5Continuous.complete(s))throw Error('Expected partial cycle');
      }
      localStorage.setItem(P5App.key,JSON.stringify(s));location.reload();return true;
     }.toString()+')('+[mode,pairing,flow].map(JSON.stringify).join(',')+')';
     await val(setup);
     await until(()=>val('P5App.getState().stage==="stage1"&&P5App.getState().mode==='+JSON.stringify(mode)),'Stage 2 QA fixture');
     const scores=await val('JSON.stringify(P5App.getState().rounds.flatMap(r=>r.matches).filter(m=>m?.confirmed).map(m=>[m.id,m.score]))');
     const clicked=await val('(()=>{const b=document.querySelector("#americano .p5-cont-run-actions [data-act=continuous-finish]")||document.querySelector("#americano .p5-v26-session-control [data-act=finish-stage1]")||document.querySelector("#americano [data-act=finish-stage1]");if(!b)return false;b.click();return true})()');
     assert(clicked,'Finish Stage 1 action missing '+pairing+' '+game+' '+flow);
     await until(isModal,'Stage 1 finish dialog');
     if(await val('!!document.querySelector("#p5-modal-root [data-act=balance-finish]")')){
      await val('document.querySelector("#p5-modal-root [data-act=balance-finish]").click();true');
      await until(()=>val('!!document.querySelector("#p5-modal-root [data-act=modal-save]")'),'fairness warning confirmed');
     }
     await val('document.querySelector("#p5-modal-root [data-act=modal-save]").click();true');
     await until(()=>val('P5App.getState().stage==="stage1finished"'),'all modes reach Stage 2 configuration '+pairing+' '+game+' '+flow);
     await val('(()=>{for(const [id,v] of '+JSON.stringify([['ko-format',format],['ko-match-format','first4'],['ko-final-format','first6']])+'){const e=document.getElementById(id);e.value=v;e.dispatchEvent(new Event("change",{bubbles:true}));}return true})()');
     await val('document.querySelector("#americano [data-act=start-ko]").click();true');
     await until(()=>val('!!document.querySelector("#p5-modal-root [data-act=qualification-confirm]")'),'qualifiers '+pairing+' '+game+' '+flow);
     await val('document.querySelector("#p5-modal-root [data-act=qualification-confirm]").click();true');
     await until(()=>val('P5App.getState().stage==="ko"'),'KO dispatch '+pairing+' '+game+' '+flow+' '+format);
     const result=await state();
     assert.equal(result.ko.format,format);
     assert(result.ko.active.length>0,'KO court must dispatch');
     assert.equal(await val('JSON.stringify(P5App.getState().rounds.flatMap(r=>r.matches).filter(m=>m?.confirmed).map(m=>[m.id,m.score]))'),scores,'Stage 1 scores changed');
     if(pairing==='structured')assert(result.ko.teams.every(t=>t.ids.length===2&&t.ids.filter(id=>id<=4).length===1),'Structured KO must retain Group A + B');
     if(pairing==='flexible')assert(result.ko.teams.some(t=>t.ids.includes(1)&&t.ids.includes(2)),'Locked pair must remain together');
     console.log('PASS Stage 2',game,pairing,flow,format);
    }
   }
  }
 }
 await val('localStorage.setItem(P5App.key,'+JSON.stringify(JSON.stringify(stage2Original))+');location.reload();true');
 await until(()=>val('P5App.getState().stage==="champion"'),'restore original QA state');

 // PR52 shared-foundation visual parity: measure real computed geometry at phone/tablet
 // sizes for every registered Americano/Mexicano pairing mode and match flow.
 const paritySamples=[];
 for(const [device,w,h] of [['iPhone',390,844],['iPad',1194,834]]){
  await size(w,h);
  for(const mode of ['fp-americano','individual-americano','structured-americano','fp-mexicano','individual-mexicano','structured-mexicano']){
   for(const flow of (mode.endsWith('-americano')?['rounds','continuous']:['rounds'])){
    const setup='(()=>{'+
     'const s=P5App.getState(),mode='+JSON.stringify(mode)+',flow='+JSON.stringify(flow)+';'+
     'const fixed=mode.startsWith("fp-"),structured=mode.startsWith("structured-");'+
     'const roster=Array.from({length:8},(_,i)=>({id:i+1,names:fixed?["P"+(i+1)+" A","P"+(i+1)+" B"]:["P"+(i+1)],...(structured?{group:i<4?"A":"B"}:{})}));'+
     'const pairs=fixed?[[[1],[2]],[[3],[4]]]:structured?[[[1,5],[2,6]],[[3,7],[4,8]]]:[[[1,2],[3,4]],[[5,6],[7,8]]];'+
     'const matches=pairs.map((teams,i)=>({id:"ui-parity-"+i,court:i+1,teams,score:null,confirmed:false}));'+
     'const schedule=[{index:0,matches,eligibleIds:roster.map(p=>p.id)}];'+
     'Object.assign(s,{stage:"stage1",mode,matchFlow:flow,continuous:null,session:"UI Parity Lab",'+
     'roster,nextId:9,courts:2,currentRound:0,viewRound:0,matchFormat:"total5",'+
     'rounds:flow==="continuous"?[]:schedule,initialSchedule:JSON.parse(JSON.stringify(schedule)),initialCourts:2,'+
     'sitout:[],sitoutPending:{},pendingParticipants:[],groupConfig:{labels:["Left","Right"]},'+
     'arrival:Object.fromEntries(roster.map(p=>[p.id,true])),'+
     'availabilityById:Object.fromEntries(roster.map(p=>[p.id,"ACTIVE"])),'+
     'ui:{...s.ui,modal:null,contHistoryOpen:false,contHistoryCycle:1,contHistoryRound:1}});'+
     'if(flow==="continuous")P5Continuous.create(s,schedule);'+
     'localStorage.setItem(P5App.key,JSON.stringify(s));window.p5BeforeParityReload=true;location.reload();return true})()';
    await val(setup);
    await until(()=>val('document.readyState==="complete"&&!window.p5BeforeParityReload&&window.P5App?.getState()?.stage==="stage1"&&!!document.querySelector("#americano .p5-stage1-score-grid .court.p5sm-card .p5-score-tap")'),
     'dashboard '+device+' '+mode+' '+flow);
    const measured=await val('(()=>{'+
     'const root=document.querySelector("#americano"),board=root.querySelector(".p5-v26-round-card");'+
     'const courts=[...board.querySelectorAll(".p5-stage1-score-grid>.court.p5sm-card")];'+
     'const card=courts[0],score=card?.querySelector(".p5-score-tap"),leader=root.querySelector(".p5-b41-leaderboard");'+
     'const r=e=>e?.getBoundingClientRect(),b=r(board),c=r(card),z=r(score);'+
     'return {boardWidth:b?.width,courtWidth:c?.width,courtHeight:c?.height,scoreHeight:z?.height,'+
     'scoreWidth:z?.width,courtCount:courts.length,scoreCount:card?.querySelectorAll(".p5-score-tap").length,'+
     'overflow:Math.max(0,...courts.map(el=>el.scrollWidth-el.clientWidth)),'+
     'font:getComputedStyle(card).fontFamily,leaderWidth:r(leader)?.width,'+
     'roundTitleSize:getComputedStyle(board.querySelector(".p5-v26-round-title h2")).fontSize};'+
     '})()');
    assert(measured.boardWidth>250&&measured.courtWidth>100&&measured.scoreHeight>=38&&measured.scoreCount===2,
     'Scorecard measured geometry invalid '+JSON.stringify({device,mode,flow,measured}));
    assert(measured.overflow<=3,'Court cards must never horizontally overflow '+JSON.stringify({device,mode,flow,measured}));
    await tap('#americano .p5-stage1-score-grid>.court.p5sm-card .p5-score-tap');
    await until(isModal,'shared score modal '+device+' '+mode+' '+flow);
    await checkScorePickers('#p5-modal-root .p5-score-entry');
    const modal=await val('(()=>{'+
     'const box=document.querySelector("#p5-modal-root .p5-cont-score-clean"),r=box?.getBoundingClientRect();'+
     'const fmt=box?.querySelector(".p5-polish-entry-overline span")?.textContent.trim();'+
     'const hint=box?.querySelector("#p5-score-dual-hint")?.textContent.trim();'+
     'const sideLabels=[...(box?.querySelectorAll(".p5-polish-team-label")||[])];'+
     'const duplicate=box?.querySelector("#modal-error");'+
     'return {exists:!!box,width:r?.width,format:fmt,hint,labelsHidden:sideLabels.every(x=>getComputedStyle(x).display==="none"),'+
     'duplicateHidden:!!duplicate&&getComputedStyle(duplicate).display==="none",scoreInputs:box?.querySelectorAll(".p5-score-control").length};'+
     '})()');
    assert(modal.exists&&modal.format==='TOTAL OF 5'&&modal.hint==='Enter one score; the other updates.'&&
     modal.labelsHidden&&modal.duplicateHidden&&modal.scoreInputs===2,
     'Score modal drift across mode/flow '+JSON.stringify({device,mode,flow,modal}));
    await tap('#p5-modal-root [data-act="modal-cancel"]');
    await until(async()=>!(await isModal()),'score cancel '+device+' '+mode+' '+flow);
    paritySamples.push({device,mode,flow,...measured,modalWidth:modal.width});
   }
  }
 }
 for(const device of ['iPhone','iPad']){
  for(const kind of ['fp','individual','structured']){
   const variants=paritySamples.filter(x=>x.device===device&&x.mode.startsWith(kind+'-'));
   const baseline=variants.find(x=>x.mode.endsWith('-americano')&&x.flow==='rounds');
   assert(baseline,'Missing baseline for '+device+' '+kind);
   for(const x of variants){
    assert(Math.abs(x.courtWidth-baseline.courtWidth)<=4,'Court width diverges from master '+JSON.stringify({device,mode:x.mode,flow:x.flow,baseline:baseline.courtWidth,actual:x.courtWidth}));
    assert(Math.abs(x.courtHeight-baseline.courtHeight)<=7,'Court height diverges from master '+JSON.stringify({device,mode:x.mode,flow:x.flow,baseline:baseline.courtHeight,actual:x.courtHeight}));
    assert(Math.abs(x.scoreHeight-baseline.scoreHeight)<=2,'Score entry height diverges from master '+JSON.stringify({device,mode:x.mode,flow:x.flow,baseline:baseline.scoreHeight,actual:x.scoreHeight}));
    assert(Math.abs(x.modalWidth-baseline.modalWidth)<=2,'Score modal width diverges from master '+JSON.stringify({device,mode:x.mode,flow:x.flow,baseline:baseline.modalWidth,actual:x.modalWidth}));
    assert(x.font===baseline.font&&x.roundTitleSize===baseline.roundTitleSize,'Shared dashboard typography diverges '+JSON.stringify({device,mode:x.mode,flow:x.flow,font:x.font,title:x.roundTitleSize}));
   }
  }
 }
 console.log('SHARED DASHBOARD PARITY MATRIX '+JSON.stringify(paritySamples.map(({device,mode,flow,courtWidth,courtHeight,scoreHeight,modalWidth,overflow})=>({device,mode,flow,courtWidth,courtHeight,scoreHeight,modalWidth,overflow}))));
 console.log('PASS shared Americano/Mexicano UI parity (6 pairing modes + 3 continuous variants) on iPhone and iPad');


 // PR52: visual QA for the reported 18-player / 3-court By Rounds Resting Players case.
 for(const [device,width,height] of [['iPhone',390,844],['iPad',1194,834]]){
  await size(width,height);
  const fixture='(()=>{'+
   'const s=P5App.getState(),roster=Array.from({length:18},(_,i)=>({id:i+1,names:["PLAYER "+(i+1)]}));'+
   'const matches=[0,1,2].map(i=>({id:"rest-parity-"+i,court:i+1,teams:[[i*4+1,i*4+2],[i*4+3,i*4+4]],score:null,confirmed:false}));'+
   'const rounds=[{index:0,matches,eligibleIds:roster.map(x=>x.id)}];'+
   'Object.assign(s,{stage:"stage1",mode:"individual-americano",matchFlow:"rounds",continuous:null,'+
   'roster,nextId:19,courts:3,rounds,currentRound:0,viewRound:0,session:"RESTING QA",date:"2026-11-19",matchFormat:"total5",'+
   'initialSchedule:JSON.parse(JSON.stringify(rounds)),initialCourts:3,'+
   'sitout:[],sitoutPending:{},availabilityById:Object.fromEntries(roster.map(p=>[p.id,"ACTIVE"])),'+
   'arrival:Object.fromEntries(roster.map(p=>[p.id,true])),pendingParticipants:[],ui:{...s.ui,modal:null}});'+
   'localStorage.setItem(P5App.key,JSON.stringify(s));window.p5BeforeParityReload=true;location.reload();return true})()';
  await val(fixture);
  await until(()=>val('document.readyState==="complete"&&!window.p5BeforeParityReload&&window.P5App?.getState().session==="RESTING QA"&&P5App.getState().roster.length===18&&document.querySelectorAll("#americano .p5-v26-flow-combo>.p5-rest-card .resting-pair-chip").length===6'),'By Rounds Resting UI '+device);
  const restingLayout=await val('(()=>{'+
   'const card=document.querySelector("#americano .p5-v26-flow-combo>.p5-rest-card"),list=card?.querySelector(".resting-pair-list");'+
   'const chips=[...(list?.querySelectorAll(".resting-pair-chip")||[])];'+
   'const boxes=chips.map(x=>x.getBoundingClientRect()),style=list?getComputedStyle(list):null,'+
   'chip=chips[0]?getComputedStyle(chips[0]):null;'+
   'const cols=style?.gridTemplateColumns?.split(" ").filter(Boolean).length;'+
   'return {label:card?.querySelector("h3")?.textContent?.trim(),count:chips.length,'+
   'display:style?.display,cols,gap:style?.gap,chipHeight:boxes[0]?.height,'+
   'rows:boxes.length?new Set(boxes.map(x=>Math.round(x.top))).size:0,'+
   'overflow:Math.max(0,...chips.map(x=>x.scrollWidth-x.clientWidth)),'+
   'cardOverflow:card?Math.max(0,card.scrollWidth-card.clientWidth):999,'+
   'chipBg:chip?.backgroundColor,chipFont:chip?.fontSize};'+
   '})()');
  assert(restingLayout.label?.startsWith('RESTING PLAYERS')&&restingLayout.count===6,
   'All six resting players must remain visible '+JSON.stringify({device,restingLayout}));
  assert(restingLayout.display==='grid'&&restingLayout.cols===3&&restingLayout.rows===2&&restingLayout.chipHeight>=30,
   'Resting chips must wrap to 3 balanced columns and 2 rows '+JSON.stringify({device,restingLayout}));
  assert(restingLayout.overflow<=2&&restingLayout.cardOverflow<=2,
   'Resting list must not overflow on '+device+': '+JSON.stringify(restingLayout));
  console.log('PASS By Rounds Resting Players '+device+': six balanced chips, 3x2, no overflow');
 }




 // Native dropdown, both sides of a swap, and score protection in each Americano/Mexicano pairing.
 for(const [mode,flow] of [
  ['individual-americano','rounds'],['individual-americano','continuous'],
  ['fp-americano','rounds'],['fp-americano','continuous'],
  ['structured-americano','rounds'],['structured-americano','continuous'],
  ['individual-mexicano','rounds'],['fp-mexicano','rounds'],['structured-mexicano','rounds']
 ]){
  const checkpoint=await val('('+function(mode,flow){
   const s=P5App.getState(),fixed=mode.startsWith('fp-'),structured=mode.startsWith('structured-');
   const roster=Array.from({length:16},(_,i)=>({id:i+1,names:fixed?['Player '+(i+1),'Partner '+(i+1)]:['Player '+(i+1)],group:i%2===0?'A':'B'}));
   const match=(id,court,a,b,scored=false)=>({id,court,teams:fixed?[[a],[b]]:[[a,a+1],[b,b+1]],
    confirmed:scored,score:scored?[3,2]:null,cycle:1,fixtureKey:id});
   const history=match('SW-HISTORY',1,5,13,true);
   const matches=[match('SW-ONE',1,1,3),match('SW-TWO',2,5,7),match('SW-SCORED',3,9,11,true)];
   const browsable=mode.endsWith('-americano')&&flow==='rounds';
   const prior=[{index:0,matches:[history]}];
   if(browsable)prior.push({index:1,matches:[match('SW-HISTORY-2',1,1,13,true)]});
   const roundIndex=prior.length;
   const rounds=[...prior,{index:roundIndex,matches}];
   Object.assign(s,{stage:'stage1',mode,matchFlow:flow,roster,ko:null,courts:3,nextId:17,currentRound:browsable?0:roundIndex,
    viewRound:browsable?0:roundIndex,rounds,initialSchedule:rounds,initialCourts:3,pendingCourts:null,needsAvailabilityRebuild:false,
    pendingParticipants:[],rules:P5AdvancedRules.blank(),groupConfig:{labels:['Left','Right']},
    session:'Court Swap · QA',matchFormat:'total5',sitout:[],sitoutPending:{},
    continuous:flow==='continuous'?{cycle:1,queue:[],total:4,scheduled:4,paused:false,fixed,serial:4}:null,
    availabilityById:Object.fromEntries(roster.map(p=>[p.id,p.id>=15?'SIT_OUT':'ACTIVE'])),
    ui:{...s.ui,modal:null,menuOpen:false,p5Pr36View:'rounds',contArrivalOpen:false,contHistoryOpen:false}});
   P5Availability.sync(s);
   localStorage.setItem(P5App.key,JSON.stringify(s));
   window.p5BeforeSwapReload=true;
   location.reload();
   return {history,prior,matches,browsable,roundIndex};
  }.toString()+')('+[mode,flow].map(JSON.stringify).join(',')+')');
  await size(390,844);
  const source='[data-act="replace-player"][data-match="SW-ONE"][data-side="0"][data-slot="0"]';
  if(checkpoint.browsable){
   const roundSelector='.round-picker .roundbuttons [data-act="round"][data-round="2"]';
   await until(()=>val('document.readyState==="complete"&&!window.p5BeforeSwapReload&&!!document.querySelector('+JSON.stringify(roundSelector)+')'),'restored scored rounds before navigating to Round 3');
   await tap(roundSelector);
   assert.equal((await state()).currentRound,0,'Match navigation must keep the scheduling cursor');
   assert.equal((await state()).viewRound,2);
   assert.match(await val('document.querySelector(".p5-stage-head").textContent'),/Progress\s*Round 3\/3/);
  }

  await until(()=>val('document.readyState==="complete"&&!window.p5BeforeSwapReload&&!!document.querySelector('+JSON.stringify(source)+')'),mode+'/'+flow+' swap fixture ready');
  await tap(source);
  await until(()=>val('!!document.getElementById("p5-replacement-select")'),'replacement selector');
  const candidate=await val('(()=>{const o=Array.from(document.getElementById("p5-replacement-select").options).find(o=>o.value==="5:0");return {name:o.textContent.trim(),group:o.parentElement.label,disabled:o.disabled};})()');
  assert.match(candidate.name,/1 played · Court 2/);
  if(mode.startsWith('fp-'))assert.match(candidate.name,/Player 5 & Partner 5/);
  assert.equal(candidate.group,'ON COURT · SWAP');
  assert.equal(candidate.disabled,false);
  assert.equal(await val('Array.from(document.getElementById("p5-replacement-select").options).find(o=>o.value==="15:0").disabled'),true,'Sit Out blocked');
  if(flow==='rounds')assert.match(await val('Array.from(document.getElementById("p5-replacement-select").options).find(o=>o.value==="9:0").textContent'),/Score entered/);
  if(mode.startsWith('structured-'))assert.equal(await val('Array.from(document.getElementById("p5-replacement-select").options).find(o=>o.value==="6:0").disabled'),true,'Cross-group swap blocked');
  const selectSwap='(()=>{const e=document.getElementById("p5-replacement-select");e.value="5:0";e.dispatchEvent(new Event("change",{bubbles:true}));})()';
  await val(selectSwap);
  assert.equal(await val('document.querySelector("[data-act=replace-save]").textContent'),'Confirm Swap');
  assert.match(await val('document.getElementById("p5-replacement-preview").textContent'),/Court 1.*Player 1.*out.*Player 5.*in[\s\S]+Court 2.*Player 5.*out.*Player 1.*in/);
  await tap('[data-act="replace-cancel"]');
  assert.deepEqual((await state()).rounds[checkpoint.roundIndex].matches,checkpoint.matches,'Cancel leaves both courts unchanged');
  await tap(source);
  await val(selectSwap);
  await tap('[data-act="replace-save"]');
  const result=await state(),lineups=result.rounds[checkpoint.roundIndex].matches;
  assert.deepEqual(lineups[0].teams,[[5,...checkpoint.matches[0].teams[0].slice(1)],checkpoint.matches[0].teams[1]]);
  assert.deepEqual(lineups[1].teams,[[1,...checkpoint.matches[1].teams[0].slice(1)],checkpoint.matches[1].teams[1]]);
  assert.deepEqual(lineups[2],checkpoint.matches[2],'Confirmed court scores and assignments stay intact');
  assert.deepEqual(result.rounds.slice(0,checkpoint.roundIndex),checkpoint.prior,'Prior scores stay intact');
  const scoredCard='[data-act="score"][data-match="SW-ONE"] .p5-score-tap';
  await tap(scoredCard);
  await val('(()=>{const score=document.getElementById("p5-score-a");score.value="3";score.dispatchEvent(new Event("change",{bubbles:true}));})()');
  await tap('#p5-modal-root '+source);
  assert.equal(await val('Array.from(document.getElementById("p5-replacement-select").options).find(o=>o.value==="1:0").disabled'),true,'An entered draft locks swap');
  await tap('[data-act="replace-cancel"]');
  assert.equal(await val('document.getElementById("p5-score-a").value'),'3','Cancel preserves draft');
  await tap('#p5-modal-root [data-act="modal-cancel"]');

  await tap(source);
  const sameCourt=await val('Array.from(document.getElementById("p5-replacement-select").options).find(o=>o.value==="3:0").disabled');
  const fixed=mode.startsWith('fp-');
  assert.equal(sameCourt,fixed,'An opponent is eligible for same-court swap only when pairs are flexible');
  if(fixed){
   await tap('[data-act="replace-cancel"]');
  }else{
   assert.equal(await val('Array.from(document.getElementById("p5-replacement-select").options).find(o=>o.value==="2:0").disabled'),true,'Current partner cannot be chosen');
   await val('(()=>{const e=document.getElementById("p5-replacement-select");e.value="3:0";e.dispatchEvent(new Event("change",{bubbles:true}));})()');
   assert.match(await val('document.getElementById("p5-replacement-preview").textContent'),/Court 1 · Player 3 & Player 2 vs Player 5 & Player 4/);
   await tap('[data-act="replace-save"]');
   const partnerSwap=await state();
   assert.deepEqual(partnerSwap.rounds[checkpoint.roundIndex].matches[0].teams,[[3,2],[5,4]],'Partners swap in one match');
   assert.deepEqual(partnerSwap.rounds[checkpoint.roundIndex].matches.slice(1),lineups.slice(1),'Other live and scored courts remain unchanged');
   assert.deepEqual(partnerSwap.rounds.slice(0,checkpoint.roundIndex),checkpoint.prior);
  }

  if(mode.endsWith('-mexicano')){
   for(const fixtureId of ['SW-ONE','SW-TWO']){
    await tap('[data-act="score"][data-match="'+fixtureId+'"] .p5-score-tap');
    await val('(()=>{const score=document.getElementById("p5-score-a");score.value="3";score.dispatchEvent(new Event("change",{bubbles:true}));})()');
    await tap(save);
    await until(async()=>!(await isModal()),'count score on the swapped lineup');
   }
   const played=await state();
   const scores=played.rounds[checkpoint.roundIndex].matches;
   assert(scores.every(m=>m.confirmed),'All modified matches use native scoring');
   const expected=await val('(()=>{const s=P5App.getState();let seed=s.seed;const random=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};return P5EngineRegistry.engine(s.mode).next(s,P5App.statistics(),random).matches.map(m=>m.teams);})()');
   await tap('[data-act="next-round"]');
   await until(()=>val('P5App.getState().currentRound===2'),'Mexicano rebuilt the next round');
   const next=await state();
   assert.deepEqual(next.rounds[checkpoint.roundIndex].matches,scores,'Next-round matchmaking preserves confirmed swaps');
   assert.deepEqual(next.rounds[2].matches.map(m=>m.teams),expected,'Next round uses canonical rankings after scoring the swapped lineups');
  }
  console.log('PASS '+mode+'/'+flow+' swap: same court, cross-court, eligibility and score protection');
 }

 // Verify both resource buttons from Menu & Settings in every supported flow.
 async function openResource(action){
  await val(`(()=>{const menu=document.querySelector('details[data-menu-key="root"]');if(!menu.open)menu.querySelector('summary').click();
   const section=menu.querySelector('details[data-submenu="roster"]');if(!section.open)section.querySelector('summary').click();
  })()`);
  await tap('[data-act="'+action+'"]');
  await until(isModal,action+' modal');
 }
 async function requestCourts(count){
  await openResource('manage-courts');
  await val('document.getElementById("court-count-menu").value='+JSON.stringify(String(count)));
  await tap(save);
  await until(async()=>!(await isModal()),'court capacity saved');
 }
 async function confirmManagementScore(matchId,flow){
  await tap('[data-act="score"][data-match="'+matchId+'"] .p5-score-tap');
  await until(isModal,'score '+matchId);
  await val(`(()=>{const input=document.getElementById('p5-score-a');input.value='3';input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await tap(save);
  if(flow==='continuous')await tap('[data-act="continuous-score-confirm"]');
  await until(async()=>!(await isModal()),'score confirmed '+matchId);
 }
 for(const [mode,flow] of [
  ['individual-americano','rounds'],['individual-americano','continuous'],
  ['fp-americano','rounds'],['fp-americano','continuous'],
  ['structured-americano','rounds'],['structured-americano','continuous'],
  ['individual-mexicano','rounds'],['fp-mexicano','rounds'],['structured-mexicano','rounds']
 ]){
  await val('('+function(mode,flow){
   const s=P5App.getState(),fixed=mode.startsWith('fp-'),structured=mode.startsWith('structured-');
   const roster=Array.from({length:fixed?8:16},(_,i)=>({id:i+1,names:fixed?['Player '+(i+1),'Partner '+(i+1)]:['Player '+(i+1)],group:i%2===0?'A':'B'}));
   Object.assign(s,{stage:'stage1',mode,matchFlow:flow,roster,ko:null,courts:2,nextId:roster.length+1,currentRound:0,
    viewRound:0,rounds:[],initialCourts:2,pendingCourts:null,needsAvailabilityRebuild:false,pendingParticipants:[],
    rules:P5AdvancedRules.blank(),groupConfig:{labels:['Left','Right']},session:'Resource QA',matchFormat:'total5',
    availabilityById:Object.fromEntries(roster.map(p=>[p.id,'ACTIVE'])),
    ui:{...s.ui,modal:null,menuOpen:false,p5Pr36View:'rounds',contArrivalOpen:false,contHistoryOpen:false}});
   P5Availability.sync(s);
   const ids=roster.map(p=>p.id),engine=P5EngineRegistry.engine(mode),rng=()=>0.37;
   const plan=engine.dynamic?[engine.next(s,P5UI.statistics(s),rng)]:structured?P5Structured.build(s,rng):engine.build(ids,2,rng);
   s.initialSchedule=plan;
   if(flow==='continuous'){
    P5Continuous.create(s,plan);
    for(let i=0;i<8;i++){
     const played=P5Continuous.active(s)[0];
     if(!played)throw Error('QA cycle ran out of matches before late check-in');
     played.score=[3,2];played.confirmed=true;
     P5Continuous.dispatch(s);
    }
   }
   else{ s.rounds=plan;s.continuous=null; }
   localStorage.setItem(P5App.key,JSON.stringify(s));
   window.p5BeforeResourcesReload=true;
   location.reload();
  }.toString()+')('+[mode,flow].map(JSON.stringify).join(',')+')');
  await size(390,844);
  await until(()=>val('document.readyState==="complete"&&!window.p5BeforeResourcesReload&&window.P5App?.getState().session==="Resource QA"'),'resource dashboard ready');
  const initial=await state(),initialMatches=initial.rounds[0].matches.filter(Boolean);
  await openResource('manage-players');
  await tap('.p5-b31-roster-list [data-act="manage-participant"][data-id="1"]');
  await until(()=>val('!!document.querySelector("#p5-modal-root [data-rename-id]")'),'rename participant');
  await val('document.querySelector("#p5-modal-root [data-rename-id]").value="Renamed Player"');
  await tap(save);
  await until(async()=>!(await isModal()),'saved rename');
  assert.equal((await state()).roster[0].names[0],'Renamed Player');
  assert.deepEqual((await state()).rounds,initial.rounds,'Rename leaves fixtures intact');

  const add=async (label,group)=>{
   await openResource('manage-players');
   await tap('[data-act="add-live"]');
   await until(()=>val('!!document.getElementById("live-add-a")'),'add participant form');
   await val('('+function(label,group){
    document.getElementById('live-add-a').value=label;
    const partner=document.getElementById('live-add-b'),selector=document.getElementById('p5-51-live-group');
    if(partner)partner.value=label+' Partner';
    if(selector)selector.value=group;
   }.toString()+')('+[label,group].map(JSON.stringify).join(',')+')');
   await tap(save);
   await until(async()=>!(await isModal()),'participant queued');
  };
  if(mode==='fp-americano'&&flow==='continuous'){
   await val(`(()=>{
    const s=P5App.getState();
    s.pendingParticipants=[{names:['Previously Queued','Previously Queued Partner']}];
    localStorage.setItem(P5App.key,JSON.stringify(s));window.p5BeforeResourcesReload=true;location.reload();
   })()`);
   await until(()=>val('!window.p5BeforeResourcesReload&&window.P5App?.getState().pendingParticipants.length===1'),'saved next-cycle addition restored');
   await openResource('manage-players');
   await tap('[data-act="continuous-check-in-queued"]');
   await until(async()=>!(await isModal()),'saved next-cycle player checked in');
   assert.equal((await state()).pendingParticipants.length,0);
   assert.equal((await state()).roster.at(-1).names[0],'Previously Queued');
  }
  await add('New Player A','A');
  if(mode.startsWith('structured-'))await add('New Player B','B');
  const additions=mode.startsWith('structured-')?2:1;
  const registered=await state();
  if(flow==='continuous'){
   assert.equal(registered.continuous.cycle,1);
   assert.equal(registered.pendingParticipants.length,0);
   assert.equal(registered.roster.length,initial.roster.length+additions+(mode==='fp-americano'?1:0));
   assert.deepEqual(registered.rounds,initial.rounds,'Check-in preserves eight prior results and the entire live lineup');
   const entrant=registered.roster.find(p=>p.names[0]==='New Player A').id;
   assert.equal(registered.availabilityById[entrant],'ACTIVE','New participant is checked in immediately');
   assert(await val('P5Continuous.verify(P5App.getState()).valid'));
   const nextOpening=await val(`(()=>{
    const s=P5App.getState(),live=P5Continuous.active(s),entrants=s.roster.filter(p=>p.names[0].startsWith('New Player')||p.names[0]==='Previously Queued').map(p=>p.id);
    return live.find(match=>{
     const occupied=new Set(live.filter(m=>m!==match).flatMap(m=>m.teams.flat()));
     return s.continuous.queue.some(f=>f.teams.flat().some(id=>entrants.includes(id))&&f.teams.flat().every(id=>!occupied.has(id)));
    })?.id;
   })()`);
   assert(nextOpening,'At least one safe newcomer fixture can use the next free court');
   await confirmManagementScore(nextOpening,flow);
   const beforeResize=await state();
   const dispatched=beforeResize.rounds.slice(registered.rounds.length).flatMap(r=>r.matches.filter(Boolean));
   assert(dispatched.some(m=>m.teams.flat().some(id=>id>=initial.nextId)),'A new participant plays the next available match in Cycle 1');
   assert.equal(beforeResize.continuous.cycle,1);
   assert.deepEqual(beforeResize.rounds.slice(0,initial.rounds.length).flatMap(r=>r.matches.filter(m=>m?.confirmed&&m.id!==nextOpening)),
    initial.rounds.flatMap(r=>r.matches.filter(m=>m?.confirmed)),'First eight scores remain unchanged');
   await requestCourts(3);
   assert.equal((await state()).courts,3,'Continuous court increase applied');
   assert.deepEqual((await state()).rounds.slice(0,beforeResize.rounds.length),beforeResize.rounds,'Court increase keeps existing fixtures');
   await requestCourts(1);
   assert.equal((await state()).pendingCourts,1,'Reduction queued while closing courts are live');
   const closing=await val('P5Continuous.active(P5App.getState()).filter(m=>m.court>1).map(m=>m.id)');
   for(const id of closing)await confirmManagementScore(id,flow);
   assert.equal((await state()).courts,1,'Closing courts retire after scoring');
   assert(await val('P5Continuous.active(P5App.getState()).every(m=>m.court===1)&&P5Continuous.verify(P5App.getState()).valid'));
   await val(`(()=>{
    const s=P5App.getState();let remaining=s.continuous.total;
    while(!P5Continuous.complete(s)&&remaining--){
     const m=P5Continuous.active(s)[0];if(!m)throw Error('Cycle stalled');
     m.score=[3,2];m.confirmed=true;P5Continuous.dispatch(s);
    }
    if(!P5Continuous.complete(s))throw Error('Cycle incomplete');
    localStorage.setItem(P5App.key,JSON.stringify(s));window.p5BeforeResourcesReload=true;location.reload();
   })()`);
   await until(()=>val('!window.p5BeforeResourcesReload&&!!document.querySelector("[data-act=continuous-next-cycle]")'),'next cycle action');
   const completed=await state();
   await tap('[data-act="continuous-next-cycle"]');
   await until(()=>val('P5App.getState().continuous?.cycle===2'),'start the next cycle with the expanded roster');
   const next=await state();
   assert.deepEqual(next.rounds.slice(0,completed.rounds.length),completed.rounds,'Cycle 1 retained');
   assert.equal(next.pendingParticipants.length,0);
   assert(next.roster.some(p=>p.names[0]==='New Player A'));
   assert(await val('(()=>{const s=P5App.getState();return [...P5Continuous.active(s),...s.continuous.queue].some(m=>m.teams.flat().includes(s.roster.find(p=>p.names[0]==="New Player A").id))})()'),'New arrival receives a fixture');
  }else{
   assert.equal(registered.pendingParticipants.length,additions);
   assert.equal(registered.roster.length,initial.roster.length,'Queued participant cannot alter the active roster');
   await requestCourts(3);
   assert.equal((await state()).pendingCourts,3,'Round-based court change queued');
   for(const m of initialMatches)await confirmManagementScore(m.id,flow);
   const afterScores=await state();
   if(afterScores.pendingParticipants.length){
    const action=mode.endsWith('-mexicano')?'next-round':'advance-schedule';
    for(let attempt=0;attempt<2&&(await state()).pendingParticipants.length;attempt++)await tap('[data-act="'+action+'"]');
   }
   await until(()=>val('P5App.getState().roster.some(p=>p.names[0]==="New Player A")'),'queued participants added at the next-round boundary');
   const next=await state();
   assert.equal(next.courts,3);
   for(const m of afterScores.rounds[0].matches.filter(Boolean))assert.deepEqual(next.rounds[0].matches.find(x=>x?.id===m.id),m);
   assert(await val('(()=>{const s=P5App.getState();return P5EngineRegistry.validateSchedule(s.rounds,s).matches>0})()'));
  }

  const restingId=await val(`(()=>{
   const s=P5App.getState();
   const assigned=s.matchFlow==='continuous'?P5Continuous.active(s):s.rounds[s.viewRound].matches.filter(Boolean);
   const onCourt=new Set(assigned.flatMap(m=>m.teams.flat()));
   return s.roster.find(p=>!onCourt.has(p.id)&&P5Availability.status(s,p.id)==='ACTIVE')?.id;
  })()`);
  assert(restingId,'A resting player must be available for participation tests');
  const confirmedMatches=s=>s.rounds.flatMap(r=>r.matches.filter(m=>m?.confirmed));
  const beforeStatus=confirmedMatches(await state());
  for(const [choice,expected] of [[sitout,'SIT_OUT'],[active,'ACTIVE']]){
   await openResource('manage-players');
   await tap('.p5-b31-roster-list [data-act="manage-participant"][data-id="'+restingId+'"]');
   await until(()=>val('!!document.querySelector("[data-act=participant-toggle]")'),'participation controls');
   await tap(choice);
   await tap(save);
   await until(async()=>!(await isModal()),'participation setting saved');
   const afterStatus=await state();
   assert.equal(afterStatus.availabilityById[restingId],expected);
   assert.deepEqual(confirmedMatches(afterStatus),beforeStatus,'Participation changes preserve confirmed results');
  }
  console.log('PASS '+mode+'/'+flow+' Manage Players & Courts: rename, add, Sit Out/Return, capacity and protected scores');

 }

 // Reproduce the 25-player Round 4 to Round 5 court increase.
 const beforeCourtIncrease=await val('localStorage.getItem(P5App.key)');
 await size(1180,820);
 await val('('+function(){
  const s=P5App.getState(),mode='individual-mexicano';
  const roster=Array.from({length:25},(_,i)=>({id:i+1,names:['Court QA Player '+(i+1)]}));
  Object.assign(s,{stage:'stage1',mode,matchFlow:'rounds',continuous:null,session:'Mexicano Court Increase QA',roster,
   nextId:26,courts:3,initialCourts:3,currentRound:0,viewRound:0,rounds:[],ko:null,qualification:null,
   pendingCourts:null,pendingParticipants:[],needsAvailabilityRebuild:false,rules:P5AdvancedRules.blank(),matchFormat:'total5',
   seed:12345,rankingSeed:12345,
   availabilityById:Object.fromEntries(roster.map(p=>[p.id,P5Availability.ACTIVE])),
   ui:{...s.ui,modal:null,menuOpen:false,submenus:[],fullSchedule:false,p5Pr36View:'rounds'}});
  P5Availability.sync(s);
  const engine=P5EngineRegistry.engine(mode);
  for(let i=0;i<4;i++){
   const round=engine.next(s,P5UI.statistics(s),()=>0.37);
   if(i<3)for(const match of round.matches){match.score=[3,2];match.confirmed=true;}
   s.rounds.push(round);
   s.currentRound=s.viewRound=i;
  }
  s.initialSchedule=[s.rounds[0]];
  localStorage.setItem(P5App.key,JSON.stringify(s));
  location.reload();
 }.toString()+')()');
 const courtIncreaseReady=()=>val('document.readyState==="complete"&&P5App.getState().session==="Mexicano Court Increase QA"');
 await until(courtIncreaseReady,'25-player Mexicano Round 4');
 const roundFour=(await state()).rounds[3].matches;
 assert.equal(roundFour.length,3);
 for(const match of roundFour)await confirmManagementScore(match.id,'rounds');
 const scoredRounds=(await state()).rounds;
 assert.equal(scoredRounds.length,4);
 assert(scoredRounds[3].matches.every(m=>m.confirmed));
 const playing=new Set(roundFour.flatMap(m=>m.teams.flat()));
 const resting=(await state()).roster.find(p=>!playing.has(p.id));
 for(const [choice,status] of [[sitout,'SIT_OUT'],[active,'ACTIVE']]){
  await openResource('manage-players');
  await tap('.p5-b31-roster-list [data-act="manage-participant"][data-id="'+resting.id+'"]');
  await tap(choice);
  await tap(save);
  await until(async()=>!(await isModal()),'saved participation after Round 4');
  const updated=await state();
  assert.equal(updated.availabilityById[resting.id],status);
  assert.deepEqual(updated.rounds,scoredRounds,'Availability edits leave Round 5 generation to Next');
 }

 // Older saves can contain a Round 5 preview built at the previous capacity.
 await val('('+function(){
  const s=P5App.getState(),engine=P5EngineRegistry.engine(s.mode);
  s.rounds.push(engine.next(s,P5UI.statistics(s),()=>0.37));
  localStorage.setItem(P5App.key,JSON.stringify(s));
  window.p5BeforeCourtIncreaseReload=true;
  location.reload();
 }.toString()+')()');
 await until(async()=>await courtIncreaseReady()&&await val('!window.p5BeforeCourtIncreaseReload&&P5App.getState().rounds[4]?.matches.length===3'),'legacy Round 5 preview');
 await requestCourts(4);
 const pending=(await state());
 assert.equal(pending.pendingCourts,4);
 assert.equal(pending.currentRound,3);
 await tap('[data-act="next-round"]');
 const updated=(await state());
 assert.equal(updated.currentRound,4);
 assert.equal(updated.courts,4);
 assert.equal(updated.pendingCourts,null);
 assert.deepEqual(updated.rounds.slice(0,4),scoredRounds,'Round 1–4 scores and fixtures are preserved');
 assert.deepEqual(updated.rounds[4].matches.map(m=>m.court),[1,2,3,4],'The first Next builds four matches');
 assert.equal(new Set(updated.rounds[4].matches.flatMap(m=>m.teams.flat())).size,16);
 console.log('PASS 25-player Mexicano: first Next after Round 4 applies 3 → 4 courts, including saved previews');
 await val(`(()=>{localStorage.setItem(P5App.key,${JSON.stringify(beforeCourtIncrease)});location.reload();})()`);
 await until(()=>val('document.readyState==="complete"&&P5App.getState().session==="Resource QA"'),'restore the preceding test session');

 // Resume a pre-upgrade completed Continuous session with no saved Next Cycle state.
 for(const mode of ['structured-americano','individual-americano']){
  const startingCycle=await val('('+function(mode){
   const s=P5App.getState(),structured=mode==='structured-americano',n=structured?16:12,courts=3;
   const roster=Array.from({length:n},(_,i)=>({id:i+1,names:['Player '+(i+1)],...(structured?{group:i<n/2?'A':'B'}:{})}));
   Object.assign(s,{stage:'stage1',mode,matchFlow:'continuous',continuous:null,roster,nextId:n+1,courts,
    initialCourts:courts,groupConfig:{labels:['Left','Right']},rules:P5AdvancedRules.blank(),matchFormat:'total5',
    session:'Completed Continuous QA',ko:null,sitout:[],sitoutPending:{},pendingParticipants:[],
    availabilityById:Object.fromEntries(roster.map(p=>[p.id,'ACTIVE'])),ui:{...s.ui,modal:null,contHistoryOpen:false}});
   P5Availability.sync(s);
   const ids=roster.map(p=>p.id),rng=()=>0.37;
   const base=structured?P5Structured.build(s,rng):P5EngineRegistry.engine(mode).build(ids,courts,rng);
   const plan=P5Fair532.optimize(base,[],ids,rng,{structured,availableIds:ids});
   s.initialSchedule=plan;
   P5Continuous.create(s,plan);
   let remaining=s.continuous.total;
   while(!P5Continuous.complete(s)&&remaining--){
    const m=P5Continuous.active(s)[0];
    if(!m)throw Error('Cycle 1 stalled');
    m.confirmed=true;m.score=[3,2];
    P5Continuous.dispatch(s);
   }
   if(!P5Continuous.complete(s))throw Error('Cycle 1 still incomplete');
   localStorage.setItem(P5App.key,JSON.stringify(s));
   window.p5BeforeCycleFixtureReload=true;
   location.reload();
   return {total:s.continuous.total,history:s.rounds};
  }.toString()+')('+JSON.stringify(mode)+')');
  if(mode==='structured-americano')assert.equal(startingCycle.total,33,'Matches production reproduction');
  await size(390,844);
  await until(()=>val('!window.p5BeforeCycleFixtureReload&&!!document.querySelector("[data-act=continuous-next-cycle]")'),mode+' completed session resumed');
  await tap('[data-act="continuous-next-cycle"]');
  await until(()=>val('window.P5App?.getState().continuous?.cycle===2'),mode+' next cycle started');
  const resumed=await state();
  assert.deepEqual(resumed.rounds.slice(0,startingCycle.history.length),startingCycle.history,'Cycle 1 scores and fixtures are retained');
  const liveCourts=resumed.rounds.filter(r=>r.matches.some(m=>m?.cycle===2)).length;
  assert(liveCourts>0,'The next cycle dispatches matches');
  if(mode==='structured-americano')assert.equal(liveCourts,3,'Three courts dispatch for the reported setup');
  assert.equal(resumed.continuous.total,startingCycle.total,'Next cycle covers the full schedule');
  assert(await val('P5Continuous.verify(P5App.getState()).valid'),'Cycle 2 court allocations have no conflicts');
  await tap('[data-act="continuous-history-toggle"]');
  await tap('[data-act="continuous-history-cycle"][data-cycle="1"]');
  assert(await val('!!document.querySelector(".p5-cont-fixtures [data-act=score]")'),'Archived score remains editable');
  await val('window.p5BeforeCycleFixtureReload=true');
  await cmd('Page.reload',{ignoreCache:true});
  await until(()=>val('!window.p5BeforeCycleFixtureReload&&window.P5App?.getState().continuous?.cycle===2'),'Cycle 2 saved after reload');
  assert.deepEqual((await state()).rounds,resumed.rounds);
  console.log('PASS '+mode+' completed session: Next Cycle, court dispatch, Cycle 1 history and reload');
 }

 // Standalone Tournament Mode: native setup -> registration -> bracket -> champion.
 for(const format of ['single','double']){
  const fresh='('+function(){const s=P5App.getState();Object.assign(s,{stage:'setup',mode:'',session:'',matchFlow:'',continuous:null,rounds:[],roster:[],ko:null,qualification:null,koFormat:'',koMatchFormat:'',koFinalFormat:'',matchFormat:'',courts:null,ui:{modal:null,menuOpen:false,submenus:[]}});localStorage.setItem(P5App.key,JSON.stringify(s));location.reload();}.toString()+')()';
  await val(fresh);
  await until(()=>val('P5App.getState().stage==="setup"&&!!document.getElementById("setup-ko-type")'),'standalone setup');
  const ready=await val('('+function(format){function put(id,v){const e=document.getElementById(id);if(!e)throw Error('Missing '+id);e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));}put('setup-game','Knockout');put('setup-session','Standalone KO QA');document.getElementById('setup-session').dispatchEvent(new Event('input',{bubbles:true}));put('setup-date','2026-11-25');const time=document.getElementById('setup-time');put('setup-time',Array.from(time.options).find(x=>x.value).value);put('setup-courts','3');put('setup-format','first4');put('setup-ko-type',format);put('setup-ko-final','first6');const b=document.querySelector('[data-act=setup-next]');if(b.disabled)return false;b.click();return true;}.toString()+')('+JSON.stringify(format)+')');
  assert(ready,'Standalone setup must enable Continue');
  await until(()=>val('P5App.getState().stage==="registration"&&P5App.getState().mode==="fp-knockout"'),'standalone registration');
  await val('(()=>{for(const e of document.querySelectorAll("[data-person]"))e.value="P"+e.dataset.person+" "+e.dataset.slot;document.querySelector("[data-act=registration-start]").click();return true})()');
  await until(()=>val('P5App.getState().stage==="ko"&&!!document.querySelector("#p5-ko-bracket")'),'standalone KO starts without Stage 1');
  const ko=await state();assert.equal(ko.rounds.length,0);assert.equal(ko.ko.format,format);assert.deepEqual(ko.ko.teams.map(x=>x.ids[0]),ko.roster.map(x=>x.id));
  assert(!(await val('!!document.querySelector("[data-act=tab-stage1]")')),'Standalone hides Stage 1 tab');
  const scoreTap='#p5-ko-live-courts button[data-act="score"][data-ko="1"]';
  await tap(scoreTap);await until(isModal,'standalone Knockout score picker');
  await checkScorePickers('#p5-modal-root .p5-score-entry');
  assert.deepEqual(await pickScore('#p5-score-a','#p5-score-b','1'),['1','4']);
  await tap('#p5-modal-root [data-act="modal-save"]');
  await until(async()=>!(await isModal()),'standalone score saved');
  assert.deepEqual(await val('(()=>{const k=P5App.getState().ko;return P5KO.graph(k)[k.history[0]].score})()'),[1,4]);
  await tap("details[data-ko-history] > summary");
  await tap('[data-act="edit-ko-result"]');await until(isModal,'knockout history score picker');
  await checkScorePickers('#p5-modal-root .p5-score-entry');
  assert.deepEqual(await val('[document.getElementById("p5-score-a").value,document.getElementById("p5-score-b").value]'),['1','4']);
  await tap(cancel);await until(async()=>!(await isModal()),'historical score correction cancelled');
  const scored=await val('('+function(){const s=P5App.getState();let n=0;while(s.stage==='ko'&&n++<40){const m=s.ko.active[0];if(!m)throw Error('KO stalled');const fmt=P5KO.matchFormat(s.ko,m.final),limit=Number(fmt.slice(-1));const won=fmt==='total5'?[3,2]:[limit,1];P5KO.confirm(s,m.id,m.masterId===30?won.reverse():won);}if(s.stage!=='champion')throw Error('Missing champion');const snap=P5PublicResults.snapshot(s);const pdf=P5DirectPDF.render(snap);localStorage.setItem(P5App.key,JSON.stringify(s));return {stage:s.stage,champion:s.ko.champion,runner:s.ko.runnerUp,records:snap.publicKO.length,rounds:snap.rounds.length,snapshot:snap,pdf:pdf.size??pdf.length??pdf.byteLength};}.toString()+')()');
  assert.equal(scored.stage,'champion');assert(scored.champion?.length&&scored.runner?.length&&scored.records>0&&scored.pdf>1000);assert.equal(scored.rounds,0);
  await val('location.reload();true');await until(()=>val('P5App.getState().stage==="champion"&&!!document.querySelector(".champion-presentation")'),'standalone champion restored');
  if(format==='double')assert(scored.snapshot.publicKO.some(m=>m.id===31),'Double Elimination fixture includes a Grand Final Reset');
  else delete scored.snapshot.ko.history; // Published snapshots without chronological ordering still show all results.
  await checkSharedKnockout('qa-ko-'+format,scored.snapshot);
  console.log('PASS standalone '+format+' native setup, seeds, bracket dispatch, champion, snapshot, public match history, PDF and reload');
 }

 // Group Stage native end-to-end: 6 pairs, 2 pools of 3, top 1 + 2 wildcards.
 for(const flow of ['rounds','continuous']){
  await val('('+function(){const s=P5App.getState();Object.assign(s,{stage:'setup',mode:'',session:'',matchFlow:'',continuous:null,rounds:[],roster:[],ko:null,qualification:null,koFormat:'',koMatchFormat:'',koFinalFormat:'',matchFormat:'',courts:null,tournamentGroup:null,groupDraw:null,groupReview:false,groupFinalized:false,ui:{modal:null,menuOpen:false,submenus:[]}});localStorage.setItem(P5App.key,JSON.stringify(s));location.reload();}.toString()+')()');
  await until(()=>val('P5App.getState().stage==="setup"&&!!document.getElementById("p5-pool-count")'),'group setup');
  assert(await val('(()=>{const e=document.getElementById("setup-game");e.value="Group Stage";e.dispatchEvent(new Event("change",{bubbles:true}));return ["setup-match-flow","p5-pool-count","p5-pool-method","p5-pool-top","p5-pool-wild","p5-pool-courts","p5-pool-minutes"].every(id=>document.getElementById(id).value==="")&&document.querySelector("[data-act=setup-next]").disabled})()'),'Fresh Group Stage setup fields must be blank');

  assert(await val('('+function(flow){function put(id,v){const e=document.getElementById(id);e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));}put('setup-game','Group Stage');put('setup-session','Group Stage QA');document.getElementById('setup-session').dispatchEvent(new Event('input',{bubbles:true}));put('setup-date','2026-11-25');const time=document.getElementById('setup-time');put('setup-time',Array.from(time.options).find(x=>x.value).value);put('setup-courts','2');put('setup-format','total5');put('setup-match-flow',flow);put('p5-pool-count','2');put('p5-pool-top','1');put('p5-pool-wild','2');put('p5-pool-method','seeded');put('p5-pool-courts',flow==='continuous'?'dedicated':'shared');const b=document.querySelector('[data-act=setup-next]');if(!b.disabled)throw Error('Duration is required');put('p5-pool-minutes','15');for(const id of ['setup-match-flow','p5-pool-count','p5-pool-method','p5-pool-top','p5-pool-wild','p5-pool-courts','p5-pool-minutes']){const v=document.getElementById(id).value;put(id,'');if(!b.disabled)throw Error('Missing '+id+' must block setup');put(id,v);}put('p5-pool-wild','0');if(b.disabled)throw Error('Explicit None wildcard must be accepted');put('p5-pool-wild','2');if(b.disabled)return false;b.click();return true;}.toString()+')('+JSON.stringify(flow)+')'),'group native setup ready');
  await until(()=>val('P5App.getState().stage==="registration"&&P5App.getState().mode==="fp-group-stage"'),'group registration');
  await val('(()=>{for(const e of document.querySelectorAll("[data-person]"))e.value="P"+e.dataset.person+" "+e.dataset.slot;document.querySelector("[data-act=registration-start]").click();return true})()');
  await until(()=>val('!!document.querySelector("[data-act=group-confirm]")'),'group draw review');
  assert(await val('!!document.querySelector(".p5-group-schedule")&&!!document.querySelector("[data-act=group-recommend]")'),'Group recommendation and schedule');
  assert.equal(await val('P5Group.pools(P5App.getState()).map(x=>x.length).join(",")'),'3,3');
  await val('document.querySelector("[data-act=group-confirm]").click();true');
  await until(()=>val('P5App.getState().stage==="stage1"&&!!document.querySelector(".p5-group-standings")'),'group dashboard');
  assert(await val('P5Group.verify(P5App.getState())'));
  assert.equal(await val('P5Group.expected(P5App.getState()).length'),6);
  assert.equal(await val('P5Group.complete(P5App.getState())'),false);
  await val('document.querySelector("[data-act=group-view][data-pool=\\"0\\"]").click();true');
  assert.equal(await val('document.querySelectorAll(".p5-group-standings .live-standings").length'),1);
  await val('document.querySelector("[data-act=group-view][data-pool=all]").click();true');
  for(let i=0;i<6;i++){
   const match=await val('(()=>{const s=P5App.getState();if(s.matchFlow==="continuous")return P5Continuous.active(s)[0]?.id||null;return s.rounds[s.currentRound].matches.find(m=>m&&!m.confirmed)?.id||null;})()');
   assert(match,'eligible group fixture '+flow+' '+i);
   await val('(()=>{const el=Array.from(document.querySelectorAll("#americano button[data-act=score]")).find(b=>b.dataset.match==='+JSON.stringify(match)+');if(!el)throw Error("missing native score button");el.click();return true})()');
   await until(isModal,'native group scoring');
   const groupModal=await val(`(()=>{const root=document.querySelector('#p5-modal-root .p5-cont-score-clean'),hint=root?.querySelector('#p5-score-dual-hint'),labels=root?.querySelectorAll('.p5-polish-team-label')||[],duplicate=root?.querySelector('#modal-error');return {clean:!!root,hint:hint?.textContent?.trim(),labelsHidden:Array.from(labels).every(x=>getComputedStyle(x).display==='none'),formatHidden:!!duplicate&&getComputedStyle(duplicate).display==='none',formatCount:root?.querySelectorAll('.p5-polish-entry-overline span').length};})()`);
   assert(groupModal.clean&&groupModal.hint==='Enter one score; the other updates.'&&groupModal.labelsHidden&&groupModal.formatHidden&&groupModal.formatCount===1,'Group Stage modal parity '+flow+': '+JSON.stringify(groupModal));
   await val('(()=>{const a=document.querySelector("#p5-score-a")||document.querySelector("#modal-a"),b=document.querySelector("#p5-score-b")||document.querySelector("#modal-b");a.value="3";b.value="2";a.dispatchEvent(new Event("change",{bubbles:true}));b.dispatchEvent(new Event("change",{bubbles:true}));document.querySelector("#p5-modal-root [data-act=modal-save]").click();return true})()');
   if(flow==='continuous'){await until(()=>val('!!document.querySelector("#p5-modal-root [data-act=continuous-score-confirm]")'),'group score review');await val('document.querySelector("#p5-modal-root [data-act=continuous-score-confirm]").click();true');}
   await until(async()=>!(await isModal()),'group score saved');
   assert(await val('P5Group.verify(P5App.getState())'),'group schedule intact');
   if(flow==='rounds'&&i<5&&await val('P5App.getState().rounds[P5App.getState().currentRound].matches.filter(Boolean).every(m=>m.confirmed)'))await val('document.querySelector("#americano [data-act=next-round]").click();true');
  }
  assert(await val('P5Group.complete(P5App.getState())'),'all pool fixtures confirmed');
  await val('(()=>{const b=document.querySelector("#americano .p5-v26-session-control [data-act=finish-stage1]")||document.querySelector("#americano [data-act=continuous-stage2]");if(!b)throw Error("missing group finish");b.click();return true})()');
  await until(isModal,'group finish confirmation');
  await val('document.querySelector("#p5-modal-root [data-act=modal-save]").click();true');
  await until(()=>val('P5App.getState().stage==="stage1finished"'),'group results');

  const formatFields=['ko-format','ko-match-format','group-ko-quarter','group-ko-semi','ko-final-format'];
  for(const [width,height] of [[390,844],[1194,834]]){
   await size(width,height);
   const layout=await val('('+function(formatFields){
    const fields=[...document.querySelectorAll('.p5-b2-ko-config select')].filter(e=>formatFields.includes(e.id));
    return {ids:fields.map(e=>e.id),options:fields.slice(1).map(e=>[...e.options].slice(1).map(o=>o.value)),
     height:fields.map(e=>e.getBoundingClientRect().height),roundY:fields.slice(2).map(e=>Math.round(e.getBoundingClientRect().y))};
   }.toString()+')('+JSON.stringify(formatFields)+')');
   assert.deepEqual(layout.ids,formatFields,'Setup order follows the Knockout rounds');
   assert(layout.options.every(items=>items.join(',')==='total5,first4,first5,first6'),'All match formats offer the same options');
   assert(layout.height.every(h=>h>0&&Math.abs(h-layout.height[0])<1),'All format controls have the same height');
   assert(width>700?new Set(layout.roundY).size===1:layout.roundY[0]<layout.roundY[1]&&layout.roundY[1]<layout.roundY[2],
    'Quarterfinal, Semifinal and Grand Final render in order at width '+width);
  }
  await size(390,844);
  const format=flow==='rounds'?'single':'double';
  const configured=await val('('+function(format){
   const put=(id,v)=>{const e=document.getElementById(id);e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));};
   put('ko-format',format);put('ko-match-format','first4');put('group-ko-quarter','first6');put('ko-final-format','first6');
   if(format==='single'){put('group-ko-semi','first5');put('group-ko-bronze','yes');put('group-ko-bronze-format','total5');}
   document.querySelector('[data-act=start-ko]').click();
   document.querySelector('#p5-modal-root [data-act=modal-cancel]').click();
   if(format==='double')put('ko-match-format','total5');
   const s=P5App.getState(),semi=document.getElementById('group-ko-semi');
   const result={quarter:document.getElementById('group-ko-quarter').value,semi:semi.value,
    hint:semi.options[0].textContent,bronzeHidden:document.getElementById('group-bronze-field').hidden,stored:s.groupKOOptions};
   document.querySelector('[data-act=start-ko]').click();
   return result;
  }.toString()+')('+JSON.stringify(format)+')');
  assert.equal(configured.quarter,'first6','Explicit Quarterfinal format survives re-entering setup');
  assert.equal(configured.semi,format==='single'?'first5':'','The inherited Semifinal stays selected when the regular format changes');
  assert.equal(configured.stored.semi,configured.semi);
  assert.equal(configured.hint,'Same as regular · '+(format==='single'?'First to 4':'Total of 5'));
  assert.equal(configured.bronzeHidden,format==='double');
  await until(()=>val('P5App.getState().ui.modal?.type==="qualification"'),'group qualification');
  assert.equal(await val('P5App.getState().ui.modal.selectedIds.length'),4);
  assert(await val('!!document.querySelector(".p5-group-bracket-preview")'),'Connected qualification preview');
  assert.equal(await val('!!document.querySelector(".p5-group-bracket-preview .p5-group-bronze")'),format==='single','Bronze appears only in Single Elimination');
  await val('document.querySelector("#p5-modal-root [data-act=qualification-confirm]").click();true');
  await until(()=>val('P5App.getState().stage==="ko"'),'group KO dispatch');

  const formats=await val(`(()=>{const k=P5App.getState().ko;return [P5KO.matchFormat(k,false,13),P5KO.matchFormat(k,false,21),P5KO.matchFormat(k,true,k.format==='single'?25:30),k.bronzeEnabled]})()`);
  assert.deepEqual(formats,['first6',format==='single'?'first5':'total5','first6',format==='single']);
  const result=await val('('+function(){const s=P5App.getState();let n=0;while(s.stage==='ko'&&n++<30){const m=s.ko.active[0];if(!m)throw Error('stalled bracket');const f=P5KO.matchFormat(s.ko,m.final,m.masterId);P5KO.confirm(s,m.id,f==='total5'?[3,2]:[Number(f.slice(-1)),1]);}const snap=P5PublicResults.snapshot(s),pdf=P5DirectPDF.render(snap);return {stage:s.stage,champion:s.ko.champion,third:s.ko.thirdPlace,groups:snap.groups.map(g=>g.rows.length),records:snap.publicKO.length,snapshot:snap,pdf:pdf.size??pdf.length??pdf.byteLength};}.toString()+')()');
  assert.equal(result.stage,'champion');assert(result.champion?.length&&result.records===(format==='single'?4:6)&&result.pdf>1000);
  assert.equal(Boolean(result.third?.length),format==='single');assert.deepEqual(result.groups,[3,3]);
  await checkSharedKnockout('qa-group-'+flow,result.snapshot);
  console.log('PASS Group Stage '+flow+': ordered formats, round inheritance, public match history, champion and PDF');
 }

 // All active Team Showdown pairing formats use the same score picker as Match Control.
 await size(390,844);
 const showdownURL=new URL('/modes/club-match/v097/',url).href;
 await cmd('Page.navigate',{url:showdownURL});
 await until(()=>val('!!window.ClubEngine?.individualCreateMatches'),'Team Showdown boot');
 const activeModal='#p5-stage1-score-dialog';
 const showdownKey='padel5ive-team-showdown-v090-individual-lab';
 for(const mode of ['classic','multi','individual','individual-multi']){
  const format=mode.startsWith('individual')?'first4':'total5';
  const match=await val('('+function(mode,format,key){
   const e=ClubEngine,s=e.newState(),individual=mode.startsWith('individual'),n=mode==='individual-multi'?8:4;
   Object.assign(s.setup,{competitionFormat:individual?'individual':mode,sessionName:'Score Picker QA',
    date:'2026-11-25',clubs:{A:'Team A',B:'Team B'},pairs:n,courts:2,format,divisionCounts:{men:2,women:2,mixed:0},
    individualDivision:mode==='individual-multi'?'multi':'single',individualCounts:{single:n,men:4,women:4}});
   for(const c of ['A','B']){
    s.roster[c]=e.roster(n,c);s.roster[c].forEach((p,i)=>{
     if(individual)p.players=p.players.slice(0,1);
     p.players.forEach((q,j)=>q.name=c+' Player '+(i+1)+' '+(j+1));
    });
   }
   e.createMatches(s);localStorage.setItem(key,JSON.stringify(s));window.p5BeforeScoreReload=true;location.reload();
   return e.liveCourts(s)[0].id;
  }.toString()+')('+[mode,format,showdownKey].map(JSON.stringify).join(',')+')');
  const button='[data-action="open-stage1-score"][data-id="'+match+'"]';
  await until(()=>val('!window.p5BeforeScoreReload&&!!document.querySelector('+JSON.stringify(button)+')'),mode+' Team Showdown match');
  await tap(button);
  await checkScorePickers(activeModal);
  const applied=await pickScore(activeModal+' #modal-a',activeModal+' #modal-b','1');
  assert.deepEqual(applied,['1','4']);
  await tap(activeModal+' [data-action="complete-stage1"]');
  await tap(activeModal+' [data-action="commit-stage1"]');
  const saved=await val('JSON.parse(localStorage.getItem('+JSON.stringify(showdownKey)+')).schedule.flat().find(m=>m.id==='+JSON.stringify(match)+')');
  assert.equal(saved.status,'completed');assert.deepEqual([saved.scoreA,saved.scoreB],[1,4]);

  if(mode==='classic'){
   await tap('[data-action="toggle-rounds"]');
   await tap('[data-action="view-round"][data-value="1"]');
   await tap('[data-action="edit-stage1-result"][data-id="'+match+'"]');
   const history='.history-inline-editor';
   await checkScorePickers(history);
   assert.deepEqual(await val('[...document.querySelectorAll(".history-inline-editor select")].map(e=>e.value)'),['1','4']);
   assert.deepEqual(await pickScore(history+' [data-side=A]',history+' [data-side=B]','3'),['3','2']);
   await tap(history+' [data-action="save-stage1-amend"]');
   const edited=await val('JSON.parse(localStorage.getItem('+JSON.stringify(showdownKey)+')).schedule.flat().find(m=>m.id==='+JSON.stringify(match)+')');
   assert.deepEqual([edited.scoreA,edited.scoreB],[3,2]);
  }
  console.log('PASS Team Showdown '+mode+' score picker, review and save');
 }
 const clinched = await val('('+function(key){
  const e=ClubEngine,s=e.newState(),n=8;
  Object.assign(s.setup,{competitionFormat:'individual',individualDivision:'single',
   individualCounts:{single:n},pairs:n,courts:3,clubs:{A:'Team A',B:'Team B'},format:'total5'});
  for(const side of ['A','B'])s.roster[side]=Array.from({length:n},(_,i)=>({players:[{id:side+i,name:side+i}]}));
  e.createMatches(s);
  for(let i=0;i<15;i++)e.assignCourtResult(s,e.liveCourts(s)[0].id,3,2);
  localStorage.setItem(key,JSON.stringify(s));window.p5BeforeScoreReload=true;location.reload();
  return {winner:e.stage1Clinch(s).winner,live:e.liveCourts(s).length};
 }.toString()+')('+JSON.stringify(showdownKey)+')');
 assert.equal(clinched.winner,'A');assert(clinched.live>0);
 const finishStage1='.stage1-finish-actions [data-action="finish-stage1"]';
 await until(()=>val('!window.p5BeforeScoreReload&&!!document.querySelector(".p5-insight-clinch")'),'restored clinched 8 vs 8');
 const originalClinched=await val('localStorage.getItem('+JSON.stringify(showdownKey)+')');
 await tap('.stage1-finish-actions [data-action="choose-stage2"]');
 await tap('#confirmApprove');
 const duelSetup=await val('JSON.parse(localStorage.getItem('+JSON.stringify(showdownKey)+'))');
 assert.equal(duelSetup.stage,'stage2choice');assert(duelSetup.stage1Closed);
 await val('localStorage.setItem('+[showdownKey,originalClinched].map(JSON.stringify).join(',')+');window.p5BeforeScoreReload=true;location.reload()');
 await until(()=>val('!window.p5BeforeScoreReload&&!!document.querySelector(".p5-insight-clinch")'),'clinched session for tournament finish');
 await tap(finishStage1);
 assert.match(await val('document.querySelector("#confirmMessage").textContent'),/13 remaining fixtures.*NOT PLAYED/);
 await tap('#confirmCancel');
 await tap(finishStage1);
 await tap('#confirmApprove');
 const finished=await val('('+function(key){
  const s=JSON.parse(localStorage.getItem(key)),e=ClubEngine;
  return {stage:s.stage,finalized:s.finalized,champion:e.verdict(s).champion,
   wins:e.stage1Stats(s).team.A.w,live:e.liveCourts(s).length};
 }.toString()+')('+JSON.stringify(showdownKey)+')');
 assert.deepEqual(finished,{stage:'finished',finalized:true,champion:'A',wins:15,live:0});
 console.log('PASS Team Showdown 8 vs 8 clinched Stage 1 finish and confirmed-score preservation');

 // Stage 2 requires a tiebreak winner on even totals. Stage 3 uses a First-to pick.
 for(const kind of ['duel','final']){
  const matchId=await val('('+function(kind,key){
   const e=ClubEngine,s=e.newState(),n=4;
   Object.assign(s.setup,{sessionName:'Duel Score QA',date:'2026-11-25',clubs:{A:'Team A',B:'Team B'},pairs:n,courts:2,format:'total5'});
   for(const c of ['A','B']){s.roster[c]=e.roster(n,c);s.roster[c].forEach((p,i)=>p.players.forEach((q,j)=>q.name=c+' Player '+(i+1)+' '+(j+1)));}
   e.createMatches(s);while(e.liveCourts(s).length)e.assignCourtResult(s,e.liveCourts(s)[0].id,3,2);
   const a=s.roster.A[0].players.map(p=>p.id),b=s.roster.B[0].players.map(p=>p.id);
   const duel=e.makeStage2(s,1,'total4').matches[0].id;
   e.setDuelLineup(s,duel,a,b);
   let id=duel;
   if(kind==='final'){e.setDuelScore(s,duel,0,4);id=e.startFinal(s,'first4',1).matches[0].id;e.setFinalLineup(s,a,b,id);}
   localStorage.setItem(key,JSON.stringify(s));window.p5BeforeScoreReload=true;location.reload();return id;
  }.toString()+')('+[kind,showdownKey].map(JSON.stringify).join(',')+')');
  const button='[data-action="open-duel-score"][data-id="'+matchId+'"]';
  const dialog='#p5-duel-score-dialog';
  await until(()=>val('!window.p5BeforeScoreReload&&!!document.querySelector('+JSON.stringify(button)+')'),kind+' editor');
  await tap(button);await checkScorePickers(dialog);
  assert.deepEqual(await pickScore(dialog+' [data-custom-score][data-side=A]',dialog+' [data-custom-score][data-side=B]','2'),[ '2',kind==='duel'?'2':'4']);
  const review=dialog+' [data-action="review-'+kind+'-score"]';
  if(kind==='duel'){
   await tap(review);
   assert(!(await val('!!document.querySelector("#p5-duel-score-dialog [data-action=confirm-duel-score]")')),'A tied duel requires a tiebreak winner');
   await val('document.querySelector("#p5-duel-score-dialog [data-tie]").value="B"');
  }
  await tap(review);await tap(dialog+' [data-action="confirm-duel-score"]');
  const saved=await val('JSON.parse(localStorage.getItem('+JSON.stringify(showdownKey)+')).'+(kind==='duel'?'stage2':'stage3')+'.matches[0]');
  assert.deepEqual([saved.scoreA,saved.scoreB,saved.winner],[2,kind==='duel'?2:4,'B']);
  console.log('PASS Team Showdown '+kind+' score picker, review and save');
 }

 const legacyURL=new URL('/modes/club-match/',url).href;
 await cmd('Page.navigate',{url:legacyURL});
 await until(()=>val('!!window.ClubEngine&&!ClubEngine.individualCreateMatches'),'saved Classic boot');
 const legacyKey='padel5ive-team-showdown-state-v3';
 const firstLegacy=await val('('+function(key){
  const e=ClubEngine,s=e.newState();
  Object.assign(s.setup,{sessionName:'Saved Classic QA',date:'2026-11-25',clubs:{A:'Team A',B:'Team B'},courts:2,format:'total6'});
  for(const c of ['A','B'])s.roster[c].forEach((p,i)=>p.players.forEach((q,j)=>q.name=c+' Player '+(i+1)+' '+(j+1)));
  e.createMatches(s);localStorage.setItem(key,JSON.stringify(s));window.p5BeforeScoreReload=true;location.reload();return e.liveCourts(s)[0].id;
 }.toString()+')('+JSON.stringify(legacyKey)+')');
 const legacyCourt='.live-court[data-court-match="'+firstLegacy+'"]';
 await until(()=>val('!window.p5BeforeScoreReload&&!!document.querySelector('+JSON.stringify(legacyCourt)+')'),'legacy saved match');
 await checkScorePickers(legacyCourt);
 assert.deepEqual(await pickScore(legacyCourt+' [data-side=A]',legacyCourt+' [data-side=B]','3'),['3','3']);
 await tap(legacyCourt+' [data-action="complete-stage1"]');
 await tap(legacyCourt+' [data-action="commit-stage1"]');
 const legacyScore=await val('JSON.parse(localStorage.getItem('+JSON.stringify(legacyKey)+')).schedule.flat().find(m=>m.id==='+JSON.stringify(firstLegacy)+')');
 assert.deepEqual([legacyScore.scoreA,legacyScore.scoreB],[3,3]);
 console.log('PASS saved Classic Team Showdown score picker and draw');
 console.log('PASS v1.5.2 touch acceptance — privacy, statistics, edit, status, scoring, native buttons');
}
main().catch(e=>{console.error('FAIL v1.5.2 interactive QA',e.stack||e);process.exitCode=1}).finally(cleanup);
