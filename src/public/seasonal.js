(()=>{'use strict';
const validSeasons=new Set(['padrao','pascoa','dia_das_maes','dia_dos_namorados','dia_dos_pais','natal']);
const root=document.documentElement;
function setupCollapsibleNavigation(){
  const header=document.querySelector('.site-header');
  const toggle=document.getElementById('mobileMenuToggle');
  const nav=document.getElementById('header-navigation');
  if(!header||!toggle||!nav)return;
  const close=()=>{header.classList.remove('menu-open');toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-label','Abrir navegação');};
  toggle.addEventListener('click',()=>{const open=toggle.getAttribute('aria-expanded')!=='true';header.classList.toggle('menu-open',open);toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label',open?'Fechar navegação':'Abrir navegação');});
  nav.querySelectorAll('a').forEach(link=>link.addEventListener('click',close));
  document.addEventListener('click',event=>{if(!header.contains(event.target))close();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'){const wasOpen=toggle.getAttribute('aria-expanded')==='true';close();if(wasOpen)toggle.focus();}});
  window.addEventListener('resize',()=>{if(window.innerWidth>800)close();},{passive:true});
}
setupCollapsibleNavigation();
fetch('/api/storefront/season',{cache:'no-store'})
  .then(response=>response.ok?response.json():null)
  .then(data=>{const season=validSeasons.has(data?.season)?data.season:'padrao';root.dataset.season=season;})
  .catch(()=>{root.dataset.season='padrao';});
})();