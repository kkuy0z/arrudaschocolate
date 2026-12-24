'use strict';
async function sendStatus({url,token,orderId,status,channel}) {
  if (!url || !token) return {configured:false,skipped:true};
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),8000);
  let response;
  try {
    response=await fetch(url.replace(/\/$/,'')+'/'+encodeURIComponent(orderId)+'/status',{
      method:'PATCH',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({status,channel,externalOrderId:orderId}),
      signal:controller.signal
    });
  } catch(error) {
    if(error?.name==='AbortError') throw new Error('Tempo limite excedido ao sincronizar status com '+channel+'.');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
  if(!response.ok) throw new Error('Falha ao sincronizar status com '+channel+' ('+response.status+').');
  return {configured:true};
}
module.exports={sendStatus};
