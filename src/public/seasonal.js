(()=>{'use strict';
const validSeasons=new Set(['padrao','pascoa','dia_das_maes','dia_dos_namorados','dia_dos_pais','natal']);
const root=document.documentElement;
fetch('/api/storefront/season',{cache:'no-store'})
  .then(response=>response.ok?response.json():null)
  .then(data=>{const season=validSeasons.has(data?.season)?data.season:'padrao';root.dataset.season=season;})
  .catch(()=>{root.dataset.season='padrao';});
})();