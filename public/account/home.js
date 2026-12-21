(() => {
'use strict';
const a=window.P5Account, {get,api,create,icon,esc,panel,close,btn,row,pass,uuid,go}=a;
const $=s=>document.querySelector(s),guestKey=a.base+'guest';
let sessions=[],profileButton,resume,refreshing=false,offline=false,auth,filter='all',syncedAt=0;
const when=t=>new Date(t).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const niceDate=s=>[s.date&&/^\d{4}-\d\d-\d\d$/.test(s.date)?new Date(s.date+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):s.date,s.time].filter(Boolean).join(' · ');
const modeName=s=>s.kind==='u'?(/mexicano/.test(s.mode)?'Mexicano':/group/.test(s.mode)?'Group Stage':/knockout/.test(s.mode)?'Knockout':'Americano')+(s.flow==='continuous'?' · Continuous':/^fp-/.test(s.mode)?' · Fixed Partners':/structured/.test(s.mode)?' · Structured':' · Flexible'):'Team Showdown · '+({classic:'Classic',multi:'Multi-Division',individual:'Individual'}[s.mode]||'Classic');
function loading(b,msg){b.disabled=true;b.setAttribute('aria-busy','true');b.textContent=msg}
function entry(register=false,message=''){
 close();
 if(!auth){
  auth=create('main','five f-entry');auth.setAttribute('aria-label','Account');
  auth.innerHTML='<div class="f-photo"><div class="f-word"><img src="/account/wordmark.png" alt="PADEL 5IVE"><span>Signature Game</span></div><p>Beyond <b>5ive.</b> Beyond play.</p></div><div class="f-right"><div class="f-sign"></div></div>';
  document.body.append(auth);
 }
 document.body.classList.add('f-signing');document.querySelector('#portal').inert=true;
 const el=auth.querySelector('.f-sign');
 el.innerHTML='<div class="f-kicker"><i></i> Match Control</div>'+
 '<h1>'+(register?'Create account':'Sign in')+'</h1>'+
 '<p class="f-sub">'+(register?'Choose an ID and password for your account.':'Keep your sessions in sync across devices.')+'</p>'+
 '<form><label class="f-field">Account ID<input name="username" required minlength="3" maxlength="24" autocomplete="username" autocapitalize="none" spellcheck="false" autocorrect="off" placeholder="'+(register?'Choose an ID':'Enter ID')+'"></label>'+
 pass('password','Password',!register)+'<p class="f-error" role="alert">'+esc(message)+'</p>'+
 '<button class="f-action f-primary" type="submit">'+(register?'Create account':'Sign in')+'</button></form>'+
 '<div class="f-toggle">'+(register?'Already registered?':'New to PADEL 5IVE?')+' <button data-switch>'+(register?'Sign in':'Create account')+'</button></div>'+
 '<div class="f-alternates"><button data-guest>'+icon('user',18)+'Continue as guest</button></div>';
 const form=el.querySelector('form');
 el.querySelector('[data-f="eye"]').onclick=e=>a.eye(e.currentTarget);
 el.querySelector('[data-switch]').onclick=()=>entry(!register);
 form.onsubmit=e=>{e.preventDefault();sign(register?'create':'login',Object.fromEntries(new FormData(form)),form.querySelector('[type=submit]'))};
 el.querySelector('[data-guest]').onclick=()=>{localStorage.setItem(guestKey,'1');a.setProfile(null);enterHome()};
 async function sign(action,details,button){
  const prev=button.innerHTML;
  el.querySelectorAll('button').forEach(b=>b.disabled=true);
  el.querySelector('.f-error').textContent='';
  loading(button,register?'Creating…':'Signing in…');
  try{
   const r=await api(action,{...details,deviceLabel:a.deviceName()});
   a.setProfile(r.profile);localStorage.removeItem(guestKey);form.reset();await enterHome();if(a.profile&&!offline)offerImport();
  }catch(err){el.querySelector('.f-error').textContent=err.message}
  finally{button.innerHTML=prev;el.querySelectorAll('button').forEach(b=>b.disabled=false)}
 }
}
function notice(t,desc,back){panel(t,'PADEL 5IVE','<p class="f-note">'+esc(desc)+'</p>'+btn('ok','OK'),{ok:back||close},back)}
function confirmAction(t,desc,label,run,back,danger=false){
 panel(t,'PADEL 5IVE','<p class="f-note">'+esc(desc)+'</p>'+btn('yes',label,danger?'danger':'primary')+btn('no','Cancel','quiet'),{yes:run,no:back||close},back);
}
function guestRecords(){
 const out=[],seen=new Set();
 for(const [kind,key] of Object.entries(a.keys)){
  const list=get(a.archiveKeys[kind]);
  for(const saved of [{state:get(key),savedAt:Date.now()},...(Array.isArray(list)?list:[])]){
   const s=saved?.state;
   if(!a.storable(s,kind)||!a.kindOf(s))continue;
   const role=get(kind==='u'?'p58-cloud-link-unified':kind==='c'?'p58-cloud-link-club':'p58-cloud-link-v097-club');
   if(role?.role==='viewer'&&role.localId===String(kind==='u'?(s._sessionId||(s.session||'')+'|'+(s.date||'')):((s.setup?.sessionName||'')+'|'+(s.setup?.gameDate||s.setup?.date||s.date||''))))continue;
   const copy={...s};delete copy.ui;delete copy.viewRound;const key=kind+'|'+JSON.stringify(copy);if(seen.has(key))continue;
   seen.add(key);const resultRef=kind==='u'&&s._sessionId?get('p5-unified-official-published-v2:'+s._sessionId):null;
   out.push({kind,data:s,importedAt:Number(saved.savedAt)||Date.now(),...(resultRef&&resultRef.id&&resultRef.token?{resultRef}: {})});
  }
 }
 return out;
}
async function enterHome(){
 auth?.remove();auth=null;document.body.classList.remove('f-signing');$('#portal').inert=false;
 document.documentElement.classList.remove('f-pending');
 document.body.classList.toggle('f-account',!!a.profile);
 if(a.profile){await refresh();if(!a.profile)return}
 draw();
}
function draw(){
 const p=a.profile;
 profileButton.innerHTML=p?'<span class="f-avatar">'+esc(p.label.slice(0,1).toUpperCase())+'</span><span class="f-name">'+esc(p.label)+'</span>'+icon(offline?'sync':'cloud',18):icon('user',19)+'<span>Sign in</span>';
 profileButton.title=p?(offline?'Offline · Account':'Account · '+p.deviceLabel):'Account';
 profileButton.setAttribute('aria-label',p?'Account · '+p.label:'Sign in');
 profileButton.classList.toggle('f-off',offline);
 const top=sessions.find(x=>!x.past);
 resume.hidden=!p||!top;
 if(p&&top){
  resume.innerHTML=icon('play',16)+'<span><small>'+(top.conflict?'Review changes':top.pending?'Saved on device':'Continue session')+'</small><b>'+esc(top.title)+'</b></span>'+icon('next',17);
  resume.onclick=()=>openSession(top);
 }
}
async function refresh(){
 if(refreshing||!a.profile)return;
 refreshing=true;
 try{
  const result=await api('history');
  if(!a.profile||result.profile.uid!==a.profile.uid)return;
  a.setProfile(result.profile);sessions=result.sessions;syncedAt=Date.now();offline=false;
  // Include interrupted local edits even when the connection dropped mid-match.
  for(const r of a.records()){
   if(!r.pending&&!r.conflict)continue;
   const i=sessions.findIndex(x=>x.id===r.id);
   if(i>=0)sessions.splice(i,1);
   sessions.unshift(a.item(r));
  }
 }catch(err){
  if(err.status===401){a.setProfile(null);entry(false,'Sign in again to open your saved sessions.');return}
  offline=true;sessions=a.records().filter(x=>a.storable(x.data,x.kind)).map(a.item).sort((x,y)=>y.updated-x.updated);
 }finally{refreshing=false;draw()}
}
async function openSession(r){
 const cached=a.cached(r.id);
 if(cached?.pending||cached?.conflict)return go(cached.kind,{event:r.id,account:a.profile.uid});
 resume.disabled=true;
 try{
  const remote=await api('read',{id:r.id});
  const late=a.cached(r.id);
  if(!late?.pending&&!late?.conflict)a.cache({...remote,stamp:uuid()});
  go(r.kind,{event:r.id,account:a.profile.uid});
 }catch(err){
  if(cached?.data&&!err.status)return go(r.kind,{event:r.id,account:a.profile.uid});
  notice('Unable to open',err.message);
 }finally{resume.disabled=false}
}
function profile(){
 const p=a.profile;if(!p)return entry();
 const local=guestRecords().length, num=a.records().filter(x=>x.pending||x.conflict).length;
 const state=num?num+' pending on this device':offline?'Offline · saved on device':'Cloud connected';
 panel(p.label,'Account · '+(p.demo?'Demo':'@'+p.username),
 '<div class="f-device">'+icon('cloud',24)+'<div><b>'+esc(state)+'</b><small>'+esc(p.deviceLabel)+' · '+sessions.length+' session'+(sessions.length===1?'':'s')+'</small></div></div>'+
 row('profile','user','Manage account')+row('devices','devices','Connected devices')+
 (!p.demo?row('password','lock','Change password'):'')+row('import','upload','Import sessions',local?local+' on this device':'From a JSON backup')+
 row('logout','exit','Sign out','',''),{
 profile:edit,devices,password,import:imports,
 logout:()=>num?notice('Save changes first','Open the pending session to sync it or export a backup before signing out.',profile):confirmAction('Sign out?','Other devices will stay signed in. Synced sessions will remain in your account.','Sign out',async()=>{
   await api('logout');
   for(const r of a.records())if(!r.pending&&!r.conflict)localStorage.removeItem(a.recKey(r.id));
   a.setProfile(null);localStorage.removeItem(guestKey);location.replace('/');
  },profile)
 });
}
function edit(){
 const p=a.profile;
 const el=panel('Manage account','@'+p.username,'<label class="f-field">Display name<input name="label" maxlength="36" value="'+esc(p.label)+'"></label><label class="f-field">Device name<input maxlength="38" name="device" value="'+esc(p.deviceLabel)+'"></label>'+btn('save','Save changes'),{save:async()=>{
 const r=await api('rename',{label:el.querySelector('[name=label]').value,deviceLabel:el.querySelector('[name=device]').value});
 a.setProfile(r.profile);draw();profile();
 }},profile);
}
async function devices(){
 const r=await api('devices'),actions={};let html='';
 for(const d of r.devices){
  const self=d.id===a.profile.device;
  html+='<div class="f-device">'+icon(/phone|android/i.test(d.label)?'phone':'devices',22)+'<div><b>'+esc(d.label)+'</b><small>'+(self?'This device':Date.now()-d.seen<100000?'Recently active':esc(when(d.seen)))+'</small></div>'+
  (self?'':btn(d.id,'Sign out','mini'))+'</div>';
  actions[d.id]=()=>confirmAction('Sign out device?','End access on '+d.label+'. Unsynced changes may remain there.','Sign out',async()=>{await api('removeDevice',{id:d.id});await devices()},devices,true);
 }
 panel('Connected devices','Account · '+r.devices.length,html,actions,profile);
}
function password(){
 const el=panel('Change password','Account',pass('old','Current password')+pass('password','New password',false)+
 '<p class="f-note">Other devices will be signed out.</p>'+btn('save','Update password'),{save:async()=>{
 await api('password',{old:el.querySelector('[name=old]').value,password:el.querySelector('[name=password]').value});notice('Password updated','Sign in again on your other devices.',profile)
 }},profile);
}
function offerImport(){
 const local=guestRecords();
 if(!local.length||localStorage.getItem(a.prefix()+'migration-prompt'))return;
 panel('Import existing sessions','Keep your data','<p class="f-note">'+local.length+' session'+(local.length===1?'':'s')+' found on this device. Copy your existing scores, leaderboard and history into this account. Original saves will remain on this device.</p>'+btn('import','Import existing sessions')+btn('backup','Download local backup','secondary')+btn('later','Later','quiet'),{
   import:async()=>{await doImport(local);localStorage.setItem(a.prefix()+'migration-prompt','1')},
   backup:()=>a.backup({format:'PADEL5IVE-local-backup-v1',sessions:local.map(({kind,data})=>({kind,data}))},'existing_sessions'),
   later:()=>{localStorage.setItem(a.prefix()+'migration-prompt','1');close()}
 });
}
function imports(){
 const guest=guestRecords();
 const el=panel('Import sessions','Keep your originals',
 '<p class="f-note">Copy sessions into this account. Original saves stay on the device.</p>'+
 (guest.length?row('guest','phone','Import from this device',guest.length+' local sessions'):'')+
 row('json','upload','Choose backup JSON','Select one or more files')+'<input type="file" accept=".json,application/json" hidden multiple>'+
 '<p class="f-foot">Matching backups are skipped. Different score histories are kept as separate copies.</p>',{
 json:()=>el.querySelector('input').click(),
 guest:()=>confirmAction('Copy local sessions?','Import '+guest.length+' sessions into @'+a.profile.username+'?','Import',()=>doImport(guest),imports)
 },profile);
 el.querySelector('input').onchange=async e=>{
  const batch=[];try{
   for(const f of e.target.files){if(f.size>10*1024*1024)throw Error('Choose a backup under 10 MB.');const parsed=JSON.parse(await f.text());const items=parsed.format==='PADEL5IVE-local-backup-v1'&&Array.isArray(parsed.sessions)?parsed.sessions:[{data:parsed,kind:a.kindOf(parsed)}];for(const {data,kind} of items){if(!kind||!a.kindOf(data)||!a.storable(data,kind))throw Error('Select a valid PADEL 5IVE backup.');batch.push({data,kind})}}
   if(batch.length)confirmAction('Import backup?',batch.length+' sessions will be copied into @'+a.profile.username+'.','Import',()=>doImport(batch),imports);
  }catch(err){el.querySelector('.f-error').textContent=err.message}
 };
}
async function doImport(items){
 let added=0,skipped=0;
 for(const item of items){try{const r=await api('import',{...item,id:uuid(),op:uuid(),rev:0});r.duplicate?skipped++:added++}catch(err){await refresh();throw Error(added+' imported, '+skipped+' already saved. Originals are safe. '+err.message+' Retry to finish.')}}
 await refresh();notice('Import complete',added+' added · '+skipped+' identical backups skipped.',historyPanel);
}
async function historyPanel(){
 await refresh();if(!a.profile)return;
 const filtered=sessions.filter(x=>filter==='all'||(filter==='past'?x.past:!x.past)).sort(a.historyOrder);
 const nav='<div class="f-tabs">'+['all','active','past'].map(t=>'<button aria-pressed="'+(filter===t)+'" data-f="'+t+'">'+t+'</button>').join('')+'</div>';
 const actions={import:imports,all:()=>select('all'),active:()=>select('active'),past:()=>select('past')};
 function select(t){filter=t;return historyPanel()}
 let list='';
 filtered.forEach((r,i)=>{
  const label=r.conflict?'Review':r.pending?'Pending':r.past?'Past':r.stage==='registration'?'Registration':r.editing?'Active':'View only';
  list+='<article class="f-session"><button data-f="go'+i+'"><div><small>'+esc(modeName(r))+'</small><strong>'+esc(r.title)+'</strong><span>'+esc(niceDate(r))+'</span></div><em>'+label+'</em></button><button class="f-more" aria-label="Session options" data-f="more'+i+'">'+icon('more',22)+'</button></article>';
  actions['go'+i]=()=>openSession(r);actions['more'+i]=()=>options(r);
 });
 if(!list)list='<div class="f-blank">'+icon('history',32)+'<p>'+(sessions.length?'No sessions in this category.':'Your saved matches will appear here.')+'</p></div>';
 panel('Session history',offline?'Offline · This device':'@'+a.profile.username+' · '+sessions.length+' saved',nav+list+btn('import','Import sessions','secondary'),actions,null,true);
}
function options(r){
 panel(r.title,'Session · '+(r.pending?'Pending':when(r.updated)),
 row('open','play','Open session')+row('backup','file','Download backup')+(!r.pending&&!r.conflict?row('remove','close','Delete from account'):''),
 {open:()=>openSession(r),backup:async()=>{const state=a.cached(r.id);a.backup((state?.pending||state?.conflict?state:await api('read',{id:r.id})).data,r.title)},
 remove:()=>confirmAction('Delete session?','This will remove “'+r.title+'” from this account on all devices.','Delete session',async()=>{
 await api('delete',{id:r.id,rev:r.rev,op:uuid()});localStorage.removeItem(a.recKey(r.id));await historyPanel();
 },()=>options(r),true)},historyPanel);
}
async function init(){
 const launch=window.P5PreviewLaunch;
 window.P5PreviewLaunch=function(href){
  const u=new URL(href,location.href);
  if(a.profile&&u.searchParams.get('intent')==='new'){
   u.searchParams.set('intent','account-new');u.searchParams.set('event',uuid());u.searchParams.set('account',a.profile.uid);
  }
  return launch(u.href);
 };
 profileButton=create('button','five f-profile');profileButton.onclick=profile;
 resume=create('button','five f-resume');resume.hidden=true;
 document.body.append(profileButton);$('.p541-home-actions').append(resume);
 document.addEventListener('click',e=>{if(a.profile&&e.target.closest('#p57-history-button')){e.preventDefault();e.stopImmediatePropagation();filter='all';historyPanel()}},true);
 const params=new URLSearchParams(location.search), hash=new URLSearchParams(location.hash.slice(1));
 
 if(params.has('device'))history.replaceState(null,'',location.pathname+location.hash);
 if(hash.has('watch')){
  try{await a.watch(hash.get('watch'));return}catch(e){history.replaceState(null,'',location.pathname);entry(false,e.message);return}
 }
 if(hash.has('join')||location.pathname.startsWith('/v/')){document.documentElement.classList.remove('f-pending');draw();return}
 if(!a.profile&&!localStorage.getItem(guestKey)){entry();return}
 try{
  const r=await api('me',{uid:null});a.setProfile(r.profile);
 }catch{offline=true}
 if(!a.profile&&!localStorage.getItem(guestKey)){entry();return}
 await enterHome();if(a.profile&&!offline)offerImport();
}
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
setInterval(()=>{if(!document.hidden&&!auth&&a.profile&&!$('dialog[open]')&&!document.body.classList.contains('p54-active'))refresh()},9000);
window.addEventListener('online',()=>{if(!auth&&a.profile)refresh()});
window.addEventListener('visibilitychange',()=>{if(!document.hidden&&!auth&&a.profile&&Date.now()-syncedAt>1500)refresh()});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
