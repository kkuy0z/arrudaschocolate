(()=>{'use strict';
const validSeasons=new Set(['padrao','pascoa','dia_das_maes','dia_dos_namorados','dia_dos_pais','dia_das_criancas','natal']);
const titles={
  natal:"Natal da Arruda's Chocolates",
  dia_dos_namorados:"Dia dos Namorados na Arruda's Chocolates",
  dia_das_maes:"Dia das Mães na Arruda's Chocolates",
  dia_dos_pais:"Dia dos Pais na Arruda's Chocolates",
  dia_das_criancas:"Dia das Crianças na Arruda's Chocolates",
  pascoa:"Páscoa na Arruda's Chocolates"
};
const root=document.documentElement;
const homeTitle=document.getElementById('home-title');
const defaultTitle=homeTitle?.dataset.defaultTitle||"Feito com carinho. Pensado para surpreender.";
function applySeason(value){
  const season=validSeasons.has(value)?value:'padrao';
  root.dataset.season=season;
  if(homeTitle)homeTitle.textContent=titles[season]||defaultTitle;
}
fetch('/api/storefront/season',{cache:'no-store'})
  .then(response=>response.ok?response.json():null)
  .then(data=>applySeason(data?.season))
  .catch(()=>applySeason('padrao'));
})();