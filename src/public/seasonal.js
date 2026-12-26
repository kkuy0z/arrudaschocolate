(()=>{'use strict';
const validSeasons=new Set(['padrao','pascoa','dia_dos_namorados','dia_das_maes','dia_dos_pais','dia_das_criancas','natal']);
const homeTitles={
  natal:"Natal da Arruda's Chocolates",
  dia_dos_namorados:"Dia dos Namorados na Arruda's Chocolates",
  dia_das_maes:"Dia das Mães na Arruda's Chocolates",
  dia_dos_pais:"Dia dos Pais na Arruda's Chocolates",
  dia_das_criancas:"Dia das Crianças na Arruda's Chocolates",
  pascoa:"Páscoa na Arruda's Chocolates"
};
const catalogTitles={
  natal:"Um sabor especial para celebrar o Natal.",
  dia_dos_namorados:"Um sabor especial para celebrar o Dia dos Namorados.",
  dia_das_maes:"Um sabor especial para celebrar o Dia das Mães.",
  dia_dos_pais:"Um sabor especial para celebrar o Dia dos Pais.",
  dia_das_criancas:"Um sabor especial para celebrar o Dia das Crianças.",
  pascoa:"Um sabor especial para celebrar a Páscoa."
};
const root=document.documentElement;
const requestedSeason=new URLSearchParams(window.location.search).get('season');
const hasPreview=validSeasons.has(requestedSeason);
function applySeason(value){
  const season=validSeasons.has(value)?value:'padrao';
  root.dataset.season=season;
  const homeTitle=document.getElementById('home-title');
  if(homeTitle){
    const defaultTitle=homeTitle.dataset.defaultTitle||"Feito com carinho. Pensado para surpreender.";
    homeTitle.textContent=homeTitles[season]||defaultTitle;
  }
  const catalogTitle=document.getElementById('heroTitle');
  if(catalogTitle){
    if(!catalogTitle.dataset.defaultHtml)catalogTitle.dataset.defaultHtml=catalogTitle.innerHTML;
    if(season==='padrao')catalogTitle.innerHTML=catalogTitle.dataset.defaultHtml;
    else catalogTitle.textContent=catalogTitles[season]||catalogTitles.pascoa;
  }
}
function applyTitles(){
  if(hasPreview)applySeason(requestedSeason);
}
if(hasPreview)root.dataset.season=requestedSeason;
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',applyTitles,{once:true});
else applyTitles();
if(!hasPreview){
  fetch('/api/storefront/season',{cache:'no-store'})
    .then(response=>response.ok?response.json():null)
    .then(data=>applySeason(data?.season))
    .catch(()=>applySeason('padrao'));
}
})();