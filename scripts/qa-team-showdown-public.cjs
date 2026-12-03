/* PADEL 5IVE Team Showdown v0.9.7 · native public results/PDF regression.
 * Offline only; no live publication or credential use. Frozen engine unchanged.
 */
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
const page=read('public/modes/club-match/v097/index.html');
const legacy=read('public/modes/club-match/index.html');
const share=read('netlify/functions/showdown-share.mjs'),sw=read('public/sw.js'),api=read('netlify/functions/results.mjs');
const must=(src,fragment)=>assert(src.includes(fragment),'Missing public/print marker '+fragment);
const occurrences=(src,term)=>src.split(term).length-1;
assert.equal(occurrences(page,"new URL('/ts/'+encodeURIComponent("),2,'Both new links must use the native viewer');
assert(!page.includes("(individualActive()?'/i/':'/r/')"),'v0.9.7 must not publish legacy /r/ pages');
for(const m of ['property="og:site_name" content="PADEL 5IVE"',
 'property="og:title" content="PADEL 5IVE · Team Showdown"',
 'property="og:image" content="https://padel5ive.netlify.app/og-cover.jpg"',
 'property="og:image:width" content="1200"',
 'property="og:image:height" content="630"',
 'name="robots" content="noindex,nofollow,noarchive"'])must(page,m);

for(const marker of ["function shareResults(){","fetch('/api/results',{method:'POST'","'X-Padel-Pin':pin",
 "if(!state.finalized||!['champion','stage1-champion'].includes(E.verdict(state).status))",
 "async function loadPublic(){const m=location.pathname.match(/^\\/(?:r|i|ts)\\/",
 "viewOnly=true;document.body.classList.add('sd-public-only')",
 "fetch('/api/results?id='+encodeURIComponent(m[1])",
 "if(d.schema!=='padel5ive-team-showdown-results-v1')",
 "if(!E.validateSavedState(imported))","state=E.migrateLegacySchedule(imported)"])must(page,marker);
assert(!legacy.includes("new URL('/ts/'+encodeURIComponent("),'Older master must keep historical share URLs');
for(const route of ['/r/*','/i/*','/ts/*','/social/showdown/*'])must(share,"'"+route+"'");
for(const m of ["'/ts/'",'p5-pwa-setup-prewarm-v588-1'])must(sw,m);
for(const m of ["'X-Robots-Tag': 'noindex, nofollow'", "'Cache-Control': 'public, max-age=0, must-revalidate'"])must(share,m);
for(const m of ["getStore('team-showdown-results-v1')","if(!goodPin(request.headers.get('X-Padel-Pin')",
 "if(!/^[a-zA-Z0-9_-]{6,32}$/.test(id))","if(!data||data.schema!=='padel5ive-team-showdown-results-v1'"])must(api,m);
for(const m of ['@page {size:A4 landscape;margin:10mm}',
 "if(typeof window.P5DirectPDF==='undefined'){throw Error('Classic master PDF renderer is unavailable');}",
 "P5DirectPDF.exportShowdown(showdownReportData())",
 'function showdownReportData()','function printReport()','window.print()'])must(page,m);
const a=page.indexOf('async function loadPublic(){'),b=page.indexOf('\nlet pendingDuelReview=',a);
assert(a>0&&b>a&&b-a<5000,'Native public reader extraction failed');
const loader=page.slice(a,b);

