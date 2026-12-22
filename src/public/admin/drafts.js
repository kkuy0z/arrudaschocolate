(()=>{'use strict';
const $=id=>document.getElementById(id);
window.adminDrafts=[];
window.currentAdminView='overview';
let destination=null;
function refresh(){const bar=$('draftBar'),count=window.adminDrafts.length;if(bar){bar.classList.toggle('hidden',!count);$('draftSummary').textContent=count+' alteração(ões) aguardando salvamento';}}
window.stageAdminMutation=(url,method,body)=>{let data=body;if(typeof body==='string'){try{data=JSON.parse(body)}catch{data={}}}window.adminDrafts.push({url,method,body:data||{}});refresh();if(window.notify)window.notify('Alteração adicionada. Salve para confirmar no banco de dados.');return Promise.resolve({pending:true});};
function showDialog(target){destination=target;$('leaveDialog')?.classList.remove('hidden');}
function navigate(target){$('leaveDialog')?.classList.add('hidden');const t=destination;destination=null;if(!t)return;if(['overview','products','categories'].includes(t)){window.currentAdminView=t;document.querySelectorAll('[id$="View"]').forEach(x=>x.classList.toggle('hidden',x.id!==t+'View'));document.querySelectorAll('[data-view]').forEach(x=>x.classList.toggle('active',x.dataset.view===t));const title={overview:'Visão geral',products:'Produtos',categories:'Categorias'}[t];if($('pageTitle'))$('pageTitle').textContent=title;}else{window.openAdminModule?.(t,true);} }
document.addEventListener('click',e=>{const target=e.target.closest('[data-view],[data-module],[data-go]');if(!target)return;const next=target.dataset.view||target.dataset.module||target.dataset.go;if(!next)return;if(window.adminDrafts.length&&next!==window.currentAdminView){e.preventDefault();e.stopImmediatePropagation();showDialog(next);return;}if(next!==window.currentAdminView){window.currentAdminView=next;}},true);
$('keepEditing')?.addEventListener('click',()=>$('leaveDialog').classList.add('hidden'));
$('discardAndContinue')?.addEventListener('click',()=>{window.adminDrafts=[];refresh();navigate(destination);});
async function save(){if(!window.adminDrafts.length)return;const b=$('saveDrafts');if(b)b.disabled=true;try{const token=localStorage.getItem('arruda_admin_token')||'';const r=await fetch('/api/admin/alteracoes',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({operacoes:window.adminDrafts})});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.erro||'Não foi possível salvar as alterações.');window.adminDrafts=[];refresh();if(window.notify)window.notify('Alterações salvas com sucesso.');if(window.loadAdminData)await window.loadAdminData();navigate(destination);}catch(err){if(window.notify)window.notify(err.message);else alert(err.message);}finally{if(b)b.disabled=false;}}
$('saveDrafts')?.addEventListener('click',save);
$('saveAndContinue')?.addEventListener('click',save);
})();