/* PADEL 5IVE · Continuous Americano LAB v0.1
 * Pure dispatch scheduler. NO UI, NO storage, NO edits to production masters.
 * Fixed Partner = strict unique pair-v-pair cycle. Other Americano = precomputed
 * individual fixtures with live court-by-court release and conflict checks.
 */
(function(root){
 'use strict';
 const pairKey=(a,b)=>[Number(a),Number(b)].sort((x,y)=>x-y).join(':');
 const allMatches=s=>(s.rounds||[]).flatMap(r=>(r.matches||[]).filter(Boolean));
 const active=s=>allMatches(s).filter(m=>!m.confirmed&&!m.skipped);
 const usedIds=matches=>new Set(matches.flatMap(m=>[...m.teams.flat(),...(m.substitutions||[]).map(x=>x.toId).filter(Number.isInteger)]));
 const count=s=>{const ids=s.roster.map(p=>p.id),out=Object.fromEntries(ids.map(id=>[id,0]));
  for(const m of allMatches(s).filter(m=>m.confirmed))for(const id of m.teams.flat())if(id in out)out[id]++;
  return out;
 };
 const queued=s=>s.continuous?.queue||[];
 const freeCourts=s=>{
  const playing=new Set(active(s).map(m=>m.court));
  return Array.from({length:Math.min(s.courts,s.pendingCourts??s.courts)},(_,i)=>i+1).filter(x=>!playing.has(x));
 };
 function cycleQueue(s,fixed,precomputed){
  let queue=[];
  if(fixed){
   const ids=s.roster.map(x=>x.id);
   for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++)
    queue.push({teams:[[ids[i]],[ids[j]]],key:pairKey(ids[i],ids[j])});
  }else{
   if(!Array.isArray(precomputed)||!precomputed.length)throw Error('A certified complete precomputed cycle is required');
   queue=precomputed.flatMap(r=>(r.matches||[]).filter(Boolean).map(m=>({teams:m.teams.map(ids=>ids.slice()),key:String(m.id)})));
  }
  if(!queue.length)throw Error('The schedule has no fixtures');
  return queue;
 }
 function addParticipants(s,ids,plan){
  const c=s.continuous,entrants=new Set(ids);
  const counts=count(s);
  const offsets=c.joinedGamesOffset??={};
  const peers=s.roster.map(p=>p.id).filter(id=>!entrants.has(id)&&!s.sitout?.includes(id)&&s.arrival?.[id]!==false);
  const baseline=peers.length?Math.min(...peers.map(id=>counts[id]+(offsets[id]||0))):0;
  for(const id of entrants)offsets[id]=baseline;
  if(c.fixed){
   const roster=s.roster.map(p=>p.id);
   for(let i=0;i<roster.length;i++)for(let j=i+1;j<roster.length;j++){
    const a=roster[i],b=roster[j];
    if(entrants.has(a)||entrants.has(b))c.queue.push({teams:[[a],[b]],key:pairKey(a,b)});
   }
  }else{
   const revision=(c.rosterRevision||0)+1;
   c.rosterRevision=revision;
   c.queue=cycleQueue(s,false,plan).map((fixture,i)=>({...fixture,key:'JOIN'+revision+':'+i}));
  }
  c.total=c.scheduled+c.queue.length;
  dispatch(s);
 }
 function dispatchHistory(s){
  const offsets=s.continuous.joinedGamesOffset||{};
  const counts=count(s),sequence=allMatches(s);
  const last=Object.fromEntries(s.roster.map(p=>[p.id,-1]));
  for(let i=0;i<sequence.length;i++)for(const id of sequence[i].teams.flat())last[id]=i;
  for(const id of Object.keys(offsets))counts[id]=(counts[id]||0)+offsets[id];
  return {counts,last,sequence,offsets};
 }
 function create(s,precomputed){
  if(!String(s.mode||'').endsWith('-americano'))throw Error('Continuous is only available for Americano');
  if(!Array.isArray(s.roster)||s.roster.length<2)throw Error('Insufficient participants');
  const fixed=s.mode==='fp-americano';
  const queue=cycleQueue(s,fixed,precomputed);
  s.continuous={cycle:1,queue,total:queue.length,scheduled:0,paused:false,fixed,serial:0};
  s.rounds=[];s.currentRound=0;s.viewRound=0;
  dispatch(s);
  return s.continuous;
 }
 function dispatch(s){
  const c=s.continuous;
  if(!c)return 0;
  if(s.pendingCourts&&!active(s).some(m=>m.court>s.pendingCourts)){
   s.courts=s.pendingCourts;
   s.pendingCourts=null;
  }
  if(c.paused)return 0;
  let created=0;
  for(const court of freeCourts(s)){
   if(!c.queue.length)break;
   const running=usedIds(active(s));
   const {counts,sequence,last,offsets}=dispatchHistory(s);
   const candidates=[];
   for(let i=0;i<c.queue.length;i++){
    const f=c.queue[i],ids=f.teams.flat();
    if(ids.length!==new Set(ids).size)continue;
    if(ids.some(id=>running.has(id)||s.sitout?.includes(id)||s.arrival?.[id]===false))continue;
    const maxG=Math.max(...ids.map(id=>counts[id]||0));
    const minG=Math.min(...ids.map(id=>counts[id]||0));
    const recovery=ids.reduce((x,id)=>x+Math.max(0,sequence.length-1-(last[id]??-1)),0);
    const immediate=ids.filter(id=>last[id]===sequence.length-1).length;
    // Fairness first; always prefer least-used players and longer rest.
    const score=-(maxG*15000+minG*1800)-immediate*800+recovery*16-i*.025;
    const firstMatch=ids.filter(id=>Object.hasOwn(offsets,id)&&last[id]===-1).length;
    candidates.push({i,score,firstMatch});
   }
   if(!candidates.length)continue; // idle court is safer than a repeat/conflict
   candidates.sort((a,b)=>b.firstMatch-a.firstMatch||b.score-a.score||a.i-b.i);
   const selected=c.queue.splice(candidates[0].i,1)[0];
   const n=c.serial++;
   const m={id:'CONT'+c.cycle+'M'+(n+1),court,teams:selected.teams.map(x=>x.slice()),
    score:null,confirmed:false,cycle:c.cycle,fixtureKey:selected.key,dispatchIndex:n};
   const slots=Array(s.courts).fill(null);slots[court-1]=m;
   s.rounds.push({index:s.rounds.length,matches:slots,continuous:true});
   c.scheduled++;
   created++;
  }
  if(s.rounds.length){s.currentRound=s.rounds.length-1;s.viewRound=s.currentRound;}
  return created;
 }
 function preview(s,limit=5){
  const c=s.continuous;if(!c)return [];
  const busy=usedIds(active(s));
  const {counts,sequence,last,offsets}=dispatchHistory(s);
  return c.queue.map((fixture,index)=>{
   const ids=fixture.teams.flat();
   const valid=ids.length===new Set(ids).size&&!ids.some(id=>s.sitout?.includes(id)||s.arrival?.[id]===false);
   const ready=valid&&!ids.some(id=>busy.has(id));
   const maxG=Math.max(...ids.map(id=>counts[id]||0));
   const minG=Math.min(...ids.map(id=>counts[id]||0));
   const recovery=ids.reduce((sum,id)=>sum+Math.max(0,sequence.length-1-(last[id]??-1)),0);
   const immediate=ids.filter(id=>last[id]===sequence.length-1).length;
   const score=-(maxG*15000+minG*1800)-immediate*800+recovery*16-index*.025;
   const firstMatch=ids.filter(id=>Object.hasOwn(offsets,id)&&last[id]===-1).length;
   return {key:fixture.key,teams:fixture.teams.map(x=>x.slice()),ready,score,index,firstMatch};
  }).sort((a,b)=>Number(b.ready)-Number(a.ready)||b.firstMatch-a.firstMatch||b.score-a.score||a.index-b.index).slice(0,Math.max(0,limit));
 }
 function complete(s){
  const c=s.continuous;
  return Boolean(c&&c.queue.length===0&&active(s).length===0&&c.scheduled===c.total);
 }

 function returnActiveToQueue(s){
  const c=s.continuous,running=new Set(active(s));
  if(!running.size)return;
  const fixtures=[...running].map(m=>({
   key:m.fixtureKey,teams:(m.originalTeams||m.teams).map(team=>team.slice())
  }));
  c.queue.unshift(...fixtures);
  c.scheduled-=fixtures.length;
  s.rounds=s.rounds.map(r=>({...r,matches:r.matches.map(m=>running.has(m)?null:m)}))
   .filter(r=>r.matches.some(Boolean)).map((r,index)=>({...r,index}));
  s.currentRound=s.viewRound=Math.max(0,s.rounds.length-1);
 }

 // Preserves prior cycles and score history. Only the never-scored current
 // cycle may be reshuffled; its fixtures are retained, never regenerated.
 function reshuffleOpening(s,random=Math.random){
  const c=s.continuous;if(!c)throw Error('Continuous is not active');
  if(allMatches(s).some(m=>m.cycle===c.cycle&&m.confirmed))throw Error('Arrival & Reshuffle is locked after the first score in this cycle');
  const taken=allMatches(s).filter(m=>m.cycle===c.cycle);
  const currentQueue=c.queue.concat(taken.map(m=>({key:m.fixtureKey,teams:m.originalTeams?m.originalTeams.map(t=>t.slice()):m.teams.map(t=>t.slice())})));
  if(currentQueue.length!==c.total)throw Error('Current cycle fixture count mismatch');
  const existingKeys=new Set(currentQueue.map(f=>f.key));
  if(existingKeys.size!==c.total)throw Error('Opening fixtures are not unique');
  // Fisher–Yates preserves all opponents/partner fixtures but reshuffles the
  // opening and court allocation before anything is scored.
  for(let i=currentQueue.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[currentQueue[i],currentQueue[j]]=[currentQueue[j],currentQueue[i]];}
  s.rounds=s.rounds.filter(r=>!(r.matches||[]).some(m=>m?.cycle===c.cycle));
  s.rounds.forEach((r,i)=>r.index=i);
  c.queue=currentQueue;c.scheduled=0;c.serial=0;c.paused=false;
  dispatch(s);
  return active(s).length;
 }
 function nextCycle(s,plan){
  const c=s.continuous;
  if(!complete(s))throw Error('Complete every fixture in this cycle before starting another');
  if(!String(s.mode||'').endsWith('-americano'))throw Error('Next Cycle is only available for Americano');
  const queue=cycleQueue(s,c.fixed,plan);
  c.cycle++;c.queue=queue;c.total=queue.length;c.scheduled=0;c.paused=false;c.serial=0;c.rosterRevision=0;
  dispatch(s);return c.cycle;
 }
 function verify(s){
  if(!s.continuous)return {valid:false};
  const c=s.continuous,all=allMatches(s).filter(m=>m.cycle===c.cycle);
  const live=active(s);
  const unique=new Set(all.map(m=>m.fixtureKey));
  const courts=new Set(live.map(m=>m.court)),players=live.flatMap(m=>m.teams.flat());
  return {valid:unique.size===all.length&&courts.size===live.length&&new Set(players).size===players.length,
    total:c.total,scheduled:c.scheduled,remaining:c.queue.length,inProgress:live.length,completed:all.filter(m=>m.confirmed).length,
    cycle:c.cycle,paused:!!c.paused,fullCycleDone:complete(s)};
 }
 root.P5Continuous=Object.freeze({create,dispatch,preview,active,count,complete,returnActiveToQueue,nextCycle,addParticipants,reshuffleOpening,verify,pairKey,busyIds:s=>usedIds(active(s))});
})(typeof window!=='undefined'?window:globalThis);