async function checkSocialPreviews(){
 const {createShowdownShareHandler}=await import('../netlify/functions/showdown-share.mjs');
 for(const [route,format] of [['r','classic'],['ts','classic'],['ts','multi'],['ts','individual'],['i','individual']]){
  const engine=require(route==='r'?'../public/assets/p5-showdown-engine.js':'../public/v097/showdown-engine.js');
  const state=engine.newState(),n=4;
  Object.assign(state.setup,{competitionFormat:format,pairs:n,courts:2,format:'total5',
   sessionName:'Friday <Final> & Friends',date:'2026-12-03',clubs:{A:'North & Co.',B:'South Club'},divisionCounts:{men:2,women:2,mixed:0},
   individualDivision:'single',individualCounts:{single:n}});
  for(const side of ['A','B']){
   state.roster[side]=engine.roster(n,side);
   state.roster[side].forEach((pair,i)=>{
    if(format==='individual')pair.players=pair.players.slice(0,1);
    pair.players.forEach((player,j)=>{player.name=side+i+j;});
   });
  }
  engine.createMatches(state);
  const pending={...state,schema:'padel5ive-team-showdown-results-v1'};
  const raw=JSON.parse(JSON.stringify(pending));
  for(let m=engine.liveCourts(raw)[0];m;m=engine.liveCourts(raw)[0])engine.assignCourtResult(raw,m.id,2,3);
  Object.assign(raw,{stage:'finished',finalized:true});
  if(route==='r')delete raw.finalized;
  assert.equal(engine.verdict(raw).champion,'B');
  const id='Aa123456',url='https://padel5ive.test/'+route+'/'+id;
  const handler=createShowdownShareHandler(async key=>key===id?raw:null);
  const result=await handler(new Request(url));
  assert.equal(result.status,200);
  const html=await result.text();
  assert.match(html,/property="og:title" content="Friday &lt;Final&gt; &amp; Friends · Official Results"/);
  assert.match(html,/property="og:description" content="North &amp; Co\. vs South Club · 3 Desember 2026"/);
  assert.doesNotMatch(html.split('</head>')[0],/Champion:/);
  assert.equal(occurrences(html,'property="og:image"'),1);
  assert(html.includes(route==='r'?'/assets/p5-showdown-engine.js':'/v097/showdown-engine.js'));
  const imageUrl=html.match(/property="og:image" content="([^"]+)"/)[1];
  const image=await handler(new Request(imageUrl));
  assert.equal(image.status,200);
  assert.equal(image.headers.get('Content-Type'),'image/jpeg');
  const bytes=Buffer.from(await image.arrayBuffer());
  const {width,height}=require('jpeg-js').decode(bytes);
  assert.deepEqual([width,height],[1200,630]);
  assert.equal((await handler(new Request(imageUrl.replace(id,'Missing99')))).status,404);
  const unfinished=createShowdownShareHandler(async()=>pending);
  assert.match(await (await unfinished(new Request(url))).text(),/p5-team-showdown-official-results\.jpg/);
  assert.equal((await unfinished(new Request(imageUrl))).status,404);
 }
 console.log('PASS Team Showdown social previews: shared event, matchup and event date across all formats');
}

(async()=>{
 await checkSocialPreviews();
 for(const format of ['classic','multi','individual']){
  const id='A7b9Qz_5';
  const record={schema:'padel5ive-team-showdown-results-v1',
   setup:{competitionFormat:format,sessionName:'QA Only'},roster:{A:[],B:[]},schedule:[],stage:'finished',finalized:true};
  let url='',renders=0,checks=0,localReads=0;
  const context={viewOnly:false,location:{pathname:'/ts/'+id},state:{secret:'private-local-session'},
   document:{body:{classList:{add:s=>assert.equal(s,'sd-public-only')}}},
   app:{innerHTML:'OLD LOCAL DISPLAY'},
   fetch:async(u,opts)=>{url=u;assert.equal(opts.cache,'no-store');return{ok:true,json:async()=>record}},
   E:{newState:()=>({stage:'setup'}),validateSavedState:s=>{checks++;return s.setup.competitionFormat===format},
    migrateLegacySchedule:s=>s,ensureSitOut:()=>{}},
   render:()=>renders++,esc:s=>String(s).replace(/</g,'&lt;'),
   localStorage:{getItem:()=>{localReads++;throw Error('Public viewer cannot access private storage')}}};
  vm.runInNewContext(loader+'\nthis.load=loadPublic;',context,{filename:'v097-public-loader.js'});
  await context.load();
  assert.equal(url,'/api/results?id='+id);
  assert.equal(context.viewOnly,true);
  assert.equal(context.state.setup.competitionFormat,format);
  assert.equal(context.state.secret,undefined,'Public result must replace local session state');
  assert.equal(localReads,0);assert.equal(checks,1);assert.equal(renders,1);
 }
 const invalid={viewOnly:false,location:{pathname:'/ts/INVALID%20ID'},
  fetch:()=>{throw Error('Invalid ID must not fetch')},document:{body:{classList:{add(){}}}},app:{},E:{},render(){}};
 vm.runInNewContext(loader+'\nthis.load=loadPublic;',invalid);
 await invalid.load();assert.equal(invalid.viewOnly,false);
 console.log('PASS native Team Showdown v0.9.7: three public formats, signed publish/GET routes, legacy preservation, A4 Landscape print/PDF');
})().catch(error=>{console.error(error);process.exitCode=1});

// Route parity and renderer identity are independently checked against Classic master.
require('./qa-team-showdown-v097-report-parity.cjs');
