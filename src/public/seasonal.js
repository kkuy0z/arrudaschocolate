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
const requestedSeason=(new URLSearchParams(window.location.search).get('season')||'').trim().replace(/-/g,'_');
const hasPreview=validSeasons.has(requestedSeason);
function applySeason(value){
  const season=validSeasons.has(value)?value:'padrao';
  root.dataset.season=season;
  if(season==='dia_das_maes'&&!document.querySelector('link[data-season-theme="dia_das_maes"]')){
    const theme=document.createElement('link');theme.rel='stylesheet';theme.href='/maes-theme.css?v=20261226-fathers-blue-yellow-1';theme.dataset.seasonTheme='dia_das_maes';document.head.appendChild(theme);
  }
  if(season==='dia_dos_pais'&&!document.querySelector('link[data-season-theme="dia_dos_pais"]')){
    const theme=document.createElement('link');theme.rel='stylesheet';theme.href='/pais-theme.css?v=20261226-fathers-blue-yellow-1';theme.dataset.seasonTheme='dia_dos_pais';document.head.appendChild(theme);
  }
  const homeSubtitle=document.querySelector('#hero .hero-content h2');
  const homeDescription=document.querySelector('#hero .hero-content p');
  const menuBadge=document.querySelector('.editorial-hero .brand-badge');
  const menuKicker=document.querySelector('.editorial-hero .hero-kicker');
  const menuNote=document.querySelector('.editorial-hero .hero-note');
  if(homeSubtitle)homeSubtitle.textContent=season==='dia_das_maes'?'Celebre o amor de mãe com doces feitos à mão.':season==='dia_dos_pais'?'Celebre quem sempre esteve ao seu lado com doces feitos à mão.':season==='pascoa'?'Celebre a Páscoa com sabores feitos à mão.':season==='dia_dos_namorados'?'Celebre o amor com chocolates feitos para compartilhar.':'Momentos especiais merecem doces especiais.';
  if(homeDescription)homeDescription.textContent=season==='dia_das_maes'?'Chocolates, doces e presentes artesanais para transformar carinho em momentos inesquecíveis.':season==='dia_dos_pais'?'Chocolates, doces e presentes artesanais para celebrar histórias, cuidado e presença.':season==='pascoa'?'Ovos de chocolate, doces artesanais e presentes preparados com carinho para deixar sua Páscoa ainda mais especial.':season==='dia_dos_namorados'?'Chocolates, doces e presentes artesanais para transformar pequenos gestos em lembranças especiais.':'Descubra nossa variedade de chocolates, bolos, doces e salgados preparados artesanalmente para adoçar seus melhores momentos.';
  if(menuBadge)menuBadge.textContent=season==='dia_das_maes'?"Edição especial Dia das Mães · Arruda's Chocolates":season==='dia_dos_pais'?"Edição especial Dia dos Pais · Arruda's Chocolates":season==='pascoa'?"Edição especial de Páscoa · Arruda's Chocolates":season==='dia_dos_namorados'?"Edição Dia dos Namorados · Arruda's Chocolates":"Arruda's Chocolates · feito com carinho";
  if(menuKicker)menuKicker.textContent=season==='dia_das_maes'?'Um carinho em cada detalhe':season==='dia_dos_pais'?'Para celebrar quem inspira':season==='pascoa'?'Chocolate, carinho e renovação':season==='dia_dos_namorados'?'Presentes que dizem muito':'Pequenos detalhes, grandes momentos';
  if(menuNote)menuNote.textContent=season==='dia_das_maes'?'Feito para quem é amor':season==='dia_dos_pais'?'Feito para celebrar bons momentos':season==='pascoa'?'Uma Páscoa feita à mão':season==='dia_dos_namorados'?'Feito para compartilhar a dois':'Produção artesanal';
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