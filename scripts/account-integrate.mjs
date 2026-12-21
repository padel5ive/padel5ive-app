// Run from the private preview after the complete PADEL 5IVE build.
// Only storage and preview adapters are appended. Tournament algorithms stay in the upstream build.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const root=process.argv[2]||'public';
if(!root)throw Error('Specify the built public folder.');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const write=(p,data)=>fs.writeFileSync(path.join('public',p),data);
const once=(s,old,nu)=>{assert(s.includes(old),old.slice(0,72));return s.replace(old,()=>nu)};
for(const page of ['index.html','modes/unified/index.html','modes/club-match/index.html','modes/club-match/v097/index.html']){
 const home=page==='index.html';
 let h=read(page);
 if(home){
  h=once(h,"const prior=which==='club'?activeV097():activeUnified();","const prior=window.P5Account.profile?null:(which==='club'?activeV097():activeUnified());");
 
  h=h.replace(/src="\/phase57\/home-session-history\.js(?:\?[^"]*)?"/,'src="/phase57/home-session-history.js?v=2"');
  const logo=h.match(/<img class="wordmark" src="data:image\/png;base64,([^"]+)/)[1];
  write('account/wordmark.png',Buffer.from(logo,'base64'));
 }else{
  h=h.replaceAll('localStorage.','window.P5Account.disk.');
  h=h.replace("case 'new-tournament':modal(","case 'new-tournament':if(window.P5Account.managed){location.assign('/#setup');return;}modal(");
  h=h.replace("case 'new':confirmAction(","case 'new':if(window.P5Account.managed){location.assign('/#setup');return;}confirmAction(");
  // Reset in-memory render state on remote revisions without changing the draw.
  if(page.includes('unified')){
   h=once(h,'function init(){load();p54IntegrationBoot();attach();render();}',"function init(){load();p54IntegrationBoot();attach();render();window.addEventListener('p5-remote',()=>{undo=[];redo=[];confirmAction=null;load();render()})}");
  }else{
   h=once(h,'function save(){if(viewOnly)return;', "window.addEventListener('p5-remote',()=>{state=load();shareId=state.publicShareId||null;render()});\nfunction save(){if(viewOnly)return;");
  }
 }
 h=once(h,'<head>','<head><script src="/account/core.js?v=2"></script>');
 h=once(h,'</head>','<link rel="stylesheet" href="/account/account.css?v=2"><script defer src="/account/'+(home?'home':'match')+'.js?v=2"></script></head>');
 // Keep production PWA registration untouched.

 write(page,h);

}
for(const file of ['phase58/cloud-dashboard.js','v097/cloud-dashboard.js']){
 let s=once(read(file),"(()=>{'use strict';","(()=>{'use strict';if(window.P5Account.managed)return;");

 write(file,s);
}
write('phase5814/view-only-v5814.js',read('phase5814/view-only-v5814.js').replaceAll('localStorage.getItem','window.P5Account.disk.getItem'));
// The master predates the separate score and substitution controls. Preserve
// their visible text as disabled controls for viewers, including registration.
let viewer=fs.readFileSync('public/phase5814/view-only-v5814.js','utf8');
const browsing="'continuous-history-toggle','continuous-history-round','continuous-history-cycle','continuous-history-latest',";
viewer=viewer.replace("unified:new Set(['round',","unified:new Set(["+browsing+"'round',");
viewer=once(viewer,'const action=button.dataset[attr];',`if(window.P5Account.managed&&button.matches('.p5-match-names button,.p5-score-tap,#app .p5sm-open-score,[data-act="edit-session-name"],[data-act="edit-match-format"]')){
    if(!button.disabled){button.disabled=true;button.dataset.p5Passive='yes'}
    showControl(button);continue;
   }
   const action=button.dataset[attr];`);
viewer=once(viewer,"if(field.closest('.p5814-view-menu, #p58-cloud-host'))continue;",`if(field.closest('.p5814-view-menu, #p58-cloud-host'))continue;
   if(window.P5Account.managed&&field.matches('[data-person],[data-slot],[data-field],[data-player],[data-register],[data-pair],input[type=text],input:not([type])')){
    if(!field.disabled){field.disabled=true;field.dataset.p5Passive='yes'}
    showControl(field);continue;
   }`);
viewer=once(viewer,'function restore(){',`function restore(){
 $$('[data-p5-passive]').forEach(el=>{el.disabled=false;delete el.dataset.p5Passive});`);
viewer=viewer.replace('(?:Tap to Score|Edit)','(?:Tap to Score|Tap score or player name|Edit score|Edit)');
viewer=once(viewer,'const head=$(\'#app .rounds-drawer-head\');',`for(const hint of $$('#app .p5sm-card .scorehint')){
   replaceText(hint,(changed.get(hint)||hint.textContent).replace(/\\s*·\\s*Tap to Score\\s*$/i,''));
  }
  const head=$('#app .rounds-drawer-head');`);
viewer=viewer.replace("const desired=cloud?.waiting?", "const desired=window.P5Account.watching?'Viewer details':cloud?.waiting?");
write('phase5814/view-only-v5814.js',viewer);
write('pwa/header-compact-v5605.js',read('pwa/header-compact-v5605.js').replace("const enhance = () => {","const enhance = () => { if(window.P5Account?.managed)return;"));
let sw=read('sw.js');
sw=sw.replace(/const VERSION = '[^']+';/,"const VERSION = 'p5-pwa-account-v2';")
 .replace("'/phase57/home-session-history.js'","'/phase57/home-session-history.js?v=2'")
 .replace("  '/pwa/icons/apple-touch-icon.png'","  '/account/core.js?v=2', '/account/home.js?v=2', '/account/match.js?v=2', '/account/account.css?v=2',\n  '/pwa/icons/apple-touch-icon.png'")
 .replace("'/modes/club-match/', '/modes/club-match/index.html'","'/modes/club-match/', '/modes/club-match/index.html', '/modes/club-match/v097/', '/modes/club-match/v097/index.html'")
 .replace("asset.startsWith('/assets/') || asset.startsWith('/pwa/')","asset.startsWith('/assets/') || asset.startsWith('/account/') || asset.startsWith('/pwa/')")
 .replace("networkFirst(req, asset, CACHE_ASSETS, false)","networkFirst(req, asset+url.search, CACHE_ASSETS, false)");
write('sw.js',sw);
console.log('PASS account adapters and versioned PWA cache (legacy storage untouched)');
