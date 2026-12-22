'use strict';
const {sendStatus}=require('./http');
function normalize(payload={}) {
 const order=payload.order||payload;
 const customer=order.customer||order.user||{};
 const products=order.items||order.dishes||[];
 return {channel:'keeta',externalOrderId:String(order.id||order.orderId||order.orderNumber||''),customerName:customer.name||order.customerName||'Cliente Keeta',items:products.map(x=>({name:x.name||x.title||'Item',quantity:Number(x.quantity||1),unitPrice:Number(x.unitPrice||x.price||0),notes:x.note||x.remark||''})),deliveryType:order.deliveryType||order.fulfillmentType||'delivery',total:Number(order.total||order.payAmount||order.amount||0),notes:order.note||order.remark||'',status:'new',rawPayload:payload};
}
async function syncStatus(order,status){return sendStatus({url:process.env.KEETA_STATUS_API_URL,token:process.env.KEETA_ACCESS_TOKEN,orderId:order.external_order_id,status,channel:'keeta'});}
module.exports={normalize,syncStatus};
