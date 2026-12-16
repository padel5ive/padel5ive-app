/* Production account service. All account metadata mutations use strong reads
 * and conditional writes. Game snapshots are immutable until the index commit;
 * each tournament has its own revision and editor. No writes to legacy stores. */
import {createHash, randomBytes, randomUUID, scrypt, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
const derive=promisify(scrypt), hash=v=>createHash('sha256').update(v).digest('hex');
const secret=async(pass,salt)=>(await derive(pass,salt,32,{N:16384,r:8,p:5,maxmem:33554432})).toString('hex');
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const clean=(v,n=64)=>String(v??'').replace(/[\x00-\x1f<>]/g,'').trim().slice(0,n);
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, USER=/^[a-z0-9][a-z0-9_.-]{2,23}$/, INVITE=/^5V[A-Za-z0-9_-]{32}$/;
const DAY=86400000, COOKIE='__Host-p5_account_v1', MAX=1500000;
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const response=(data,status=200,cookie)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...(cookie?{'Set-Cookie':cookie}:{})}});
const cookie=(v,age)=>COOKIE+'='+v+'; Path=/; Max-Age='+age+'; HttpOnly; Secure; SameSite=Strict';
const keyFor=u=>'account/'+hash(u);
const validPass=p=>typeof p==='string'&&p.length>=10&&p.length<=128;
const random=()=>randomBytes(32).toString('hex');
const sorted=(value)=>Array.isArray(value)?value.map(sorted):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,sorted(value[k])])):value;
export function describe(kind,state){
 if(!state||typeof state!=='object'||Array.isArray(state))fail('Invalid session backup.',422);
 const u=kind==='u',s=state.setup;
 if(u?state.version!==24||!Array.isArray(state.roster)||!Array.isArray(state.rounds)||!['registration','stage1','stage1finished','ko','champion'].includes(state.stage):!['v','c'].includes(kind)||!s?.sessionName||!Array.isArray(state.schedule)||!state.stage||state.stage==='setup')fail('Choose a valid PADEL 5IVE backup.',422);
 const title=clean(u?state.session:s.sessionName,90);
 if(!title)fail('Give this session a name first.',422);
 const raw=JSON.stringify(state);
 if(Buffer.byteLength(raw)>1450000)fail('Session is too large. Export a JSON backup.',413);
 const copy={...state};delete copy.ui;delete copy.viewRound;
 const fingerprint=hash(kind+'|'+JSON.stringify(sorted(copy)));
 return {fingerprint,summary:{title,date:clean(u?state.date:s.gameDate||s.date||state.date,16),time:clean(u?state.time:s.gameTime||s.time||state.time,8),mode:clean(u?state.mode:s.competitionFormat||'classic'),flow:clean(state.matchFlow),stage:clean(state.stage),past:['champion','finished','completed','complete','final'].includes(String(state.stage).toLowerCase())||!!state.finalized,courts:Number(u?state.courts:s.courts)||0}};
}
const get=(store,key)=>store.getWithMetadata(key,{consistency:'strong',type:'json'});
const put=(store,key,data,etag)=>store.setJSON(key,data,etag?{onlyIfMatch:etag}:{onlyIfNew:true});
const deviceFor=(acc,digest,now)=>acc.devices.find(d=>d.digest===digest&&d.expires>now);
const profile=(acc,d)=>({uid:acc.uid,username:acc.username,label:acc.label,device:d.id,deviceLabel:d.label,demo:false});
const summary=(acc,m,d)=>({...m.summary,id:m.id,kind:m.kind,updated:m.updated,rev:m.rev,editing:m.editor===d?.id,editorLabel:acc.devices.find(x=>x.id===m.editor)?.label||'Another device'});
const payload=(acc,m,d,data,viewer=false)=>({...summary(acc,m,d),...(!viewer?{op:m.op,invite:m.invite||null,resultRef:m.resultRef||null}:{}),...(data?{data}:{})});
const prune=acc=>{const now=Date.now();acc.devices=acc.devices.filter(x=>x.expires>now)};
async function throttle(store,key,limit,period){
 key='rate/'+hash(key);
 for(let i=0;i<8;i++){
  const r=await get(store,key),now=Date.now();
  const val=r?.data?.until>now?r.data:{until:now+period,count:0};
  if(val.count>=limit)fail('Too many attempts. Try again later.',429);
  if((await put(store,key,{until:val.until,count:val.count+1},r?.etag)).modified)return;
 }
 fail('Please try again in a moment.',429);
}
async function cleanup(store,ref){if(ref)try{await store.delete(ref)}catch{}}
async function snapshot(store,m){
 if(!m?.ref)fail('Session data is unavailable. Your saved copy is preserved.',503);
 const r=await get(store,m.ref);
 return r?.data||null;
}
export async function handleAccount(request,store,{ip='unknown'}={}){
 try{
  const content=request.headers.get('content-type')||'';
  if(request.method!=='POST'||!content.startsWith('application/json')||request.headers.get('x-p5-app')!=='match-control'||['cross-site','same-site'].includes(request.headers.get('sec-fetch-site')))fail('Invalid request.',403);
  const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)fail('Invalid request.',403);
  if(Number(request.headers.get('content-length')||0)>MAX)fail('File too large.',413);
  const raw=await request.text();if(Buffer.byteLength(raw)>MAX)fail('File too large.',413);
  let p;try{p=JSON.parse(raw)}catch{fail('Invalid request.')}
  const a=p?.action;if(typeof a!=='string')fail('Choose an action.');
  const now=Date.now(), {id,rev,op}=p;
  const token=(request.headers.get('cookie')||'').split(/;\s*/).find(v=>v.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||'';
  // User IDs may contain dots: split at the last dot, never infer auth from the ID.
  const split=token.lastIndexOf('.'),loginName=token.slice(0,split),bearer=token.slice(split+1),validToken=split>0&&USER.test(loginName)&&/^[0-9a-f]{64}$/.test(bearer);
  const digest=validToken?hash(bearer):'';
  if(a==='watch'){
   if(!INVITE.test(p.code||''))fail('Viewer link unavailable.',404);
   const lookup=await get(store,'watch/'+hash(p.code));
   if(!lookup?.data)fail('Viewer link unavailable.',404);
   for(let i=0;i<2;i++){
    const r=await get(store,lookup.data.key),m=r?.data?.matches.find(x=>x.id===lookup.data.id);
    if(!m||m.invite!==p.code)fail('Viewer link unavailable.',404);
    const data=m.rev===rev?null:await snapshot(store,m);
    if(m.rev!==rev&&!data)continue;
    return response(payload(r.data,m,null,data,true));
   }
   fail('Syncing. Try again.',503);
  }
  if(a==='login'||a==='create'){
   const name=clean(p.username,64).toLowerCase();
   if(!USER.test(name)||name==='demo')fail('Use 3–24 letters, numbers, dots, dashes or underscores.');
   if(!validPass(p.password))fail('Use a password with 10–128 characters.');
   await throttle(store,'ip|'+ip,30,300000);
   await throttle(store,'auth|'+name,10,300000);
   const key=keyFor(name),salt=randomBytes(16).toString('hex'),nextToken=random(),d={id:randomUUID(),digest:hash(nextToken),label:clean(p.deviceLabel,38)||'Browser',seen:now,expires:now+DAY*30};
   if(a==='create'){
    const pass=await secret(p.password,salt);
    const acc={uid:randomUUID(),username:name,label:clean(p.label,36)||name,pass,salt,devices:[d],matches:[]};
    if(!(await put(store,key,acc)).modified)fail('This ID is already in use. Try signing in.',409);
    return response({profile:profile(acc,d)},200,cookie(name+'.'+nextToken,2592000));
   }
   // Constant work for unknown IDs. CAS rejects credentials changed during login.
   const first=await get(store,key),candidate=await secret(p.password,first?.data?.salt||salt);
   if(!first||!eq(candidate,first.data.pass))fail('The ID or password is incorrect.',403);
   for(let i=0;i<7;i++){
    const r=i?await get(store,key):first,acc=r.data;
    if(!eq(acc.pass,candidate))fail('Please sign in again.',401);
    prune(acc);acc.devices=acc.devices.filter(x=>x.digest!==digest);
    if(acc.devices.length>=30)fail('Too many devices. Sign out an old device first.',409);
    acc.devices.push(d);
    if((await put(store,key,acc,r.etag)).modified)return response({profile:profile(acc,d)},200,cookie(name+'.'+nextToken,2592000));
   }
   fail('Please try signing in again.',503);
  }
  if(!validToken){if(a==='me')return response({profile:null});if(a==='logout')return response({ok:true},200,cookie('',0));fail('Sign in again.',401)}
  const key=keyFor(loginName);
  let pendingRef=null,prepared=null,invite=null;
  for(let retry=0;retry<8;retry++){
   const r=await get(store,key),acc=r?.data,d=acc&&deviceFor(acc,digest,now);
   if(!d){if(a==='me')return response({profile:null});if(a==='logout')return response({ok:true},200,cookie('',0));fail('This device was signed out. Sign in again.',401)}
   if(p.uid&&p.uid!==acc.uid)fail('The account changed. Reopen Home.',401);
   if(a==='me')return response({profile:profile(acc,d)});
   if(a==='history')return response({sessions:acc.matches.map(m=>summary(acc,m,d)).sort((x,y)=>y.updated-x.updated),profile:profile(acc,d)});
   if(a==='devices')return response({devices:acc.devices.filter(x=>x.expires>now).map(x=>({id:x.id,label:x.label,seen:x.seen})).sort((x,y)=>y.seen-x.seen)});
   if(a==='read'){
    const m=acc.matches.find(x=>x.id===id);if(!m)fail('This session is no longer in your account.',404);
    const data=m.rev===rev?null:await snapshot(store,m);
    if(m.rev!==rev&&!data)continue;
    // Presence updates infrequently; never overwrite a concurrent mutation.
    if(now-d.seen>120000){d.seen=now;await put(store,key,acc,r.etag)}
    return response(payload(acc,m,d,data));
   }
   prune(acc);d.seen=now;
   let result={ok:true},oldRef=null,oldInvite=null,deletedRefs=[];
   if(a==='logout')acc.devices=acc.devices.filter(x=>x.id!==d.id);
   else if(a==='removeDevice'){if(!ID.test(id||'')||id===d.id)fail('Select another device.');acc.devices=acc.devices.filter(x=>x.id!==id)}
   else if(a==='rename'){const label=clean(p.label,36),dev=clean(p.deviceLabel,38);if(!label||!dev)fail('Enter both names.');acc.label=label;d.label=dev;result={profile:profile(acc,d)}}
   else if(a==='password'){
    if(!prepared){await throttle(store,'pass|'+acc.uid,8,300000);if(!validPass(p.password)||typeof p.old!=='string'||p.old.length>128||!eq(await secret(p.old,acc.salt),acc.pass))fail('Current password is incorrect.',403);const salt=randomBytes(16).toString('hex');prepared={old:acc.pass,salt,pass:await secret(p.password,salt)}}
    if(acc.pass!==prepared.old)fail('Password changed. Please sign in again.',401);
    acc.pass=prepared.pass;acc.salt=prepared.salt;acc.devices=[d];
   }else{
    if(!ID.test(id||'')||!ID.test(op||'')||!Number.isSafeInteger(rev)||rev<0)fail('Reopen this session to continue.');
    let m=acc.matches.find(x=>x.id===id);
    if(m?.op===op){const data=a==='take'?await snapshot(store,m):null;if(a==='take'&&!data)continue;return response(payload(acc,m,d,data))}
    if(a==='save'||a==='import'){
     prepared ||=describe(p.kind,p.data);
     const {fingerprint,summary:info}=prepared;
     if(a==='import'){
      if(rev!==0)fail('Import requires a new session.');
      const same=acc.matches.find(x=>x.kind===p.kind&&(x.fingerprint===fingerprint||x.importFingerprint===fingerprint));
      if(same)return response({duplicate:true,id:same.id});
     }
     if(!rev){if(m)fail('A newer version exists. Your local copy is preserved.',409);if(acc.matches.length>=2000)fail('Account history is full. Export backups first.',413)}
     else if(!m||m.rev!==rev||m.editor!==d.id||m.kind!==p.kind)fail('A newer version exists. Your local copy is preserved.',409);
     if(!pendingRef){pendingRef='state/'+acc.uid+'/'+id+'/'+randomUUID();if(!(await put(store,pendingRef,p.data)).modified)fail('Retry saving.',503)}
     if(!m){m={id,kind:p.kind,rev:0,editor:d.id,importFingerprint:a==='import'?fingerprint:null};acc.matches.push(m)}
     oldRef=m.previous;m.previous=m.ref;m.ref=pendingRef;m.summary=info;m.fingerprint=fingerprint;m.rev++;m.op=op;m.updated=a==='import'&&Number.isSafeInteger(p.importedAt)&&p.importedAt>0?Math.min(now,p.importedAt):now;
     if(p.kind==='u'&&Object.hasOwn(p,'resultRef')){
      const ref=p.resultRef;
      if(ref!==null&&(!ref||!(/^[A-Za-z0-9_-]{6,32}$/.test(ref.id))||!(/^[A-Za-z0-9_-]{32,100}$/.test(ref.token))||!Number.isSafeInteger(ref.revision)||ref.revision<1))fail('Invalid published result key.',422);
      m.resultRef=ref?{id:ref.id,token:ref.token,revision:ref.revision}:null;
     }
     result=payload(acc,m,d,null);
    }else if(a==='take'){
     if(!m||m.rev!==rev)fail('A newer version exists. Review scores before taking control.',409);
     const data=await snapshot(store,m);if(!data)continue;
     m.editor=d.id;m.rev++;m.updated=now;m.op=op;result=payload(acc,m,d,data);
    }else if(a==='share'){
     if(!m||m.rev!==rev||m.editor!==d.id)fail('A newer version exists. Your local copy is preserved.',409);
     if(!p.disable&&!invite){
      invite='5V'+randomBytes(24).toString('base64url');
      if(!(await put(store,'watch/'+hash(invite),{key,id})).modified)fail('Try creating the link again.',503);
     }
     oldInvite=m.invite;m.invite=p.disable?null:invite;m.rev++;m.op=op;result=payload(acc,m,d,null);
    }else if(a==='delete'){
     if(!m||m.rev!==rev)fail('Session changed. Refresh before deleting.',409);
     oldInvite=m.invite;deletedRefs=[m.ref,m.previous];acc.matches=acc.matches.filter(x=>x.id!==id);
    }else fail('Unsupported action.');
   }
   if((await put(store,key,acc,r.etag)).modified){
    await Promise.all([cleanup(store,oldRef),cleanup(store,oldInvite?'watch/'+hash(oldInvite):null),...deletedRefs.map(ref=>cleanup(store,ref))]);
    return response(result,200,a==='logout'?cookie('',0):undefined);
   }
  }
  fail('Cloud is busy. Your local copy is preserved; try again.',503);
 }catch(e){if(!e.status)console.error('Account service unavailable',e?.name);return response({error:e.status?e.message:'Cloud connection unavailable. Try again.'},e.status||503)}
}
