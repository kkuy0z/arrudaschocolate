'use strict';
async function sendStatus({url,token,orderId,status,channel}) {
  if (!url || !token) return {configured:false,skipped:true};
  const response=await fetch(url.replace(/\/$/,'')+'/'+encodeURIComponent(orderId)+'/status',{
    method:'PATCH',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
    body:JSON.stringify({status,channel,externalOrderId:orderId})
  });
  if(!response.ok) throw new Error('Falha ao sincronizar status com '+channel+' ('+response.status+').');
  return {configured:true};
}
module.exports={sendStatus};
