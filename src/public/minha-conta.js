(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const normalizeCustomerName = value => String(value || "").normalize("NFC").trim().replace(/\s+/g, " ");
  const validCustomerName = value => { const n=normalizeCustomerName(value); return n.length >= 2 && n.length <= 80 && /^[\p{L}\p{M}]+(?:[ '\u2019][\p{L}\p{M}]+)*$/u.test(n); };
  const phoneDigits = value => String(value || "").replace(/\D/g, "").slice(0, 11);
  const formatPhone = value => { const d=phoneDigits(value); if(!d)return ""; if(d.length<=2)return "(" + d; if(d.length<=6)return "(" + d.slice(0,2) + ") " + d.slice(2); if(d.length<=10)return "(" + d.slice(0,2) + ") " + d.slice(2,6) + "-" + d.slice(6); return "(" + d.slice(0,2) + ") " + d.slice(2,7) + "-" + d.slice(7); };
  const validCustomerPhone = value => { const raw=String(value || "").trim(); return !raw || (/^[+\d\s().-]+$/.test(raw) && [10,11].includes(raw.replace(/\D/g,"").length)); };

  const money = value => Number(value || 0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
  const date = value => value ? new Date(value).toLocaleDateString("pt-BR",{dateStyle:"medium"}) : "—";
  const state = {orders:[],addresses:[],payments:[],selectedOrder:null,profile:null};
  const activeReadControllers = new Set();
  let pixCountdownTimer=null;
  let paymentStatusPollTimer=null;
  const isPaymentConfirmed=order=>normalize(order?.pagamento_status)==="confirmed"&&Boolean(String(order?.confirmed_by||"").trim())&&Boolean(order?.confirmed_at)&&Number.isFinite(Number(order?.confirmed_amount))&&Number(order.confirmed_amount)>0&&Boolean(order?.payment_recorded_at);
  const steps = [
    ["Pedido realizado","Compra registrada no sistema."],
    ["Pagamento pendente","Aguardando a identificação do Pix."],
    ["Pagamento confirmado","Recebimento do Pix identificado."],
    ["Pedido em preparação","A empresa está preparando os produtos."],
    ["Pedido pronto","Preparação concluída."],
    ["Saiu para entrega","Pedido encaminhado para entrega."],
    ["Concluído","Pedido finalizado."]
  ];
  const normalize = value => String(value||"").trim().normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replaceAll(" ","_");
  const isDeliveryOrder = order => ["entrega","delivery","entrega_domicilio"].includes(normalize(order?.tipo_entrega));
  const isOutForDelivery = order => {
    const states = ["out_for_delivery","saiu_para_entrega","saiu_entrega","em_entrega","em_transito","a_caminho"];
    return states.includes(normalize(order?.delivery_status)) || states.includes(normalize(order?.fulfillment_status)) || states.includes(normalize(order?.status)) || stageFor(order)===4;
  };
  function authHeaders(){return {"Content-Type":"application/json"};}
  async function api(url,options={}){
    const method=String(options.method||"GET").toUpperCase();
    const execute=async()=>{
      const controller=new AbortController();
      if(method==="GET"&&!options.signal)activeReadControllers.add(controller);
      const timeout=window.setTimeout(()=>controller.abort(),12000);
      try{
        const response=await fetch(url,{...options,cache:method==="GET"?"no-store":options.cache,credentials:"same-origin",signal:options.signal||controller.signal,headers:{...authHeaders(),...(method==="GET"?{"Cache-Control":"no-store","Pragma":"no-cache"}:{}),...(options.headers||{})}});
        if(method==="GET"&&response.status>=500)throw new Error("Servidor temporariamente indisponível.");
        return response;
      }finally{window.clearTimeout(timeout);activeReadControllers.delete(controller);}
    };
    let response;
    try{
      const run=method==="GET"&&window.ArrudaPerformance?.dedupeRequest
        ? ()=>window.ArrudaPerformance.dedupeRequest(url,execute)
        : execute;
      response=method==="GET"&&window.ArrudaPerformance
        ? await window.ArrudaPerformance.retryRequest(run,{delaySeconds:5})
        : await run();
    }catch(error){throw new Error(error.name==="AbortError"?"A conexão demorou mais que o esperado. Tente novamente.":error.message||"Falha de conexão.");}
    const data=await response.json().catch(()=>({}));
    if(!response.ok){const error=new Error(data.erro||"Não foi possível carregar esta informação.");error.status=response.status;throw error;}
    return data;
  }
  function setSection(name){
    document.querySelectorAll(".account-section").forEach(el=>el.classList.toggle("active",el.id==="section-"+name));
    document.querySelectorAll(".account-nav-item").forEach(el=>el.classList.toggle("active",el.dataset.section===name));
    document.querySelector(".account-nav-item.active")?.scrollIntoView({block:"nearest",inline:"nearest"});
    if(name==="tracking"&&state.selectedOrder)renderTracking(state.selectedOrder);
  }
  function isActiveOrder(order){
    const terminal=["entregue","concluido","concluida","finalizado","finalizada","cancelado","cancelada","cancelled","canceled","refunded","reembolsado"];
    const states=[order?.status,order?.fulfillment_status,order?.delivery_status].map(normalize);
    return !states.some(status=>terminal.includes(status)||status==="delivered");
  }
  function mostRecentActiveOrder(){
    return [...state.orders].filter(isActiveOrder).sort((a,b)=>{
      const aTime=new Date(a.criado_em||a.created_at||0).getTime()||0;
      const bTime=new Date(b.criado_em||b.created_at||0).getTime()||0;
      return bTime-aTime;
    })[0]||null;
  }
  async function navigateToTracking(){
    setSection("tracking");
    const host=$("trackingContent");
    host.replaceChildren(safeText("p","Buscando seu pedido ativo mais recente…","empty-state"));
    try{
      const rows=await api("/api/storefront/orders");
      state.orders=Array.isArray(rows)?rows:[];
      renderOrders();
      const selectedIsActive=state.selectedOrder&&isActiveOrder(state.selectedOrder);
      const order=selectedIsActive
        ? state.orders.find(item=>item.codigo===state.selectedOrder.codigo)||state.selectedOrder
        : mostRecentActiveOrder();
      if(!order){
        state.selectedOrder=null;
        host.replaceChildren(safeText("p","Você não tem pedidos ativos no momento. Seus pedidos anteriores continuam disponíveis em “Meus pedidos”.","empty-state"));
        return;
      }
      await openOrder(order.codigo);
    }catch(error){
      host.replaceChildren(safeText("p",error.message||"Não foi possível localizar um pedido ativo.","empty-state"));
    }
  }
  document.querySelectorAll(".account-nav-item").forEach(btn=>btn.addEventListener("click",()=>btn.dataset.section==="tracking"?navigateToTracking():setSection(btn.dataset.section)));
  document.querySelectorAll("[data-go]").forEach(btn=>btn.addEventListener("click",()=>btn.dataset.go==="tracking"?navigateToTracking():setSection(btn.dataset.go)));
  $("overviewTrack")?.addEventListener("click",navigateToTracking);
  $("logoutSecurity")?.addEventListener("click",()=>$("logout")?.click());

  function loadAccountPixQr(value,host){const draw=()=>{if(typeof QRCode==="undefined")return;host.replaceChildren();new QRCode(host,{text:value,width:220,height:220,colorDark:"#23140d",colorLight:"#ffffff",correctLevel:QRCode.CorrectLevel.M});};if(typeof QRCode!=="undefined"){draw();return;}let script=document.querySelector("script[data-pix-qr]");if(!script){script=document.createElement("script");script.src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";script.dataset.pixQr="1";script.onload=draw;document.head.append(script);}else script.addEventListener("load",draw,{once:true});}
  function statusLabel(value){return String(value||"Pendente").replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase());}
  function statusClass(value){
    const s=normalize(value);
    if(["concluido","concluida","entregue","finalizado","finalizada","recebido","processado","processed","aprovado","approved","confirmado"].includes(s))return "good";
    if(["reembolsado","reembolsada","refunded"].includes(s))return "refund";
    if(["cancelado","cancelada","failed","rejected","recusado"].includes(s))return "bad";
    if(["pendente","pending","created","em_analise"].includes(s))return "wait";
    return "progress";
  }
  function stageFor(order){
    const s=normalize(order.fulfillment_status||order.status);
    if(["concluido","concluida","entregue","finalizado","finalizada"].includes(s))return 6;
    if(["saiu_para_entrega","em_entrega","em_transito","a_caminho"].includes(s))return 5;
    if(["pronto","pedido_pronto","aguardando_entrega"].includes(s))return 4;
    if(["em_preparo","em_preparacao","preparando","preparo","em_producao"].includes(s))return 3;
    if(isPaymentConfirmed(order))return 2;
    return 1;
  }
  function safeText(tag,text,className){
    const el=document.createElement(tag);if(className)el.className=className;el.textContent=text??"";return el;
  }
  async function openReviewModal(order, trigger){
    if(!order?.codigo)return;
    try{
      const status=await api("/api/storefront/orders/"+encodeURIComponent(order.codigo)+"/review");
      if(!status.eligible)return;
      if(status.submitted){
        if(trigger){trigger.disabled=true;trigger.textContent="Avaliação enviada para moderação";}
        return;
      }
      if(document.querySelector(".review-modal"))return;
      const dialog=document.createElement("dialog");
      dialog.className="review-modal";
      dialog.setAttribute("aria-labelledby","review-modal-title");
      const shell=safeText("div","","review-modal-shell");
      const heading=safeText("div","","review-modal-heading");
      const title=safeText("h2","Como foi receber seu pedido?");title.id="review-modal-title";
      const close=safeText("button","Fechar","review-modal-close");close.type="button";close.setAttribute("aria-label","Fechar avaliação");
      close.addEventListener("click",()=>dialog.close());
      heading.append(title,close);
      const intro=safeText("p","Sua avaliação ajuda outras pessoas a conhecerem a loja. Ela será publicada somente após análise.");
      const form=safeText("form","","review-modal-form");
      const ratingLabel=safeText("label","Sua nota");ratingLabel.htmlFor="review-modal-rating";
      const rating=document.createElement("select");rating.id="review-modal-rating";rating.name="rating";rating.required=true;
      [["","Selecione uma nota"],["5","5 — Excelente"],["4","4 — Muito bom"],["3","3 — Bom"],["2","2 — Regular"],["1","1 — Ruim"]].forEach(([value,label])=>{const option=document.createElement("option");option.value=value;option.textContent=label;rating.append(option);});
      const commentLabel=safeText("label","Comentário (opcional)");commentLabel.htmlFor="review-modal-comment";
      const comment=document.createElement("textarea");comment.id="review-modal-comment";comment.name="comment";comment.maxLength=300;comment.rows=3;comment.placeholder="Conte brevemente como foi sua experiência.";
      const feedback=safeText("p","","review-modal-feedback");feedback.setAttribute("role","status");feedback.setAttribute("aria-live","polite");
      const actions=safeText("div","","review-modal-actions");
      const submit=safeText("button","Enviar avaliação","review-modal-submit");submit.type="submit";
      const cancel=safeText("button","Agora não","review-modal-cancel");cancel.type="button";cancel.addEventListener("click",()=>dialog.close());
      actions.append(cancel,submit);
      form.append(ratingLabel,rating,commentLabel,comment,feedback,actions);
      form.addEventListener("submit",async(event)=>{
        event.preventDefault();
        if(!rating.value){rating.focus();return;}
        submit.disabled=true;feedback.textContent="Enviando para análise…";
        try{
          await api("/api/storefront/reviews",{method:"POST",body:JSON.stringify({order_code:order.codigo,rating:Number(rating.value),comment:comment.value.trim()})});
          window.dispatchEvent(new CustomEvent("arruda:review-submitted",{detail:{rating:Number(rating.value)}}));
          feedback.textContent="Avaliação enviada. Ela ficará pendente até a moderação.";
          if(trigger){trigger.disabled=true;trigger.textContent="Avaliação enviada para moderação";}
          window.setTimeout(()=>{dialog.close();dialog.remove();},900);
        }catch(error){feedback.textContent=error.message;submit.disabled=false;}
      });
      shell.append(heading,intro,form);dialog.append(shell);document.body.append(dialog);
      dialog.addEventListener("close",()=>dialog.remove(),{once:true});
      dialog.showModal();
      rating.focus();
    }catch(error){
      if(trigger){trigger.disabled=false;trigger.textContent="Avaliar este pedido";}
      window.ArrudaPerformance?.toast(error.message||"Não foi possível abrir a avaliação.");
    }
  }
  async function loadOrders(){
    const rows=await api("/api/storefront/orders");
    state.orders=Array.isArray(rows)?rows:[];
    $("summaryOrders").textContent=String(state.orders.length);
    const pending=state.orders.filter(o=>!["concluido","concluida","entregue","cancelado","cancelada"].includes(normalize(o.fulfillment_status||o.status)));
    $("summaryPending").textContent=money(pending.reduce((sum,o)=>sum+Math.max(0,Number(o.total)||0),0));
    const last=state.orders[0];
    $("summaryLastEmpty").hidden=Boolean(last);
    $("summaryLastFilled").hidden=!last;
    if(last){$("summaryLastOrder").textContent="Pedido "+last.codigo;}
    $("summaryLastStatus").textContent=last?statusLabel(last.fulfillment_status||last.status):"—";
    $("summaryLastStatus").className="status-chip "+(last?statusClass(last.fulfillment_status||last.status):"");
    $("overviewTrack").hidden=!last;
    if(last){$("overviewTrack").onclick=navigateToTracking;}
    renderOrders();
    const params=new URLSearchParams(location.search);
    const requestedOrder=params.get("pedido");
    if(requestedOrder){
      history.replaceState({},document.title,location.pathname);
      openOrder(requestedOrder);
    }
  }
  function renderOrders(){
    const host=$("dashboardOrders");host.replaceChildren();
    if(!state.orders.length){const empty=safeText("div","","orders-empty-state");empty.append(safeText("p","Você ainda não fez nenhum pedido pelo site. Explore o cardápio e escolha seus doces favoritos.","empty-state"));const link=safeText("a","Ver cardápio","empty-cta");link.href="/cardapio.html";empty.append(link);host.append(empty);return;}
    state.orders.forEach(order=>{
      const row=safeText("article","","order-item"),main=safeText("div","","order-main"),side=safeText("div","","order-side");
      const paid=isPaymentConfirmed(order),operationalStatus=order.fulfillment_status||order.status;
      main.append(safeText("strong","Pedido "+order.codigo),safeText("small",date(order.criado_em)+" · "+(order.tipo_entrega==="retirada"?"Retirada":"Entrega")+" · "+statusLabel(operationalStatus)));
      main.append(safeText("small",paid?"Pix efetuado — pagamento confirmado": "Pagamento: "+statusLabel(order.pagamento_status||"Pendente"),"muted"));
      side.append(safeText("strong",money(order.total),"order-total"));
      const badge=safeText("span",statusLabel(operationalStatus),"status-chip "+statusClass(operationalStatus));
      const button=safeText("button","Ver detalhes / acompanhar","inline-action");button.type="button";button.addEventListener("click",()=>openOrder(order.codigo));
      side.append(badge,button);row.append(main,side);host.append(row);
    });
  }
  async function openOrder(code){
    if(paymentStatusPollTimer){window.clearInterval(paymentStatusPollTimer);paymentStatusPollTimer=null;}
    setSection("tracking");
    $("trackingContent").innerHTML='<div class="ac-skeleton-detail" aria-hidden="true"><div class="ac-skeleton ac-skeleton-line" style="width:38%;height:18px"></div><div class="ac-skeleton ac-skeleton-line" style="width:72%"></div><div class="ac-skeleton ac-skeleton-line" style="width:54%"></div><div class="ac-skeleton ac-skeleton-panel"><div class="ac-skeleton ac-skeleton-line" style="width:46%"></div><div class="ac-skeleton ac-skeleton-line" style="width:88%"></div><div class="ac-skeleton ac-skeleton-line" style="width:68%"></div></div><div class="ac-skeleton ac-skeleton-line" style="width:92%"></div></div>';
    try{const data=await api("/api/storefront/orders/"+encodeURIComponent(code));state.selectedOrder={...data.pedido,itens:data.itens||[],pagamentos:data.pagamentos||[]};await refreshDeliveryStatus(state.selectedOrder);renderTracking(state.selectedOrder);startPaymentStatusPolling(code);}
    catch(error){$("trackingContent").replaceChildren(safeText("p",error.message,"empty-state"));}
  }
  async function refreshDeliveryStatus(order){
    if(!order||!isDeliveryOrder(order))return;
    try{const delivery=await api("/api/storefront/orders/"+encodeURIComponent(order.codigo)+"/delivery");Object.assign(order,delivery);}
    catch(error){if(error.status!==404)console.warn("[Delivery] status indisponível:",error.message);}
  }
  function startPaymentStatusPolling(code){
    if(paymentStatusPollTimer)window.clearInterval(paymentStatusPollTimer);
    paymentStatusPollTimer=null;
    if(document.hidden)return;
    paymentStatusPollTimer=window.setInterval(async()=>{
      if(document.hidden)return;
      if(!state.selectedOrder||state.selectedOrder.codigo!==code){window.clearInterval(paymentStatusPollTimer);paymentStatusPollTimer=null;return;}
      try{
        const data=await api("/api/storefront/orders/"+encodeURIComponent(code));
        const updated={...data.pedido,itens:data.itens||[],pagamentos:data.pagamentos||[]};
        await refreshDeliveryStatus(updated);
        state.selectedOrder=updated;
        const index=state.orders.findIndex(item=>item.codigo===code);
        if(index>=0)state.orders[index]={...state.orders[index],...updated};
        renderOrders();
        renderTracking(updated);
        if(["entregue","cancelado","cancelada"].includes(normalize(updated.fulfillment_status||updated.status))||["delivered","resolved"].includes(normalize(updated.delivery_status))){window.clearInterval(paymentStatusPollTimer);paymentStatusPollTimer=null;}
      }catch(error){/* Mantém a tela atual e tenta novamente no próximo ciclo. */}
    },8000);
  }
  function renderTracking(order){
    if(pixCountdownTimer){window.clearInterval(pixCountdownTimer);pixCountdownTimer=null;}
    const host=$("trackingContent");host.replaceChildren();
    const operationalStatus=order.fulfillment_status||order.status;
    const head=safeText("div","","track-head"),headText=safeText("div","","track-head-main"),h=safeText("h3","Pedido "+order.codigo),sub=safeText("p",date(order.criado_em)+" · "+statusLabel(operationalStatus),"muted"),headBadge=safeText("span",statusLabel(operationalStatus),"status-chip track-status-chip "+statusClass(operationalStatus));
    headText.append(h,sub);head.append(headText,headBadge);host.append(head);
    if(isDeliveryOrder(order)){
      const deliveryState=isOutForDelivery(order)?"out_for_delivery":normalize(order.delivery_status);
      const panel=safeText("section","","delivery-confirmation-panel");
      panel.style.cssText="margin:16px 0;padding:16px;border:1px solid #eadfd7;border-radius:12px;background:#faf6f2;color:#23140d;overflow-wrap:anywhere";
      if(deliveryState==="out_for_delivery"){
        panel.append(safeText("strong","Seu pedido está a caminho!"),safeText("p","Quando receber, confirme aqui. Se houver algum problema, avise nossa equipe.","muted"));
        const primary=safeText("button","Confirmar recebimento","primary");primary.type="button";primary.style.cssText="min-height:46px;width:100%;margin:8px 0";
        primary.addEventListener("click",async()=>{primary.disabled=true;primary.textContent="Confirmando…";try{await api("/api/storefront/orders/"+encodeURIComponent(order.codigo)+"/confirm-delivery",{method:"POST",body:"{}"});await refreshDeliveryStatus(order);renderTracking(order);if(normalize(order.delivery_status)==="delivered")window.ArrudaReviews?.invite(order.codigo);}catch(error){primary.disabled=false;primary.textContent="Confirmar recebimento";panel.append(safeText("p",error.message,"feedback error"));}});
        const secondary=safeText("button","Não recebi / Relatar problema","inline-action");secondary.type="button";secondary.style.cssText="min-height:42px;margin-top:4px";
        const form=safeText("form","","delivery-issue-form");form.hidden=true;form.style.cssText="display:grid;gap:10px;margin-top:12px";
        const label=safeText("label","Motivo do problema");label.style.cssText="display:grid;gap:6px;font-size:13px;font-weight:700";
        const select=document.createElement("select");select.required=true;select.style.cssText="min-height:44px;padding:8px;border:1px solid #d8c9bf;border-radius:8px;background:#fff;color:#23140d";
        [["","Selecione um motivo"],["not_arrived","O pedido não chegou"],["wrong_address","Endereço incorreto"],["missing_items","Faltam itens"],["damaged_package","Embalagem danificada"],["other","Outro problema"]].forEach(([value,text])=>{const option=document.createElement("option");option.value=value;option.textContent=text;select.append(option);});label.append(select);
        const noteLabel=safeText("label","Observação (opcional)");noteLabel.style.cssText="display:grid;gap:6px;font-size:13px;font-weight:700";
        const note=document.createElement("textarea");note.maxLength=1000;note.rows=3;note.placeholder="Conte brevemente o que aconteceu";note.style.cssText="width:100%;box-sizing:border-box;padding:10px;border:1px solid #d8c9bf;border-radius:8px;background:#fff;color:#23140d";noteLabel.append(note);
        const submit=safeText("button","Enviar ocorrência","primary");submit.type="submit";submit.style.cssText="min-height:44px";
        const whatsapp=safeText("a","Falar pelo WhatsApp sobre o pedido","inline-action");whatsapp.href="https://wa.me/?text="+encodeURIComponent("Olá! Preciso de ajuda com o pedido "+order.codigo+".");whatsapp.target="_blank";whatsapp.rel="noopener noreferrer";
        form.append(label,noteLabel,submit,whatsapp);
        form.addEventListener("submit",async event=>{event.preventDefault();if(!select.value){select.focus();return;}submit.disabled=true;submit.textContent="Enviando…";try{await api("/api/storefront/orders/"+encodeURIComponent(order.codigo)+"/delivery-issue",{method:"POST",body:JSON.stringify({reason:select.value,note:note.value.trim()})});await refreshDeliveryStatus(order);renderTracking(order);}catch(error){submit.disabled=false;submit.textContent="Enviar ocorrência";form.append(safeText("p",error.message,"feedback error"));}});
        secondary.addEventListener("click",()=>{form.hidden=!form.hidden;if(!form.hidden)select.focus();});panel.append(primary,secondary,form);
      }else if(deliveryState==="delivered"){
        panel.append(safeText("strong","Recebimento confirmado"),safeText("p","Obrigado por confirmar que seu pedido chegou!","muted"));
        const reviewButton=safeText("button","Avaliar este pedido","inline-action");reviewButton.type="button";reviewButton.style.cssText="min-height:42px;margin-top:8px";
        reviewButton.addEventListener("click",()=>openReviewModal(order,reviewButton));
        panel.append(reviewButton);
      }
      else if(deliveryState==="delivery_issue"){panel.append(safeText("strong","Ocorrência registrada"),safeText("p","Nossa equipe recebeu seu relato e está verificando o que aconteceu.","muted"));const whatsapp=safeText("a","Falar pelo WhatsApp · "+order.codigo,"inline-action");whatsapp.href="https://wa.me/?text="+encodeURIComponent("Olá! Estou entrando em contato sobre a ocorrência do pedido "+order.codigo+".");whatsapp.target="_blank";whatsapp.rel="noopener noreferrer";panel.append(whatsapp);}
      else if(deliveryState==="resolved")panel.append(safeText("strong","Ocorrência atualizada"),safeText("p",order.delivery_issue_resolution_note||"A equipe atualizou a situação do seu pedido.","muted"));
      if(panel.childNodes.length)host.append(panel);
    }else if(normalize(order.tipo_entrega)==="retirada"){
       const pickupState=normalize(order.delivery_status);
       const panel=safeText("section","","delivery-confirmation-panel");
       panel.style.cssText="margin:16px 0;padding:16px;border:1px solid #eadfd7;border-radius:12px;background:#faf6f2;color:#23140d;overflow-wrap:anywhere";
       if(pickupState==="delivered"){
         panel.append(safeText("strong","Retirada confirmada"),safeText("p","Obrigado por confirmar que recebeu seu pedido!","muted"));
         const reviewButton=safeText("button","Avaliar este pedido","inline-action");reviewButton.type="button";reviewButton.style.cssText="min-height:42px;margin-top:8px";
         reviewButton.addEventListener("click",()=>openReviewModal(order,reviewButton));panel.append(reviewButton);
       }else if(normalize(order.fulfillment_status||order.status)==="pronto"){
         panel.append(safeText("strong","Seu pedido está pronto para retirada."),safeText("p","Quando retirar seu pedido, confirme o recebimento aqui.","muted"));
         const primary=safeText("button","Confirmar que retirei","primary");primary.type="button";primary.style.cssText="min-height:46px;width:100%;margin:8px 0";
         primary.addEventListener("click",async()=>{primary.disabled=true;primary.textContent="Confirmando…";try{await api("/api/storefront/orders/"+encodeURIComponent(order.codigo)+"/confirm-delivery",{method:"POST",body:"{}"});await refreshDeliveryStatus(order);renderTracking(order);if(normalize(order.delivery_status)==="delivered")window.ArrudaReviews?.invite(order.codigo);}catch(error){primary.disabled=false;primary.textContent="Confirmar que retirei";panel.append(safeText("p",error.message,"feedback error"));}});
         panel.append(primary);
       }
       if(panel.childNodes.length)host.append(panel);
     }
     
    const canCancelOrder=normalize(order.status)==="pendente"&&["pending","expired"].includes(normalize(order.pagamento_status))&&!isPaymentConfirmed(order);
    if(canCancelOrder){
      const cancelButton=safeText("button","Cancelar pedido","danger-button");
      cancelButton.type="button";
      cancelButton.addEventListener("click",async()=>{
        if(!confirm("Deseja cancelar este pedido? Esta ação não pode ser desfeita. O cancelamento está disponível somente enquanto o Pix ainda não foi confirmado."))return;
        cancelButton.disabled=true;
        cancelButton.textContent="Cancelando…";
        try{
          await api("/api/storefront/orders/"+encodeURIComponent(order.codigo)+"/cancel",{method:"POST",body:"{}"});
          await loadOrders();
          await openOrder(order.codigo);
        }catch(error){
          cancelButton.disabled=false;
          cancelButton.textContent="Cancelar pedido";
          alert(error.message);
        }
      });
      cancelButton.classList.add("track-cancel-button");
      host.append(cancelButton);
    }
    const current=stageFor(order),paid=isPaymentConfirmed(order),timeline=safeText("div","","track-timeline");
    steps.forEach((step,i)=>{
      const paymentPendingStep=i===1,paymentConfirmedStep=i===2;
      const done=i<current||(paid&&(paymentPendingStep||paymentConfirmedStep));
      const active=i===current;
      const row=safeText("div","","track-step "+(done?"done":active?"current":""));
      if(paymentPendingStep||paymentConfirmedStep)row.classList.add("track-payment-step");
      const dot=safeText("span",done?"✓":String(i+1),"track-dot"),copy=safeText("div","","track-copy");
      copy.append(safeText("strong",step[0]));
      let description=step[1];
      if(paymentConfirmedStep&&paid){
        const confirmedAt=order.confirmed_at||order.payment_confirmed_at;
        description=confirmedAt?"Confirmado em "+new Date(confirmedAt).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"}):"Recebimento do Pix identificado.";
      }
      copy.append(safeText("small",description));
      row.append(dot,copy);timeline.append(row);
    });
    host.append(timeline);
    const details=safeText("div","","order-details"),products=safeText("div","","detail-products");
    products.append(safeText("strong","Produtos"));
    if(order.itens.length){order.itens.forEach(item=>{const line=safeText("div"),rawQuantity=Number(item.quantidade??1),quantity=Number.isFinite(rawQuantity)?String(rawQuantity):"1",name=safeText("span",quantity+"× "+item.nome),price=safeText("strong",money(item.total));line.append(name,price);products.append(line);});}
    else products.append(safeText("p","Os itens deste pedido não estão disponíveis para consulta.","muted"));
    details.append(products);
    [["Subtotal",money(order.subtotal)],...(Number(order.discount_amount)>0?[["Desconto"+(order.coupon_code?" · "+order.coupon_code:""),"- "+money(order.discount_amount)]]:[]),["Taxa de entrega",money(order.taxa_entrega)],...(Number(order.fee_amount)>0?[["Taxa de parcelamento",money(order.fee_amount)]]:[]),...(Number(order.installments)>1?[["Parcelas",Number(order.installments)+"x"]]:[]),["Valor total",money(order.total)],["Pagamento",normalize(order.metodo)==="pix"?"Pix Nubank PJ":statusLabel(order.metodo||"Não informado")],["Situação do pagamento",isPaymentConfirmed(order)?"Confirmado":statusLabel(order.pagamento_status||"Pendente")]].forEach(([k,v])=>{const line=safeText("div","","detail-line "+(k==="Valor total"?"detail-line-total":""));line.append(safeText("span",k),safeText("strong",v));details.append(line);});
    host.append(details);
    if(order.ticket_url){const link=safeText("a","Visualizar comprovante / pagamento →","inline-action track-receipt-link");link.href=order.ticket_url;link.target="_blank";link.rel="noopener noreferrer";host.append(link);}
    const paymentStatus=normalize(order.pagamento_status);
    const isPaid=isPaymentConfirmed(order);
    const paymentNotice=safeText("section","","order-pix-payment");
    paymentNotice.setAttribute("role","status");paymentNotice.setAttribute("aria-live","polite");
    paymentNotice.append(
      safeText("strong","Financeiro · "+(isPaid?"Confirmado":"Pendente")),
      safeText("p","Método: "+(normalize(order.metodo)==="pix"?"Pix Nubank PJ":statusLabel(order.metodo||"Não informado")),"muted"),
      safeText("p",isPaid?"Pix efetuado — pagamento confirmado!":"Aguardando confirmação do recebimento do Pix.","muted")
    );
    host.append(paymentNotice);
    if(order.metodo==="pix"&&order.qr_code&&!isPaid&&paymentStatus==="pending"){
      const pixBox=safeText("section","","order-pix-payment");pixBox.style.cssText="box-sizing:border-box;width:100%;max-width:100%;min-width:0;overflow:hidden";
      const expiryValue=order.pix_expires_at||order.expires_at;
      const expiryTime=expiryValue?new Date(expiryValue).getTime():0;
      const expired=Boolean(order.is_pix_expired)||!expiryTime||expiryTime<=Date.now();
      const showExpired=()=>{
        if(pixCountdownTimer){window.clearInterval(pixCountdownTimer);pixCountdownTimer=null;}
        pixBox.replaceChildren(safeText("strong","Pix expirado"),safeText("p","O prazo para pagamento terminou. Solicite um novo Pix para continuar. Não utilize o QR Code ou código anterior.","muted"));
        if(normalize(order.status)==="pendente"){
          const renew=safeText("button","Gerar novo Pix","inline-action");renew.type="button";
          renew.addEventListener("click",async()=>{renew.disabled=true;renew.textContent="Gerando…";try{await api("/api/storefront/orders/"+encodeURIComponent(order.codigo)+"/pix/renew",{method:"POST",body:"{}"});await openOrder(order.codigo);}catch(error){renew.disabled=false;renew.textContent="Gerar novo Pix";alert(error.message);}});
          pixBox.append(renew);
        }
      };
      if(expired){showExpired();host.append(pixBox);}
      else{
        pixBox.append(safeText("strong","Pix aguardando pagamento"));
        if(order.qr_code_base64){
          const img=document.createElement("img");img.src="data:image/png;base64,"+order.qr_code_base64;img.alt="QR Code Pix do pedido";img.loading="lazy";img.style.cssText="display:block;width:min(220px,100%);max-width:100%;height:auto;margin:12px auto;border-radius:8px";pixBox.append(img);
        }else{
          const qr=safeText("div","","account-pix-qr");qr.id="accountPixQr";qr.style.cssText="display:flex;justify-content:center;margin:12px auto";pixBox.append(qr);loadAccountPixQr(order.qr_code,qr);
        }
        const code=document.createElement("textarea");code.readOnly=true;code.value=order.qr_code;code.className="order-pix-code";code.setAttribute("aria-label","Código Pix copia e cola");code.style.cssText="box-sizing:border-box;width:100%;max-width:100%;min-height:92px;border:1px solid #dfd4c8;border-radius:10px;background:#faf6f2;color:#23140d;overflow-wrap:anywhere";pixBox.append(code);
        const pixActions=safeText("div","","order-pix-actions"),copy=safeText("button","Copiar código Pix","inline-action order-pix-copy");copy.type="button";copy.insertAdjacentHTML("afterbegin",'<span aria-hidden="true">▣</span> ');copy.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(order.qr_code);copy.textContent="✓ Código copiado";}catch{code.select();copy.textContent="Selecione e copie";}});const countdown=safeText("small","","muted order-pix-expiry");countdown.setAttribute("aria-live","polite");pixActions.append(copy,countdown);pixBox.append(pixActions);
        host.append(pixBox);
        const tick=()=>{const remaining=Math.max(0,Math.ceil((expiryTime-Date.now())/1000));if(remaining<=0){showExpired();return;}const minutes=Math.floor(remaining/60),seconds=remaining%60;countdown.textContent="Pix válido por mais "+minutes+":"+String(seconds).padStart(2,"0");};
        if(pixCountdownTimer)window.clearInterval(pixCountdownTimer);tick();if(expiryTime>Date.now())pixCountdownTimer=window.setInterval(tick,1000);
      }
    }
    if(order.pagamentos?.length){host.append(safeText("p","Pagamento registrado. Guarde o comprovante emitido pelo seu banco ou aplicativo.","muted"));}
  }
  let accountEmailCodeSent=false;
  $("changeAccountEmailForm")?.addEventListener("submit",async event=>{
    event.preventDefault();const feedback=$("changeAccountEmailFeedback"),button=$("changeAccountEmailSubmit");
    const email=$("newAccountEmail").value.trim().toLowerCase();
    if(!accountEmailCodeSent){button.disabled=true;feedback.textContent="Enviando código…";try{await api("/api/storefront/email-change/send-code",{method:"POST",body:JSON.stringify({email})});accountEmailCodeSent=true;$("changeEmailCodeWrap").hidden=false;$("changeAccountEmailCode").required=true;button.textContent="Confirmar novo e-mail";feedback.textContent="Código enviado ao novo endereço. Ele expira em 10 minutos.";}catch(error){feedback.textContent=error.message;}finally{button.disabled=false;}return;}
    button.disabled=true;feedback.textContent="Confirmando…";try{const result=await api("/api/storefront/email-change/verify",{method:"POST",body:JSON.stringify({email,codigo:$("changeAccountEmailCode").value})});accountEmailCodeSent=false;$("profileEmail").value=result.cliente.email;$("customerEmail").textContent=result.cliente.email;feedback.textContent="E-mail atualizado com sucesso. Sua sessão foi renovada.";button.textContent="Enviar código";$("changeEmailCodeWrap").hidden=true;$("changeAccountEmailCode").value="";$("newAccountEmail").value=result.cliente.email;}catch(error){feedback.textContent=error.message;}finally{button.disabled=false;}
  });
  $("newAccountEmail")?.addEventListener("input",()=>{if(accountEmailCodeSent){accountEmailCodeSent=false;$("changeEmailCodeWrap").hidden=true;$("changeAccountEmailCode").required=false;$("changeAccountEmailSubmit").textContent="Enviar código";$("changeAccountEmailFeedback").textContent="O endereço foi alterado. Solicite um novo código.";}});
  async function loadAuthMethods(){
    const rows=await api("/api/storefront/auth-methods");
    const host=$("authMethodsList");host.replaceChildren();
    if(!rows.length){host.append(safeText("p","Nenhum método adicional vinculado.","empty-state"));return;}
    rows.forEach(method=>{
      const row=safeText("div","","auth-method-row"),copy=safeText("div"),label=method.provider==="google"?"Google":"E-mail com código";
      copy.append(safeText("strong",label),safeText("small",method.email||"Vinculado à conta"));
      row.append(copy);
      if(method.provider==="google"){
        const button=safeText("button","Desvincular","secondary");button.type="button";button.setAttribute("aria-label","Desvincular acesso Google");
        button.addEventListener("click",async()=>{
          if(!confirm("Deseja desvincular o acesso Google desta conta?"))return;
          button.disabled=true;
          try{await api("/api/storefront/auth-methods/google",{method:"DELETE"});await loadAuthMethods();$("authMethodsFeedback").textContent="Acesso Google desvinculado.";}
          catch(error){$("authMethodsFeedback").textContent=error.message;button.disabled=false;}
        });
        row.append(button);
      }else row.append(safeText("small","Principal"));
      host.append(row);
    });
  }
  $("requestAccountDeletionCode")?.addEventListener("click",async()=>{
    const button=$("requestAccountDeletionCode"),feedback=$("deleteAccountFeedback");
    button.disabled=true;button.textContent="Enviando código…";
    try{
      await api("/api/storefront/account-deletion/send-code",{method:"POST",body:"{}"});
      $("deleteAccountForm").hidden=false;
      feedback.textContent="Código enviado. Confira o e-mail da sua conta. O código expira em 10 minutos.";
      $("deleteAccountCode").focus();
    }catch(error){feedback.textContent=error.message;}
    finally{button.disabled=false;button.textContent="Solicitar novo código";}
  });
  $("deleteAccountCode")?.addEventListener("input",event=>{event.target.value=event.target.value.replace(/\D/g,"").slice(0,6);});
  const deletionModal=$("accountDeletionModal");
  const closeDeletionModal=()=>{
    if(!deletionModal)return;
    deletionModal.hidden=true;
    document.body.classList.remove("account-deletion-modal-open");
    $("requestAccountDeletionCode")?.focus();
  };
  const openDeletionModal=()=>{
    if(!deletionModal)return;
    $("accountDeletionModalTitle").textContent="Confirmar exclusão da conta";
    $("accountDeletionModalDescription").textContent="Esta ação desativará sua conta e removerá seus dados pessoais. O histórico financeiro será preservado de forma anonimizada. Deseja continuar?";
    $("accountDeletionModalFeedback").textContent="";
    $("cancelAccountDeletion").hidden=false;
    $("confirmAccountDeletion").hidden=false;
    $("confirmAccountDeletion").disabled=false;
    $("confirmAccountDeletion").textContent="Sim, excluir conta";
    deletionModal.hidden=false;
    document.body.classList.add("account-deletion-modal-open");
    $("cancelAccountDeletion").focus();
  };
  $("cancelAccountDeletion")?.addEventListener("click",closeDeletionModal);
  deletionModal?.addEventListener("click",event=>{if(event.target===deletionModal)closeDeletionModal();});
  document.addEventListener("keydown",event=>{if(event.key==="Escape"&&deletionModal&&!deletionModal.hidden)closeDeletionModal();});
  let accountDeletionCompleted=false;
  async function executeAccountDeletion(){
    if(accountDeletionCompleted){location.replace("/minha-conta.html?account_deleted=1");return;}
    const button=$("confirmAccountDeletion"),feedback=$("deleteAccountFeedback"),modalFeedback=$("accountDeletionModalFeedback");
    const confirmText=$("deleteAccountConfirmation").value.trim();
    if(confirmText!=="EXCLUIR"){closeDeletionModal();feedback.textContent="Digite exatamente EXCLUIR para confirmar."; $("deleteAccountConfirmation").focus();return;}
    button.disabled=true;button.textContent="Excluindo conta…";modalFeedback.textContent="Processando a exclusão com segurança…";
    try{
      const result=await api("/api/storefront/account",{method:"DELETE",body:JSON.stringify({codigo:$("deleteAccountCode").value,confirmacao:confirmText})});
      localStorage.removeItem("arruda_customer");
      accountDeletionCompleted=true;
      $("accountDeletionModalTitle").textContent="Conta excluída";
      $("accountDeletionModalDescription").textContent=result.externalCleanupPending
        ?"Sua conta foi desativada e seus dados pessoais foram anonimizados. O histórico financeiro foi preservado. Alguns dados de pagamento no provedor externo ainda precisam de conferência pela loja."
        :"Sua conta foi desativada e seus dados pessoais foram anonimizados. O histórico financeiro foi preservado.";
      modalFeedback.textContent="";
      $("accountDeletionModalIcon")?.classList.add("success");
      $("cancelAccountDeletion").hidden=true;
      button.disabled=false;button.textContent="Voltar ao início";
      button.onclick=()=>location.replace("/minha-conta.html?account_deleted=1");
      $("accountDeletionModal").querySelector(".account-deletion-modal-icon")?.classList.add("success");
    }catch(error){
      modalFeedback.textContent=error.message;
      button.disabled=false;button.textContent="Tentar novamente";
    }
  }
  $("confirmAccountDeletion")?.addEventListener("click",executeAccountDeletion);
  $("deleteAccountForm")?.addEventListener("submit",event=>{
    event.preventDefault();
    const feedback=$("deleteAccountFeedback");
    if(!/^\d{6}$/.test($("deleteAccountCode").value)){feedback.textContent="Informe o código de seis dígitos enviado ao seu e-mail."; $("deleteAccountCode").focus();return;}
    const confirmText=$("deleteAccountConfirmation").value.trim();
    if(confirmText!=="EXCLUIR"){feedback.textContent="Digite exatamente EXCLUIR para confirmar."; $("deleteAccountConfirmation").focus();return;}
    openDeletionModal();
  });

  async function loadProfile(){
    const data=await api("/api/storefront/me");state.profile=data.cliente;
    const firstName=(data.cliente.nome||"cliente").trim().split(/\s+/)[0];
    $("customerName").textContent=firstName;
    $("customerAvatar").textContent=(firstName.charAt(0)||"C").toLocaleUpperCase("pt-BR");
    $("customerEmail").textContent=data.cliente.email||"";
    $("profileName").value=data.cliente.nome||"";
    $("profileEmail").value=data.cliente.email||"";
    $("profilePhone").value=formatPhone(data.cliente.telefone||"");
  }
  $("profileName")?.addEventListener("input",()=>{const el=$("profileName"),p=el.selectionStart;el.value=el.value.replace(/[^\p{L}\p{M} '\u2019-]/gu,"");try{el.setSelectionRange(Math.min(p,el.value.length),Math.min(p,el.value.length));}catch{}});
  $("profilePhone")?.addEventListener("input",()=>{$("profilePhone").value=formatPhone($("profilePhone").value);});
  $("profileForm")?.addEventListener("submit",async event=>{
    event.preventDefault();const feedback=$("profileFeedback"),button=event.submitter;
    const nome=normalizeCustomerName($("profileName").value), telefone=$("profilePhone").value.trim();
    if(!validCustomerName(nome)){feedback.textContent="Informe um nome válido, usando somente letras, espaços ou apóstrofo.";feedback.classList.add("error");$("profileName").focus();return;}
    if(!validCustomerPhone(telefone)){feedback.textContent="Informe um telefone válido com DDD e 10 ou 11 números.";feedback.classList.add("error");$("profilePhone").focus();return;}
    feedback.classList.remove("error");feedback.textContent="Salvando…";button.disabled=true;
    try{const data=await api("/api/storefront/me",{method:"PUT",body:JSON.stringify({nome,telefone:phoneDigits(telefone)})});state.profile=data.cliente;const firstName=(data.cliente.nome||"cliente").trim().split(/\s+/)[0];$("customerName").textContent=firstName;$("customerAvatar").textContent=(firstName.charAt(0)||"C").toLocaleUpperCase("pt-BR");feedback.textContent="Seus dados foram atualizados.";}
    catch(error){feedback.textContent=error.message;feedback.classList.add("error");}
    finally{button.disabled=false;}
  });
  function renderAddresses(){
    const host=$("addressList");host.replaceChildren();
    if(!state.addresses.length){const empty=safeText("div","","address-empty-state");empty.append(safeText("p","Você ainda não salvou nenhum endereço de entrega.","empty-state"));host.append(empty);return;}
    state.addresses.forEach(a=>{
      const card=safeText("article","","address-card"),title=safeText("h3","Endereço"+(a.principal?" principal":""));if(a.principal)title.append(safeText("span","Principal","primary-tag"));
      const address=[a.rua+", "+a.numero,a.complemento,a.bairro,a.cidade+" / "+a.uf,"CEP "+a.cep].filter(Boolean).join(" · ");
      card.append(title,safeText("p",address));
      const actions=safeText("div","","address-actions");
      [["Editar",()=>editAddress(a)],["Definir principal",()=>setPrimary(a.id)],["Excluir",()=>deleteAddress(a.id,"delete")]].forEach(([label,fn])=>{const b=safeText("button",label,label==="Excluir"?"delete":"");b.type="button";if(label==="Definir principal"&&a.principal)b.disabled=true;b.addEventListener("click",fn);actions.append(b);});
      card.append(actions);host.append(card);
    });
  }
  async function loadAddresses(){
    const rows=await api("/api/storefront/addresses");state.addresses=Array.isArray(rows)?rows:[];
    renderAddresses();
  }
  let cepLookupOk=false;
  let cepLookupValue="";
  let cepLookupTimer=0;
  async function lookupAddressCep(force=false){
    const input=$("addressCep"), digits=input.value.replace(/\D/g,"");
    if(digits.length!==8){cepLookupOk=false;return false;}
    if(!force&&cepLookupOk&&cepLookupValue===digits)return true;
    const status=$("addressCepStatus");
    status.textContent="Buscando CEP…";status.classList.remove("error");
    input.setAttribute("aria-busy","true");
    try{
      const data=await api("/api/storefront/cep/"+digits);
      input.value=digits.slice(0,5)+"-"+digits.slice(5);
      $("addressStreet").value=data.rua||"";
      $("addressDistrict").value=data.bairro||"";
      $("addressCity").value=data.cidade||"";
      $("addressState").value=data.uf||"";
      $("addressStreet").readOnly=Boolean(data.rua);
      $("addressDistrict").readOnly=Boolean(data.bairro);
      $("addressCity").readOnly=Boolean(data.cidade);
      $("addressState").readOnly=Boolean(data.uf);
      cepLookupOk=true;cepLookupValue=digits;
      status.textContent=data.rua?"CEP localizado. Confira o número e complemento.":"CEP localizado. Informe o logradouro e bairro, se necessário.";
      return true;
    }catch(error){
      cepLookupOk=false;status.textContent=error.message;status.classList.add("error");
      input.focus();return false;
    }finally{input.removeAttribute("aria-busy");}
  }
  $("addressCep")?.addEventListener("input",event=>{
    const digits=event.target.value.replace(/\D/g,"").slice(0,8);
    event.target.value=digits.length>5?digits.slice(0,5)+"-"+digits.slice(5):digits;
    cepLookupOk=false;cepLookupValue="";
    $("addressCepStatus").textContent=digits.length===8?"CEP pronto para consulta.":"Digite os 8 números do CEP.";
    $("addressCepStatus").classList.remove("error");
    window.clearTimeout(cepLookupTimer);
    if(digits.length===8)cepLookupTimer=window.setTimeout(()=>lookupAddressCep(),350);
  });
  $("addressCep")?.addEventListener("blur",()=>lookupAddressCep());
  $("addressNoNumber")?.addEventListener("change",event=>{
    const number=$("addressNumber");
    if(event.target.checked){number.value="S/N";number.readOnly=true;}
    else{number.value="";number.readOnly=false;number.focus();}
  });

  function resetAddressForm(){
    $("addressForm").reset();$("addressId").value="";
    $("addressStreet").readOnly=false;$("addressDistrict").readOnly=false;$("addressCity").readOnly=false;$("addressState").readOnly=false;$("addressNumber").readOnly=false;$("addressNoNumber").checked=false;
    cepLookupOk=false;cepLookupValue="";
    $("addressCepStatus").textContent="Digite o CEP para preencher o endereço automaticamente.";
    $("addressFeedback").textContent="";$("addressFeedback").classList.remove("error");$("addressNotice").textContent="";$("addressNotice").classList.remove("error");
    $("addressPrimary").checked=state.addresses.length===0;
    $("addressPrimaryHelp").textContent=state.addresses.length===0
      ?"Este será seu primeiro endereço e será usado primeiro no checkout."
      :"Opcional. Se marcado, este endereço substituirá o principal atual.";
  }
  function editAddress(a){
    resetAddressForm();
    $("addressId").value=a.id;$("addressCep").value=a.cep;$("addressStreet").value=a.rua;$("addressNumber").value=a.numero;$("addressNoNumber").checked=String(a.numero).toUpperCase()==="S/N";$("addressNumber").readOnly=$("addressNoNumber").checked;$("addressComplement").value=a.complemento||"";$("addressDistrict").value=a.bairro;$("addressCity").value=a.cidade;$("addressState").value=a.uf;$("addressPrimary").checked=Boolean(a.principal);
    $("addressCepStatus").textContent="Endereço salvo. Consulte o CEP novamente se precisar atualizar os dados.";
    $("addressForm").hidden=false;$("addressForm").scrollIntoView({behavior:"smooth",block:"start"});lookupAddressCep(true);
  }
  $("addAddress")?.addEventListener("click",()=>{
    resetAddressForm();$("addressForm").hidden=false;$("addressForm").scrollIntoView({behavior:"smooth",block:"start"});$("addressCep").focus();
  });
  $("cancelAddress")?.addEventListener("click",()=>{$("addressForm").hidden=true;});
  $("addressForm")?.addEventListener("submit",async event=>{
    event.preventDefault();
    const form=event.currentTarget,button=form.querySelector('button[type="submit"]');
    const id=$("addressId").value;
    const cepValid=await lookupAddressCep();
    if(!cepValid){$("addressCep").focus();return;}
    const body={cep:$("addressCep").value,rua:$("addressStreet").value,numero:$("addressNumber").value,complemento:$("addressComplement").value,bairro:$("addressDistrict").value,cidade:$("addressCity").value,uf:$("addressState").value,principal:$("addressPrimary").checked};
    const missing=[["rua","addressStreet"],["numero","addressNumber"],["bairro","addressDistrict"],["cidade","addressCity"],["uf","addressState"]].find(([key])=>!String(body[key]||"").trim());
    if(missing){$(missing[1]).focus();$("addressFeedback").textContent="Preencha rua, número (ou S/N), bairro, cidade e UF.";return;}
    if(!/^[A-Z]{2}$/.test(String(body.uf).trim().toUpperCase())){$("addressState").focus();$("addressFeedback").textContent="Informe uma UF válida com duas letras.";return;}
    button.disabled=true;button.textContent="Salvando endereço…";
    $("addressFeedback").textContent="Validando CEP e salvando…";$("addressFeedback").classList.remove("error");
    try{
      const saved=await api(id?"/api/storefront/addresses/"+id:"/api/storefront/addresses",{method:id?"PUT":"POST",body:JSON.stringify(body)});
      $("addressNotice").textContent=saved.geocodificado?"Endereço salvo e localizado no mapa.":"Não confirmamos o ponto exato no mapa, mas seu CEP é válido — confira o número antes de finalizar.";
      $("addressNotice").classList.remove("error");
      $("addressForm").hidden=true;await loadAddresses();
    }catch(error){
      $("addressFeedback").textContent=error.message;$("addressFeedback").classList.add("error");
      const invalid=form.querySelector(":invalid");invalid?.focus();
    }finally{button.disabled=false;button.textContent="Salvar endereço";}
  });
  async function setPrimary(id){
    const previous=state.addresses.map(address=>({...address}));
    if(!state.addresses.some(address=>String(address.id)===String(id)))return;
    state.addresses=state.addresses.map(address=>({...address,principal:String(address.id)===String(id)}));
    renderAddresses();
    const feedback=$("addressFeedback");if(feedback){feedback.textContent="Atualizando endereço principal…";feedback.classList.remove("error");}
    try{
      await api("/api/storefront/addresses/"+id+"/primary",{method:"PATCH"});
      if(feedback)feedback.textContent="Endereço principal atualizado.";
      window.ArrudaPerformance?.toast("Endereço principal atualizado.");
    }catch(error){
      state.addresses=previous;renderAddresses();
      if(feedback){feedback.textContent="Não foi possível atualizar. A alteração foi revertida.";feedback.classList.add("error");}
      window.ArrudaPerformance?.toast("Não foi possível salvar. Sua alteração foi revertida.","Tentar agora",()=>setPrimary(id));
    }
  }
  async function deleteAddress(id){if(!confirm("Deseja excluir este endereço?"))return;try{await api("/api/storefront/addresses/"+id,{method:"DELETE"});await loadAddresses();}catch(e){alert(e.message);}}
  const pendingPaymentStatuses=["pending","created","in_process","authorized","waiting","pendente","em_analise","aguardando_pagamento"];
  const isPendingPayment=p=>pendingPaymentStatuses.includes(normalize(p.status));
  const isPaidPayment=p=>normalize(p.status)==="confirmed"&&Boolean(String(p.confirmed_by||"").trim())&&Boolean(p.confirmed_at)&&Number.isFinite(Number(p.confirmed_amount))&&Number(p.confirmed_amount)>0&&Boolean(p.payment_recorded_at);
  function paymentStatusLabel(payment){const status=normalize(payment.status);if(isPaidPayment(payment))return "Pagamento confirmado";if(isPendingPayment(payment))return "Pagamento pendente";if(["cancelado","cancelada","cancelled","canceled","failed","rejected","recusado"].includes(status))return "Pagamento cancelado";if(["refunded","reembolsado","reembolsada"].includes(status))return "Pagamento reembolsado";return statusLabel(payment.status);}
  function paymentStatusClass(payment){const status=normalize(payment.status);if(isPaidPayment(payment))return "good";if(isPendingPayment(payment))return "wait";if(["cancelado","cancelada","cancelled","canceled","failed","rejected","recusado"].includes(status))return "neutral";if(["refunded","reembolsado","reembolsada"].includes(status))return "refund";return "progress";}
  function openReceipt(payment){
    const host=$("paymentReceiptContent");host.replaceChildren();
    const title=safeText("h3","Pedido "+(payment.codigo||payment.external_reference||"—"));title.className="receipt-order-code";host.append(title);
    const rows=[["Data",date(payment.confirmed_at||payment.payment_recorded_at||payment.criado_em||payment.pedido_criado_em)],["Forma de pagamento",payment.payment_provider==="nubank_pix"?"Pix Nubank PJ":normalize(payment.metodo)==="credito"?"Cartão de crédito (histórico)":normalize(payment.metodo)==="debito"?"Cartão de débito (histórico)":"Pix (histórico)"],["Valor",money(payment.confirmed_amount||payment.amount)],["Situação",paymentStatusLabel(payment)],["Confirmado por",payment.confirmed_by||"Aguardando confirmação"],["Referência",payment.external_reference||"—"]];
    const details=safeText("div","","receipt-details");
    rows.forEach(([label,value])=>{const line=safeText("div","","receipt-line");line.append(safeText("span",label),safeText("strong",value));details.append(line);});
    host.append(details);
    if(payment.status_detail)host.append(safeText("p","Detalhe: "+statusLabel(payment.status_detail),"muted"));
    if(payment.ticket_url){const link=safeText("a","Abrir comprovante do processador →","inline-action");link.href=payment.ticket_url;link.target="_blank";link.rel="noopener noreferrer";host.append(link);}
    if(payment.qr_code&&payment.payment_provider==="nubank_pix"&&(!payment.expires_at||new Date(payment.expires_at).getTime()>Date.now())&&!isPaidPayment(payment)){const qr=safeText("div","","account-pix-qr");qr.style.cssText="display:flex;justify-content:center;margin:14px auto";host.append(qr);loadAccountPixQr(payment.qr_code,qr);const copy=safeText("button","Copiar código Pix","secondary");copy.type="button";copy.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(payment.qr_code);copy.textContent="Código Pix copiado";}catch{copy.textContent="Não foi possível copiar";}});host.append(copy);}
    $("paymentReceiptModal").hidden=false;document.body.classList.add("payment-modal-open");
  }
  function closePaymentModal(id){const modal=$(id);if(modal)modal.hidden=true;if(!$("paymentReceiptModal")?.hidden)return;document.body.classList.remove("payment-modal-open");}
  async function loadPayments(){
    const rows=await api("/api/storefront/payments");state.payments=Array.isArray(rows)?rows:[];
    const pending=state.payments.filter(p=>isPendingPayment(p)&&p.payment_provider==="nubank_pix");
    const paid=state.payments.filter(isPaidPayment);
    const pendingAmount=pending.reduce((sum,p)=>sum+Number(p.amount||0),0);
    const paidAmount=paid.reduce((sum,p)=>sum+Number(p.amount||0),0);
    $("paymentsPending").textContent=money(pendingAmount);$("summaryPending").textContent=money(pendingAmount);
    $("paymentsPaid").textContent=money(paidAmount);
    const badge=$("paymentsPendingBadge"),action=$("pendingPaymentAction");
    badge.textContent=pendingAmount>0?"Aguardando pagamento":"Tudo em dia";badge.className="status-chip "+(pendingAmount>0?"wait":"good");
    action.replaceChildren();action.hidden=!pending.length;
    if(pending.length){
      const pix=pending.find(p=>normalize(p.metodo)==="pix"&&p.qr_code);
      const payable=pending.find(p=>p.ticket_url);
      if(payable){const link=safeText("a","Pagar Pix agora","pending-pay-button");link.href=payable.ticket_url;link.target="_blank";link.rel="noopener noreferrer";action.append(link);}
      if(pix){const copy=safeText("button","Copiar código Pix","pending-copy-button");copy.type="button";copy.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(pix.qr_code);copy.textContent="Código Pix copiado";}catch{copy.textContent="Não foi possível copiar";}});action.append(copy);}
      if(!payable&&!pix){const link=safeText("a","Ver pedido pendente","pending-pay-button");link.href="/minha-conta.html?pedido="+encodeURIComponent(pending[0].codigo||"");action.append(link);}
    }
    const last=paid[0];$("paymentsLast").textContent=last?"Último pagamento: "+date(last.payment_recorded_at||last.criado_em||last.pedido_criado_em)+" · "+money(last.amount):"Nenhum pagamento confirmado ainda.";
    const host=$("paymentsList");host.replaceChildren();
    if(!state.payments.length){
      const empty=safeText("div","","payments-empty-state");empty.append(safeText("span","▤","payments-empty-icon"),safeText("strong","Nenhuma movimentação por aqui"),safeText("p","Seus pagamentos via Pix e comprovantes aparecerão aqui assim que você fizer um pedido."));
      const link=safeText("a","Explorar cardápio","empty-cta");link.href="/cardapio.html";empty.append(link);host.append(empty);return;
    }
    state.payments.forEach(payment=>{
      const row=safeText("article","","payment-row"),left=safeText("div","","payment-row-main"),right=safeText("div","","payment-right");
      const method=payment.payment_provider==="nubank_pix"?"Pix Nubank PJ":normalize(payment.metodo)==="credito"?"Cartão de crédito (histórico)":normalize(payment.metodo)==="debito"?"Cartão de débito (histórico)":"Pix (histórico)";
      left.append(safeText("strong","Pedido "+(payment.codigo||payment.external_reference)),safeText("small",date(payment.criado_em||payment.pedido_criado_em)+" · "+method+(Number(payment.installments)>1?" · "+payment.installments+"x":"")+(Number(payment.fee_amount)>0?" · Taxa "+money(payment.fee_amount):"")));
      right.append(safeText("strong",money(payment.confirmed_amount||payment.amount)),safeText("span",paymentStatusLabel(payment),"status-chip "+paymentStatusClass(payment)));
      const receipt=safeText("button","Ver comprovante","inline-action");receipt.type="button";receipt.addEventListener("click",()=>openReceipt(payment));right.append(receipt);
      if(payment.ticket_url){const link=safeText("a","Abrir pagamento","payment-external-link");link.href=payment.ticket_url;link.target="_blank";link.rel="noopener noreferrer";right.append(link);}
      row.append(left,right);host.append(row);
    });
  }

  async function loadPaymentPreference(){
    const select=$("preferredPaymentMethod");
    if(select){select.value="pix";select.disabled=true;select.closest(".account-card,.settings-card,.payment-preference")?.setAttribute("hidden","");}
    $("addPaymentCard")?.setAttribute("hidden","");
    $("cardsList")?.replaceChildren();
    $("cardsError")?.setAttribute("hidden","");
  }
  document.querySelectorAll("[data-close-receipt]").forEach(button=>button.addEventListener("click",()=>closePaymentModal("paymentReceiptModal")));
  $("printPaymentReceipt")?.addEventListener("click",()=>window.print());
  document.querySelectorAll("#paymentReceiptModal").forEach(modal=>modal.addEventListener("click",event=>{if(event.target===modal)closePaymentModal(modal.id);}));
  let orderRealtimeSocket=null;
  function connectOrderRealtime(){
    const area=$("accountArea");
    if(!area||area.hidden||orderRealtimeSocket&&[WebSocket.CONNECTING,WebSocket.OPEN].includes(orderRealtimeSocket.readyState))return;
    const scheme=location.protocol==="https:"?"wss:":"ws:";
    const socket=new WebSocket(scheme+"//"+location.host+"/ws");
    orderRealtimeSocket=socket;
    state.realtimeConnected=false;
    socket.addEventListener("open",()=>{state.realtimeConnected=true;if(state.selectedOrder)startPaymentStatusPolling(state.selectedOrder.codigo);});
    socket.addEventListener("message",async event=>{
      let message;try{message=JSON.parse(event.data)}catch{return}
      if(!["order:updated","order:created","payment:confirmed"].includes(message.type))return;
      loadOrders().catch(()=>{});
      const code=message.order?.codigo;
      if(state.selectedOrder&&code===state.selectedOrder.codigo){
        try{const data=await api("/api/storefront/orders/"+encodeURIComponent(code));state.selectedOrder={...data.pedido,itens:data.itens||[],pagamentos:data.pagamentos||[]};await refreshDeliveryStatus(state.selectedOrder);renderTracking(state.selectedOrder)}catch{}
      }
    });
    socket.addEventListener("close",()=>{if(orderRealtimeSocket===socket)orderRealtimeSocket=null;state.realtimeConnected=false;if(state.selectedOrder)startPaymentStatusPolling(state.selectedOrder.codigo);if(!document.hidden&&!$("accountArea")?.hidden)window.setTimeout(connectOrderRealtime,3000)});
    socket.addEventListener("error",()=>socket.close());
  }
  async function refresh(){
    if(!$("accountArea")||$("accountArea").hidden)return;
    connectOrderRealtime();
    const skeleton='<div class="ac-skeleton ac-skeleton-line"></div><div class="ac-skeleton ac-skeleton-line short"></div><div class="ac-skeleton ac-skeleton-line"></div>';
    ["dashboardOrders","addressList","paymentsList","trackingContent"].forEach(id=>{const host=$(id);if(host)host.innerHTML=skeleton;});
    const finish=window.ArrudaPerformance?.startProgress("Carregando sua conta…");
    try{await Promise.all([loadOrders(),loadProfile(),loadAddresses(),loadPayments(),loadPaymentPreference(),loadAuthMethods()]);}
    catch(error){
      console.error("Painel do cliente:",error);
      if(error.message.toLowerCase().includes("sessão"))$("trackingContent").textContent=error.message;
      else if(!document.hidden)window.ArrudaPerformance?.toast("Não foi possível atualizar todos os dados. Você pode continuar navegando.");
    }finally{finish?.();}
  }
  function boot(){
    const area=$("accountArea");if(!area)return;
    const observer=new MutationObserver(()=>{if(!area.hidden){observer.disconnect();refresh();}});
    observer.observe(area,{attributes:true,attributeFilter:["hidden"]});
    window.addEventListener("pagehide",()=>observer.disconnect(),{once:true});
    if(!area.hidden)refresh();
    let accountRefreshTimer=null;
    const syncAccountRefresh=()=>{
      if(document.hidden||area.hidden){
        activeReadControllers.forEach(controller=>controller.abort());
        activeReadControllers.clear();
        if(orderRealtimeSocket){const socket=orderRealtimeSocket;orderRealtimeSocket=null;try{socket.close(1000,"Aba em segundo plano");}catch(_error){}}
        if(accountRefreshTimer){window.clearInterval(accountRefreshTimer);accountRefreshTimer=null;}
        if(paymentStatusPollTimer){window.clearInterval(paymentStatusPollTimer);paymentStatusPollTimer=null;}
        return;
      }
      if(!accountRefreshTimer)accountRefreshTimer=window.setInterval(()=>{if(!document.hidden&&!area.hidden){loadOrders().catch(()=>{});loadPayments().catch(()=>{});}},10000);
      if(state.selectedOrder&&!state.realtimeConnected&&!paymentStatusPollTimer)startPaymentStatusPolling(state.selectedOrder.codigo);
    };
    document.addEventListener("visibilitychange",syncAccountRefresh);
    syncAccountRefresh();
    $("addressCep")?.addEventListener("input",e=>{let v=e.target.value.replace(/\D/g,"").slice(0,8);if(v.length>5)v=v.slice(0,5)+"-"+v.slice(5);e.target.value=v;});
    $("addressState")?.addEventListener("input",e=>e.target.value=e.target.value.replace(/[^a-z]/gi,"").toUpperCase().slice(0,2));
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot);else boot();
})();