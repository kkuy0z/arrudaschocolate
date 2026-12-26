(()=>{'use strict';
const validSeasons=new Set(['padrao','pascoa','dia_dos_namorados','dia_das_maes','dia_dos_pais','dia_das_criancas','natal']);
const homeTitles={
  natal:"Natal da Arruda's Chocolates",
  dia_dos_namorados:"Dia dos Namorados na Arruda's Chocolates",
  dia_das_maes:"Dia das Mães na Arruda's Chocolates",
  dia_dos_pais:"Dia dos Pais na Arruda's Chocolates",
  dia_das_criancas:"Dia das Crianças na Arruda's Chocolates",
  pascoa:"Uma Páscoa feita de afeto."
};
const catalogTitles={
  natal:"Um sabor especial para celebrar o Natal.",
  dia_dos_namorados:"Um sabor especial para celebrar o Dia dos Namorados.",
  dia_das_maes:"Sabores feitos com carinho para celebrar quem sempre cuidou de você.",
  dia_dos_pais:"Um sabor especial para celebrar o Dia dos Pais.",
  dia_das_criancas:"Um sabor especial para celebrar o Dia das Crianças.",
  pascoa:"Sabores para uma Páscoa mais doce."
};
const root=document.documentElement;
  const seasonThemes={
    pascoa:'/pascoa-theme.css?v=20261226-seasonal-lazy-1',
    dia_dos_namorados:'/namorados-theme.css?v=20261226-seasonal-lazy-1',
    dia_das_maes:'/maes-theme.css?v=20261226-mothers-pastel-1',
    dia_dos_pais:'/pais-theme.css?v=20261226-fathers-blue-yellow-1'
  };

const seasonStorageKey='arruda:seasonal-theme:update';
let cachedSeason='padrao';
try{
  const cached=JSON.parse(localStorage.getItem(seasonStorageKey)||'null');
  if(validSeasons.has(cached?.season))cachedSeason=cached.season;
}catch(_error){}
const requestedSeasonEarly=(new URLSearchParams(window.location.search).get('season')||'').trim().replace(/-/g,'_');
if(validSeasons.has(requestedSeasonEarly))root.dataset.season=requestedSeasonEarly;
else root.dataset.season=cachedSeason;
const transitionStyle=document.createElement('style');
transitionStyle.id='arruda-season-transition';
transitionStyle.textContent=`
html{view-transition-name:root}
::view-transition-old(root){animation:none}
::view-transition-new(root){animation:arruda-season-fade .34s ease both}
html[data-season-transition="radial"]::view-transition-new(root){
 clip-path:circle(0 at var(--season-origin-x,50vw) var(--season-origin-y,50vh));
 animation:arruda-season-radial .72s cubic-bezier(.2,.72,.22,1) both
}
@keyframes arruda-season-radial{to{clip-path:circle(150vmax at var(--season-origin-x,50vw) var(--season-origin-y,50vh))}}
@keyframes arruda-season-fade{from{opacity:.82}to{opacity:1}}
@media(prefers-reduced-motion:reduce){
 ::view-transition-group(root),::view-transition-old(root),::view-transition-new(root){animation:none!important}
 html[data-season-transition="radial"]::view-transition-new(root){clip-path:none!important}
}
`;
(document.head||document.documentElement).appendChild(transitionStyle);

const requestedSeason=(new URLSearchParams(window.location.search).get('season')||'').trim().replace(/-/g,'_');
const hasPreview=validSeasons.has(requestedSeason);
function applySeason(value){
  const season=validSeasons.has(value)?value:'padrao';
  root.dataset.season=season;
  document.body?.removeAttribute('data-season');
  document.querySelectorAll('.admin-app>.sidebar[data-season],#app>.sidebar[data-season]').forEach(sidebar=>sidebar.removeAttribute('data-season'));
  document.querySelectorAll('link[data-season-theme]').forEach(link=>{
    if(link.dataset.seasonTheme!==season)link.remove();
  });
  if(seasonThemes[season]&&!document.querySelector('link[data-season-theme="'+season+'"]')){
    const theme=document.createElement('link');
    theme.rel='stylesheet';
    theme.href=seasonThemes[season];
    theme.dataset.seasonTheme=season;
    document.head.appendChild(theme);
  }
  const homeSubtitle=document.querySelector('#hero .hero-content h2');
  const homeDescription=document.querySelector('#hero .hero-content p');
  const menuBadge=document.querySelector('.editorial-hero .brand-badge');
  const menuKicker=document.querySelector('.editorial-hero .hero-kicker');
  const menuNote=document.querySelector('.editorial-hero .hero-note');
  if(homeSubtitle)homeSubtitle.textContent=season==='dia_das_maes'?'Celebre o amor de mãe com doces feitos à mão.':season==='dia_dos_pais'?'Celebre quem sempre esteve ao seu lado com doces feitos à mão.':season==='pascoa'?'Celebre a Páscoa com sabores feitos à mão.':season==='dia_das_criancas'?'Celebre a infância com doces, cores e alegria.':season==='dia_dos_namorados'?'Celebre o amor com chocolates feitos para compartilhar.':'Momentos especiais merecem doces especiais.';
  if(homeDescription)homeDescription.textContent=season==='dia_das_maes'?'Chocolates, doces e presentes artesanais para transformar carinho em momentos inesquecíveis.':season==='dia_dos_pais'?'Chocolates, doces e presentes artesanais para celebrar histórias, cuidado e presença.':season==='pascoa'?'Ovos de chocolate, doces artesanais e presentes preparados com carinho para deixar sua Páscoa ainda mais especial.':season==='dia_das_criancas'?'Chocolates, doces e pequenas surpresas para deixar o Dia das Crianças ainda mais divertido.':season==='dia_dos_namorados'?'Chocolates, doces e presentes artesanais para transformar pequenos gestos em lembranças especiais.':'Descubra nossa variedade de chocolates, bolos, doces e salgados preparados artesanalmente para adoçar seus melhores momentos.';
  if(menuBadge)menuBadge.textContent=season==='dia_das_maes'?"Edição especial Dia das Mães · Arruda's Chocolates":season==='dia_dos_pais'?"Edição especial Dia dos Pais · Arruda's Chocolates":season==='pascoa'?"Edição especial de Páscoa · Arruda's Chocolates":season==='dia_das_criancas'?"Edição especial Dia das Crianças · Arruda's Chocolates":season==='dia_dos_namorados'?"Edição Dia dos Namorados · Arruda's Chocolates":"Arruda's Chocolates · feito com carinho";
  if(menuKicker)menuKicker.textContent=season==='dia_das_maes'?'Um carinho em cada detalhe':season==='dia_dos_pais'?'Para celebrar quem inspira':season==='pascoa'?'Chocolate, carinho e renovação':season==='dia_das_criancas'?'Um mundo de cor e diversão':season==='dia_dos_namorados'?'Presentes que dizem muito':'Pequenos detalhes, grandes momentos';
  if(menuNote)menuNote.textContent=season==='dia_das_maes'?'Feito para quem é amor':season==='dia_dos_pais'?'Feito para celebrar bons momentos':season==='pascoa'?'Uma Páscoa feita à mão':season==='dia_das_criancas'?'Alegria em cada pedacinho':season==='dia_dos_namorados'?'Feito para compartilhar a dois':'Produção artesanal';
  const homeTitle=document.getElementById('home-title');
  if(homeTitle){
    if(!homeTitle.dataset.defaultHtml)homeTitle.dataset.defaultHtml=homeTitle.innerHTML;
    const defaultTitle=homeTitle.dataset.defaultTitle||"Feito com carinho. Pensado para surpreender.";
    if(season==='padrao')homeTitle.innerHTML=homeTitle.dataset.defaultHtml;
    else homeTitle.textContent=homeTitles[season]||defaultTitle;
  }
  syncSeasonalFall(season);
  const catalogTitle=document.getElementById('heroTitle');
  if(catalogTitle){
    if(!catalogTitle.dataset.defaultHtml)catalogTitle.dataset.defaultHtml=catalogTitle.innerHTML;
    if(season==='padrao')catalogTitle.innerHTML=catalogTitle.dataset.defaultHtml;
    else catalogTitle.textContent=catalogTitles[season]||catalogTitles.pascoa;
  }
}

const fallIcons={
  natal:'<svg viewBox="0 0 48 48" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M24 4v40M6.7 14l34.6 20M6.7 34 41.3 14M18 9l6 5 6-5M18 39l6-5 6 5M8 21l7-1 1-7M40 27l-7 1-1 7M8 27l7 1 1 7M40 21l-7-1-1-7"/></g></svg>',
  pascoa:'<svg viewBox="0 0 48 56" aria-hidden="true"><path d="M24 3C15 3 7 20 7 34c0 12 7 19 17 19s17-7 17-19C41 20 33 3 24 3Z" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-width="2"/><path d="M11 24c8 5 18 5 26 0M9 34c10-5 20-5 30 0" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="17" cy="14" r="1.8" fill="currentColor"/><circle cx="30" cy="17" r="1.8" fill="currentColor"/></svg>',
  dia_dos_namorados:'<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 42 6.8 25.4C-3 14.8 11.4 1.2 22 11l2 2 2-2C36.6 1.2 51 14.8 41.2 25.4Z" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg>',
  dia_das_maes:'<svg viewBox="0 0 48 56" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M24 28c-9-5-12-14-5-19 5-4 9 1 5 7 0-8 8-11 12-5 4 7-2 14-12 17Z" fill="currentColor" fill-opacity=".18"/><path d="M24 28c-10-5-18 1-14 8 3 5 10 2 14-8Zm0 0c8-9 18-5 16 3-2 7-11 7-16-3Z" fill="currentColor" fill-opacity=".22"/><path d="M24 28v24m0-9c-7-8-13-4-12 1 4 4 8 3 12-1Zm0-5c7-8 13-4 12 1-4 4-8 3-12-1Z"/></g></svg>',
  dia_dos_pais:'<svg viewBox="0 0 48 56" aria-hidden="true"><path d="m13 5 11 8L35 5l-4 16-7 6-7-6Z" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="m17 21 7 6 7-6 3 27-10 5-10-5Z" fill="currentColor" fill-opacity=".25" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="m19 32 5 4 5-4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  dia_das_criancas:['<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="17" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-width="2.4"/><path d="M8 24h32M24 7v34M12 12l24 24M36 12 12 36" stroke="currentColor" stroke-width="1.6"/></svg>','<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M10 18h28l4 13H6l4-13Z" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M15 18 19 9h10l4 9" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="15" cy="34" r="4" fill="currentColor"/><circle cx="34" cy="34" r="4" fill="currentColor"/></svg>','<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="15" cy="15" r="7" fill="currentColor" fill-opacity=".24" stroke="currentColor" stroke-width="2"/><circle cx="33" cy="15" r="7" fill="currentColor" fill-opacity=".24" stroke="currentColor" stroke-width="2"/><path d="M8 25c0-8 32-8 32 0v9c0 7-32 7-32 0Z" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="2"/><circle cx="18" cy="29" r="1.5" fill="currentColor"/><circle cx="30" cy="29" r="1.5" fill="currentColor"/><path d="M20 35q4 3 8 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>','<svg viewBox="0 0 48 48" aria-hidden="true"><path d="m24 4 19 17-19 18L5 21 24 4Z" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-width="2.2"/><path d="M24 4v35m-19-18h38M24 39l-5 5m5-5 5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>','<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="8" y="14" width="32" height="29" rx="3" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-width="2.2"/><path d="M8 24h32M23 14v29" stroke="currentColor" stroke-width="2"/><path d="M24 14c-11 0-10-10-3-8 4 1 3 8 3 8Zm0 0c11 0 10-10 3-8-4 1-3 8-3 8Z" fill="currentColor" fill-opacity=".3" stroke="currentColor" stroke-width="1.7"/></svg>','<svg viewBox="0 0 48 48" aria-hidden="true"><path d="m5 22 38-8-13 29-6-14-19-7Z" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="m24 29 4 5-3 4 5 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>','<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M5 25h38l-7-8H15l-5 8Z" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="m22 25 2-14 5 14m-7 0-8 8m15-8 8 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="24" cy="34" r="3" fill="currentColor"/></svg>','<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="7" y="24" width="13" height="17" rx="2" fill="currentColor" fill-opacity=".24" stroke="currentColor" stroke-width="2"/><rect x="21" y="15" width="12" height="26" rx="2" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-width="2"/><rect x="34" y="28" width="8" height="13" rx="2" fill="currentColor" fill-opacity=".24" stroke="currentColor" stroke-width="2"/></svg>']
};
const fallPositions=[
 [3,16,0,25],[9,19,2.4,22],[15,17,5.2,30],[21,21,1.1,20],
 [27,16,7.1,26],[33,20,3.5,23],[39,18,8.4,29],[45,22,4.7,21],
 [51,16,1.8,27],[57,20,6.3,22],[63,18,3.1,30],[69,22,8.8,20],
 [75,16,5.5,25],[81,20,2.9,22],[87,18,9.5,28],[93,22,7.6,23],
 [6,23,10.5,19],[18,24,12,24],[30,23,11,18],[42,24,13,25],
 [54,23,10,20],[66,24,12.5,26],[78,23,11.5,19],[90,24,13.5,24],
 [12,25,15,21],[36,25,16,24],[60,25,14.5,20],[84,25,16.5,26]
];
function syncSeasonalFall(season){
  const hero=document.querySelector('body > #hero');
  if(!hero)return;
  let layer=document.getElementById('seasonal-fall');
  if(season==='padrao'||!fallIcons[season]){
    if(layer)layer.remove();
    return;
  }
  if(!layer){
    layer=document.createElement('div');
    layer.id='seasonal-fall';
    layer.setAttribute('aria-hidden','true');
    hero.prepend(layer);
  }
  layer.dataset.season=season;
  if(layer.dataset.built===season)return;
  layer.replaceChildren();
  fallPositions.forEach((item,index)=>{
    const [left,duration,delay,size]=item;
    const particle=document.createElement('span');
    particle.className='seasonal-fall-item';
    particle.style.left=left+'%';
    particle.style.width=size+'px';
    particle.style.animationDuration=duration+'s';
    particle.style.animationDelay=(-delay)+'s';
    particle.style.setProperty('--fall-drift',((index%2?1:-1)*(12+(index%5)*8))+'px');
    particle.style.animationDelay=(-delay)+'s';
    const seasonalIcon=fallIcons[season];
    particle.innerHTML=Array.isArray(seasonalIcon)?seasonalIcon[index%seasonalIcon.length]:seasonalIcon;
    if(season==='dia_das_criancas')particle.style.color=['#2878B8','#F06C9B','#F0C541','#3E9B72','#FFFFFF','#F28B35','#8B72C9','#42A6A0'][index%8];
    layer.appendChild(particle);
  });
  layer.dataset.built=season;
}

let activeSeasonTransition=null;
function clearSeasonTransition(){
  delete root.dataset.seasonTransition;
  root.style.removeProperty('--season-origin-x');
  root.style.removeProperty('--season-origin-y');
}
function transitionSeason(value,point=null){
  const season=validSeasons.has(value)?value:'padrao';
  if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches||root.dataset.season===season){applySeason(season);return;}
  const hasPoint=point&&Number.isFinite(point.x)&&Number.isFinite(point.y);
  if(typeof document.startViewTransition!=='function'||document.visibilityState!=='visible'||activeSeasonTransition){
    applySeason(season);
    return;
  }
  root.dataset.seasonTransition=hasPoint?'radial':'fade';
  if(hasPoint){
    root.style.setProperty('--season-origin-x',Math.max(0,point.x)+'px');
    root.style.setProperty('--season-origin-y',Math.max(0,point.y)+'px');
  }else{
    root.style.removeProperty('--season-origin-x');
    root.style.removeProperty('--season-origin-y');
  }
  let transition;
  try{
    transition=document.startViewTransition(()=>applySeason(season));
    activeSeasonTransition=transition;
  }catch(_error){
    applySeason(season);
    clearSeasonTransition();
    activeSeasonTransition=null;
    return;
  }
  // Both promises are observed: navigation/OAuth can abort a transition when the
  // document becomes hidden, and that abort must never become an unhandled rejection.
  Promise.resolve(transition.updateCallbackDone).catch(()=>{});
  Promise.resolve(transition.finished).catch(()=>{}).then(()=>{
    if(activeSeasonTransition===transition)activeSeasonTransition=null;
    clearSeasonTransition();
  });
}
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='hidden'&&activeSeasonTransition){
    Promise.resolve(activeSeasonTransition.finished).catch(()=>{}).then(()=>{
      if(activeSeasonTransition){activeSeasonTransition=null;clearSeasonTransition();}
    });
  }
});
function scheduleSeason(value){
  const apply=()=>applySeason(value);
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',apply,{once:true});
  else apply();
}
const channelName='arruda-seasonal-theme';
const storageKey=seasonStorageKey;
let channel=null,lastAppliedVersion=0,refreshInFlight=false,refreshController=null,seasonRefreshTimer=null;
function openSeasonChannel(){
  if(channel||!('BroadcastChannel' in window))return;
  try{channel=new BroadcastChannel(channelName);channel.addEventListener('message',event=>applyRemote(event.data));}catch(_error){channel=null;}
}
function stopSeasonWork(){
  if(seasonRefreshTimer){window.clearInterval(seasonRefreshTimer);seasonRefreshTimer=null;}
  if(refreshController){refreshController.abort();refreshController=null;}
  refreshInFlight=false;
  if(channel){try{channel.close();}catch(_error){}channel=null;}
  if(activeSeasonTransition){try{activeSeasonTransition.skipTransition?.();}catch(_error){}activeSeasonTransition=null;clearSeasonTransition();}
}
function startSeasonWork(){
  if(document.visibilityState==='hidden')return;
  openSeasonChannel();
  if(!hasPreview){refreshSeason();if(!seasonRefreshTimer)seasonRefreshTimer=window.setInterval(()=>{if(document.visibilityState==='visible')refreshSeason();},25000);}
}
openSeasonChannel();
function applyRemote(payload){
  if(hasPreview||!payload||!validSeasons.has(payload.season))return;
  const version=Number(payload.version||payload.timestamp||0);
  if(version&&version<=lastAppliedVersion)return;
  if(version)lastAppliedVersion=version;
  transitionSeason(payload.season,null);
}
async function refreshSeason(){
  if(hasPreview||refreshInFlight||document.visibilityState==='hidden')return null;
  refreshInFlight=true;
  const controller=new AbortController();
  refreshController=controller;
  try{
    const response=await fetch('/api/storefront/season',{cache:'no-store',credentials:'same-origin',signal:controller.signal,headers:{'Cache-Control':'no-cache'}});
    if(!response.ok)throw new Error('Não foi possível consultar o tema ativo.');
    const data=await response.json();
    if(!validSeasons.has(data?.season))throw new Error('A API retornou um tema sazonal inválido.');
    transitionSeason(data.season,null);
    cachedSeason=data.season;
    try{localStorage.setItem(storageKey,JSON.stringify({version:Date.now(),timestamp:Date.now(),season:data.season}));}catch(_error){}
    return data;
  }catch(_error){return null;}
  finally{if(refreshController===controller){refreshInFlight=false;refreshController=null;}}
}
function publishSeason(value,point=null){
  if(!validSeasons.has(value))throw new Error('Tema sazonal inválido para sincronização.');
  const payload={version:Date.now(),timestamp:Date.now(),season:value};
  if(!hasPreview)transitionSeason(value,point);
  try{channel?.postMessage(payload);}catch(_error){}
  try{localStorage.setItem(storageKey,JSON.stringify(payload));}catch(_error){}
  return payload;
}
window.addEventListener('storage',event=>{
  if(event.key!==storageKey||!event.newValue)return;
  try{applyRemote(JSON.parse(event.newValue));}catch(_error){}
});
window.addEventListener('focus',()=>{if(document.visibilityState!=='hidden')refreshSeason();});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')stopSeasonWork();else startSeasonWork();});
window.addEventListener('pagehide',stopSeasonWork);
window.addEventListener('pageshow',startSeasonWork);
window.ArrudaSeasonal={apply:value=>{if(!hasPreview&&validSeasons.has(value))transitionSeason(value,null);},refresh:refreshSeason,publish:publishSeason,isPreview:hasPreview};
root.dataset.season=hasPreview?requestedSeason:cachedSeason;
if(hasPreview)scheduleSeason(requestedSeason);
else if(seasonThemes[root.dataset.season])applySeason(root.dataset.season);
else startSeasonWork();
})();