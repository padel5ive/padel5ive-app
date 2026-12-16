(() => {
'use strict';
const a=window.P5Account,{panel,esc,icon,btn,row,close,uuid,api,create,watching,id,kind}=a;
const session=()=>a.current;
const by=s=>document.querySelector(s);
if(!a.managed)return;
let label,take,writing=false,reading=false,operating=false,offline=!navigator.onLine,verification=true,problem='',rejected=null,timer,viewed=null,paused=false;
const isViewer=()=>!!watching||!session()?.editing;
function status(){
 const r=session();if(!r)return 'Unavailable';
 if(r.conflict||problem)return 'Review changes';
 if(offline)return r.pending?'Saved offline':'Offline';
 if(writing||operating)return 'Syncing…';
 if(verification&&r.rev)return 'Connecting…';
 if(isViewer())return 'View only';
 if(!a.storable(r.data,kind))return 'Local draft';
 return r.pending?'Saving…':'Synced';
}
function paint(){
 if(!label)return;
 const value=status(), r=session();
 if(label.getAttribute('aria-label')!==value){
  label.setAttribute('aria-label',value);label.innerHTML=icon(offline||writing||operating||r?.pending?'sync':'cloud',18)+'<span>'+esc(value)+'</span>';
 }
 label.dataset.warn=!!(offline||problem||r?.conflict);
 take.hidden=!!(watching||!isViewer()||r?.conflict||problem||!r?.rev);
 take.disabled=offline||operating||verification;
 document.body.classList.toggle('p58-view-only',isViewer()||!!r?.conflict||!!problem);
 document.body.classList.add('p58-cloud-connected','f-connected');
}
function showChanged(){window.dispatchEvent(new Event('p5-remote'));paint()}
function fault(err,data){problem=err.message;rejected=data||null;paint()}
function commit(next){try{a.update(next);return true}catch(err){fault(err,next.data);return false}}
function conflicted(message){
 const r=session();commit({...r,conflict:message||'Another device changed the match. Your local copy has been kept.'});paint();
}
function fail(e){
 if(e.status===401){problem='This device is signed out. Export any pending changes before signing in again.'}
 else if([403,404,409,413,422].includes(e.status)){if(watching)problem=e.message;else conflicted(e.message)}
 else offline=true;
 paint();
}
function onWrite(){clearTimeout(timer);paint();timer=setTimeout(()=>flush(),360)}
function mergeAck(ack,op){
 const now=session();
 const keep=now.pending!==op&&now.pending;
 commit({...now,...ack,data:now.data,resultRef:keep?now.resultRef:ack.resultRef,pending:keep||null,sending:null,conflict:null,updated:keep?now.updated:ack.updated});
}
async function flush(final=false){
 const r=session();
 if(writing||reading||operating||problem||r?.conflict||isViewer()||!r?.pending||!navigator.onLine)return;
 writing=true;paint();
 const op=r.pending;
 try{
  if(!commit({...r,sending:op}))return;
  const saved=await api('save',{id,kind,data:r.data,rev:r.rev,op,resultRef:r.resultRef??null},final);
  mergeAck(saved,op);verification=false;offline=false;
 }catch(e){fail(e)}
 finally{
  writing=false;paint();
  if(!offline&&!problem&&!session()?.conflict&&session()?.pending)timer=setTimeout(()=>flush(),120);
 }
}
async function pull(){
 const r=session();
 if(reading||writing||operating||r?.conflict||problem||!r||!navigator.onLine)return;
 if(!r.rev&&!r.sending){verification=false;paint();if(r.pending)await flush();return}
 reading=true;
 try{
  const latest=watching?await api('watch',{code:watching,rev:r.rev}):await api('read',{id,rev:r.rev});
  offline=false;verification=false;
  const live=session();
  if(live.pending&&latest.op&&latest.op===live.sending){mergeAck(latest,live.sending);return}
  if(latest.rev!==live.rev||latest.editing!==live.editing){
   if(live.pending){conflicted('The cloud version has changed since this device last synced. Your changes are saved separately on this device.');return}
   if(latest.data&&kind==='u'&&viewed!==null)latest.data.viewRound=Math.min(viewed,Math.max(0,latest.data.rounds.length-1));
   if(commit({...live,...latest,pending:null,sending:null,conflict:null}))showChanged();
  }
 }catch(e){
  if(e.status===404&&!r.rev&&r.pending){if(navigator.onLine)offline=false}
  else fail(e)
 }finally{reading=false;paint();if(!offline&&session()?.pending)void flush()}
}
async function takeControl(){
 if(operating||watching||!isViewer()||session()?.pending||session()?.conflict||problem)return;
 operating=true;take.disabled=true;paint();
 try{
  const active=await api('take',{id,op:uuid(),rev:session().rev});
  if(commit({...active,pending:null,conflict:null})){close();viewed=null;showChanged()}
 }catch(e){
  if(e.status===409){operating=false;await pull();panel('Scores updated','Take control','<p class="f-note">The other device just saved a change. Review the latest scores before taking control.</p>'+btn('ok','OK'),{ok:close})}
  else fail(e)
 }finally{operating=false;paint()}
}
async function share(disable=false){
 if(isViewer()||operating||writing||reading||session().pending)throw Error('Wait until this match is synced, then try again.');
 operating=true;paint();
 try{
  const ack=await api('share',{id,rev:session().rev,op:uuid(),disable});
  if(commit({...session(),...ack}))details();
 }catch(e){if(e.status===409){operating=false;await pull()}throw e}
 finally{operating=false;paint()}
}
function resolve(){
 const r=session();
 const fallback=rejected||r.data;
 const exportBtn=fallback?btn('backup','Download local backup','secondary'):'';
 const recover=!!r.conflict&&!watching;
 panel('Review changes','Local copy protected','<p class="f-note">'+esc(problem||r.conflict)+'</p>'+
  (recover?btn('copy','Save as a separate session'):'')+exportBtn+
  (recover?btn('cloud','Use latest cloud copy','quiet'):btn('home','Return home','quiet')),
  {backup:()=>a.backup(fallback,'Local_copy'),home:()=>location.assign('/'),copy:async()=>{
   const data=structuredClone(fallback);
   if(kind==='u'){data._sessionId='copy-'+uuid();data.session=String(data.session).slice(0,55)+' (local copy)'}
   else{data.setup.sessionName=String(data.setup.sessionName).slice(0,55)+' (local copy)';delete data.publicShareId}
   const fresh=uuid(),saved=await api('save',{id:fresh,kind,op:uuid(),rev:0,data});
   a.cache({...saved,data,stamp:uuid()});localStorage.removeItem(a.recKey(id));a.go(kind,{account:a.profile.uid,event:fresh})
  },cloud:()=>panel('Use cloud copy?','Review changes','<p class="f-note">This replaces the changes saved only on this device. Download a local backup first if you need them.</p>'+btn('yes','Use cloud copy','danger')+btn('back2','Keep local copy','quiet'),{
    yes:async()=>{const next=await api('read',{id});if(commit(next)){close();location.reload()}},back2:resolve
   },resolve)});
}
function details(){
 const r=session();if(r?.conflict||problem)return resolve();
 const title=watching?'Live viewer':isViewer()?'View only':'Cloud session';
 const text=watching?'Follow the latest scores. Only the organizer can make changes.':isViewer()?(r.editorLabel||'Another device')+' has control. Taking control will switch that device to view only.':
 offline?'Changes stay on this device and sync when you reconnect.':!r.rev?'Your session will sync once registration is saved.':r.pending?'Your latest changes are on this device. Waiting for cloud sync.':'Changes are saved automatically. Open this session on another device with the same ID.';
 const link=r.invite?location.origin+'/#watch='+r.invite:null;
 const canShare=!isViewer()&&r.rev&&!r.pending&&!offline;
 let html='<p class="f-note">'+esc(text)+'</p>';
 if(!watching)html+='<div class="f-device">'+icon('devices',22)+'<div><b>'+esc(a.profile?.deviceLabel)+'</b><small>'+esc((a.profile?.username||'')+' · '+status())+'</small></div></div>';
 if(isViewer()&&!watching&&!offline)html+=btn('take','Take control');
 if(canShare&&link)html+='<p class="f-foot">View only · Anyone with this link</p><div class="f-viewcode">'+esc(r.invite)+'</div><input class="f-preview-link" aria-label="Viewer link" readonly value="'+esc(link)+'">'+row('copy','copy','Copy viewer link')+row('stop','close','Disable viewer link');
 else if(canShare)html+=row('share','eye','Create viewer link','Anyone with the link can view');
 
 if(r.pending&&!offline||offline||isViewer())html+=row('refresh','sync','Refresh');
 html+=row('home','exit','Return home','','');
 const sheet=panel(title,'PADEL 5IVE · '+status(),html,{
  home:async()=>{await flush();if(!problem&&!session()?.conflict)location.assign('/');else resolve()},take:takeControl,share:()=>share(),stop:()=>share(true),refresh:async()=>{await pull();details()},
  copy:async b=>{try{await navigator.clipboard.writeText(link);b.querySelector('span').textContent='Copied'}catch{sheet.querySelector('input').select();b.querySelector('span').textContent='Link selected'}},

 });sheet.querySelector('input')?.addEventListener('click',e=>e.target.select());
}
const allowed=new Set(['continuous-history-toggle','continuous-history-cycle','continuous-history-round','continuous-history-latest','round','view-schedule','tab-stage1','tab-stage2','back-stage1','bracket-nav','jump-ko-courts','ko-history','report-preview','report-close','view-round','toggle-rounds','latest-round','filter-leaderboard','jump-leaderboard']);
function guard(e){
 const target=e.target;
 if(!target?.closest||target.closest('.five,#p54-home-link,[data-p5814-viewer-action]'))return;
 if(target.closest('[data-p58-cloud]')){if(e.type==='click'){e.preventDefault();e.stopImmediatePropagation();details()}return}
 if(!isViewer()&&!session()?.conflict&&!problem)return;
 if(e.type==='keydown'&&['Escape','Tab','ArrowUp','ArrowDown','PageUp','PageDown'].includes(e.key))return;
 const b=target.closest('[data-act],[data-action]');
 if(b&&allowed.has(b.dataset.act||b.dataset.action))return;
 if(e.type==='submit'||target.closest('button,input,select,textarea,[data-act],[data-action],[contenteditable],label')){
  e.preventDefault();e.stopImmediatePropagation();
 }
}
for(const t of ['click','input','change','submit','keydown','pointerup','touchend','beforeinput'])document.addEventListener(t,guard,true);
window.P5CloudSession=Object.freeze({
 getStatus:()=>({connected:!!session()?.rev,role:isViewer()?'viewer':'controller',revision:session()?.rev,status:status().toUpperCase(),followingLive:viewed===null,waiting:false}),
 refreshNow:pull,open:()=>{details();return true},leaveViewer:()=>{location.assign('/');return true},
 viewedRound:()=>viewed,rememberRound:x=>{viewed=Number(x)},setFollowLive:follow=>{if(follow)viewed=null;return true}
});
function init(){
 const nav=by('.p54-app-nav');label=create('button','five f-sync');take=create('button','five f-take','Take control');take.hidden=true;
 nav.append(label,take);label.onclick=details;take.onclick=takeControl;label.setAttribute('aria-live','polite');
 a.bind(onWrite,fault);paint();void pull();
 setInterval(()=>{if(!document.hidden)void pull()},3200);
 window.addEventListener('offline',()=>{offline=true;paint()});
 window.addEventListener('online',()=>{void pull()});
 window.addEventListener('storage',e=>{if(!watching&&e.key===a.recKey(id)){if(!e.newValue)location.replace('/');else if(!writing)location.reload()}});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)void flush(true);else void pull()});
 window.addEventListener('pagehide',()=>{void flush(true)});
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
 document.addEventListener('click',e=>{
  const link=e.target.closest('a[href]');if(!link||!session()?.pending||link.target==='_blank')return;
  e.preventDefault();e.stopImmediatePropagation();const dest=link.href;
  void (async()=>{if(navigator.onLine){await flush();for(let i=0;i<24&&session()?.pending&&!offline&&!problem&&!session().conflict;i++)await new Promise(resolve=>setTimeout(resolve,100))}
   if(problem||session()?.conflict)resolve();else location.assign(dest)})();
 },true);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
