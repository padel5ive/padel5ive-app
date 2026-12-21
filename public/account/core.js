(() => {
'use strict';
const q=new URLSearchParams(location.search), home=!location.pathname.startsWith('/modes/');
if(home)document.documentElement.classList.add('f-pending');
const get=(k,store=localStorage)=>{try{return JSON.parse(store.getItem(k))}catch{return null}};
const slot='1', base='5ive.account.v1.', identityKey=base+'user';
const keys={u:'padel5ive-shared-foundation-v2.4-parity-lab',v:'padel5ive-team-showdown-v090-individual-lab',c:'padel5ive-team-showdown-state-v3'};
const archiveKeys={u:'padel5ive-shared-v2.10-existing-sessions',v:'padel5ive-team-showdown-native-v07-archive',c:'padel5ive-clubmatch-p54-sessions'};
const routes={u:'/modes/unified/',v:'/modes/club-match/v097/',c:'/modes/club-match/'};
const kind=location.pathname.includes('v097')?'v':location.pathname.includes('club-match')?'c':'u';
const id=q.get('event'),watching=q.get('watch'), managed=!home&&!!(id||watching);
let profile=get(identityKey), current, generation=null, onWrite=()=>{}, onFault=()=>{}, booting=true;
const uuid=()=>crypto.randomUUID();
const esc=t=>String(t??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const paths={
 user:'M20 21v-2a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v2 M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 close:'M6 6l12 12 M6 18L18 6',back:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',eye:'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 hide:'M3 3l18 18 M6 6Q3 9 2 12q5 9 14 6 M10 5q8-2 12 7l-3 4 M9 9q-1 7 6 6',
 cloud:'M6 18a5 5 0 1 1-.4-10A7 7 0 0 1 19 10a4 4 0 0 1-1 8 M9 15l2 2 4-5',
 sync:'M3 10a9 9 0 0 1 16-4l2 3 M21 4v5h-5 M21 14a9 9 0 0 1-16 4l-2-3 M3 20v-5h5',
 phone:'M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1M11 19h2',
 devices:'M12 17H3V4h17v4M5 20h7 M16 10h6v11h-6z',
 lock:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
 exit:'M10 4H4v16h6 M9 12h12m-4-4 4 4-4 4',
 play:'M6 4L19 12 6 20z', file:'M6 3h9l4 4v14H6zM12 9v8m-3-3 3 3 3-3',upload:'M4 15v5h16v-5M12 3v13M7 8l5-5 5 5',
 history:'M3 10a9 9 0 1 1 1 7M3 5v5h5m4-3v6l4 2', more:'M4 12h1m6 0h1m6 0h1',check:'M4 12l5 5L20 6',
 copy:'M8 8h12v13H8zM4 16H3V3h12v1',
};
const icon=(name,n=20)=>'<svg aria-hidden="true" width="'+n+'" height="'+n+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
function setProfile(value){profile=value;if(value)localStorage.setItem(identityKey,JSON.stringify(value));else localStorage.removeItem(identityKey)}
const prefix=()=>base+profile?.uid+'.';
const deviceName=()=>(/iPad/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)?'iPad':/iPhone/.test(navigator.userAgent)?'iPhone':/Android/.test(navigator.userAgent)?'Android':/Mac/.test(navigator.platform)?'Mac':'Browser';
async function api(action,body={},keepalive=false){
 const data=JSON.stringify({action,uid:profile?.uid,...body});
 const res=await fetch('/api/account',{method:'POST',headers:{'Content-Type':'application/json','X-P5-App':'match-control','X-P5-Slot':slot},
   credentials:'same-origin',cache:'no-store',keepalive:keepalive&&new Blob([data]).size<55000,body:data,signal:AbortSignal.timeout(16000)});
 let json;try{json=await res.json()}catch{throw Error('Cloud connection unavailable. Reopen the app.')}
 if(!res.ok)throw Object.assign(Error(json.error||'Unable to sync.'),{status:res.status});
 return json;
}
const recKey=id=>prefix()+'event.'+id, records=()=>Object.keys(localStorage).filter(k=>k.startsWith(recKey(''))).map(k=>get(k)).filter(Boolean);
const cache=r=>{
 try{localStorage.setItem(recKey(r.id),JSON.stringify(r))}
 catch{
  // Free only fully acknowledged account copies. Never evict guest or pending work.
  for(const old of records().sort((a,b)=>a.updated-b.updated)){
   if(old.id!==r.id&&old.rev&&!old.pending&&!old.conflict) {
    localStorage.removeItem(recKey(old.id));try{localStorage.setItem(recKey(r.id),JSON.stringify(r));return}catch{}
   }
  }
  throw Error('Device storage is full. Export a backup before leaving.');
 }
};
const cached=id=>get(recKey(id));
const storable=(data,type)=>type==='u'?data?.stage!=='setup'&&data?.session?.trim():!!data?.setup?.sessionName?.trim()&&data.stage!=='setup';
const kindOf=s=>s?.version===24&&Array.isArray(s.roster)&&Array.isArray(s.rounds)?'u':s?.setup?.sessionName&&Array.isArray(s.schedule)?(['classic','multi','individual'].includes(s.setup.competitionFormat)?'v':'c'):null;
const normalize=s=>{const copy={...s};delete copy.ui;delete copy.viewRound;return JSON.stringify(copy)};
function item(r){
 const d=r.data,s=d?.setup;
 return {...r,title:d?.session||s?.sessionName||r.title,mode:d?.mode||s?.competitionFormat||r.mode,date:d?.date||s?.gameDate||s?.date||r.date,time:d?.time||s?.gameTime||s?.time||r.time,stage:d?.stage||r.stage,past:d?(['champion','finished','completed','complete','final'].includes(d.stage)||!!d.finalized):r.past};
}
// History follows the tournament schedule, never the import/edit timestamp.
function historyDay(value){
 const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value??'').trim());
 if(!m)return -1;
 const y=Number(m[1]),mo=Number(m[2]),d=Number(m[3]),dt=new Date(Date.UTC(y,mo-1,d));
 return dt.getUTCFullYear()===y&&dt.getUTCMonth()===mo-1&&dt.getUTCDate()===d?y*10000+mo*100+d:-1;
}
function historyTime(value){
 const m=/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(value??'').trim());
 if(!m||Number(m[1])>23||Number(m[2])>59||Number(m[3]||0)>59)return -1;
 return Number(m[1])*3600+Number(m[2])*60+Number(m[3]||0);
}
function historyOrder(a,b){
 const ad=historyDay(a.date),bd=historyDay(b.date);
 if(ad!==bd)return bd-ad;
 if(ad>=0){const t=historyTime(b.time)-historyTime(a.time);if(t)return t}
 return (Number(b.updated)||0)-(Number(a.updated)||0)||String(a.id??'').localeCompare(String(b.id??''));
}
const backup=(d,name='Session')=>{
 const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(d,null,2)],{type:'application/json'}));
 link.download='PADEL5IVE_'+name.replace(/[^\w_-]/g,'_')+'.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
};
const go=(type,params)=>location.assign(routes[type]+'?'+new URLSearchParams({intent:'resume',...params}));
async function watch(code){const r=await api('watch',{code});sessionStorage.setItem(base+'watch.'+code,JSON.stringify(r));go(r.kind,{watch:code})}
const viewerCache=base+'watch.'+watching;
const pageUID=profile?.uid;
function safelySet(r){
 if(watching)sessionStorage.setItem(viewerCache,JSON.stringify(r));
 else {
  if(!pageUID||get(identityKey)?.uid!==pageUID)throw Error('Sign in again.');
  const stored=cached(id);
  if(stored&&generation!==stored.stamp)throw Error('This game changed in another tab. Refresh to continue.');
  r.stamp=uuid();cache(r);
 }
 generation=r.stamp;current=r;
}
if(managed){
 const isNew=['new','account-new'].includes(q.get('intent')), stored=watching?get(viewerCache,sessionStorage):cached(id);
 current=stored||{id,kind,rev:0,editing:!!profile,updated:Date.now()};
 generation=current.stamp;
 if((!watching&&(!profile||q.get('account')!==profile.uid))||(!stored&&!isNew)||kind!==current.kind||(!watching&&!/^[0-9a-f-]{36}$/i.test(id))){
   document.documentElement.style.visibility='hidden';location.replace('/');
 }
 if(isNew){
  if(!stored){const setup=new URLSearchParams(location.search);setup.set('intent','new');window.__P54_PREVIEW_QUERY='?'+setup.toString();}
  const u=new URL(location.href);u.searchParams.set('intent','resume');history.replaceState(null,'',u);
 }
}
const isResultRef=k=>kind==='u'&&current?.data?._sessionId&&k==='p5-unified-official-published-v2:'+current.data._sessionId;
function saveResultRef(value){
 if(!current.editing||watching||current.conflict)throw Error('Take control before changing the published result.');
 const next={...current,resultRef:value,pending:uuid(),updated:Date.now()};
 safelySet(next);onWrite(next);
}
const disk=managed?{
 getItem(k){if(isResultRef(k))return current?.resultRef&&!watching?JSON.stringify(current.resultRef):null;if(k===keys[kind])return current?.data?JSON.stringify(current.data):null;return sessionStorage.getItem(base+'extras.'+current.id+'.'+k)},
 removeItem(k){if(isResultRef(k))return saveResultRef(null);if(k!==keys[kind])sessionStorage.removeItem(base+'extras.'+current.id+'.'+k)},
 setItem(k,v){
  if(isResultRef(k))return saveResultRef(JSON.parse(v));
  if(k!==keys[kind])return sessionStorage.setItem(base+'extras.'+current.id+'.'+k,v);
  if(!current.editing||watching||current.conflict)return;
  const data=JSON.parse(v), hasName=storable(data,kind);
  if(booting&&current.rev)return;
  if(!hasName&&current.rev)return;
  if(current.data&&normalize(current.data)===normalize(data))return;
  const next={...current,data,updated:Date.now(),pending:hasName?uuid():null};
  try{safelySet(next);onWrite(next)}catch(err){onFault(err,data);throw err}
 }
}:localStorage;
function create(tag,cls='',html=''){const x=document.createElement(tag);x.className=cls;x.innerHTML=html;return x}
let dialog,caller;
function close(){if(dialog){dialog.close();dialog.remove();dialog=null;}if(caller?.isConnected)caller.focus({preventScroll:true})}
function panel(title,sub,html,actions,back,wide=false){
 if(!dialog){caller=document.activeElement;dialog=create('dialog','five f-dialog');document.body.append(dialog);
  dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
  dialog.addEventListener('click',e=>{if(e.target===dialog)close()});
 }
 dialog.setAttribute('aria-label',title);dialog.classList.toggle('f-wide',wide);
 dialog.innerHTML='<section class="f-sheet"><header>'+(back?'<button class="f-round" type="button" data-f="back" aria-label="Back">'+icon('back')+'</button>':'')+
 '<div class="f-grow"><small class="f-cap">'+esc(sub)+'</small><h2>'+esc(title)+'</h2></div><button type="button" data-f="close" aria-label="Close" class="f-round">'+icon('close')+'</button></header><div class="f-body">'+html+'<p class="f-error" role="alert"></p></div></section>';
 const root=dialog.querySelector('.f-sheet');
 root.onclick=async e=>{
  const button=e.target.closest('[data-f]');if(!button||button.disabled)return;
  const action=button.dataset.f;
  if(action==='close')return close();if(action==='back')return back?.();
  if(action==='eye')return eye(button);
  const fn=actions[action];if(!fn)return;
  button.disabled=true;
  try{await fn(button,root)}catch(err){root.querySelector('.f-error').textContent=err.message}finally{button.disabled=false}
 };
 if(!dialog.open)dialog.showModal();dialog.querySelector('.f-body').scrollTop=0;return root;
}
function eye(b){const f=b.parentElement.querySelector('input'),hidden=f.type==='password';f.type=hidden?'text':'password';b.innerHTML=icon(hidden?'hide':'eye',19);b.setAttribute('aria-label',hidden?'Hide password':'Show password')}
const row=(a,i,t,sub='',end='next')=>'<button class="f-row" type="button" data-f="'+a+'">'+icon(i,21)+'<span>'+esc(t)+(sub?'<small>'+esc(sub)+'</small>':'')+'</span>'+(end?icon(end,17):'')+'</button>';
const btn=(a,t,cls='primary')=>'<button type="button" class="f-action f-'+cls+'" data-f="'+a+'">'+esc(t)+'</button>';
const pass=(field,label,old=true)=>'<label class="f-field">'+esc(label)+'<span><input name="'+field+'" type="password" required minlength="10" maxlength="128" autocomplete="'+(old?'current':'new')+'-password" placeholder="'+(old?'Enter password':'At least 10 characters')+'"><button type="button" data-f="eye" aria-label="Show password">'+icon('eye',19)+'</button></span></label>';
window.addEventListener('storage',ev=>{if(ev.key===identityKey&&get(identityKey)?.uid!==pageUID)location.replace('/')});
window.P5Account={get profile(){return profile},get current(){return current},slot,home,deviceName,setProfile,base,prefix,api,kind,kindOf,keys,archiveKeys,routes,go,id,watching,watch,managed,get,cache,cached,recKey,records,disk,storable,item,historyOrder,backup,uuid,esc,icon,create,panel,close,row,btn,pass,eye,
 update:safelySet,bind(write,fault){onWrite=write;onFault=fault;booting=false}};
})();
