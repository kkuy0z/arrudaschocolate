'use strict';
const {sendStatus}=require('./http');
function normalize(payload={}) {
 const order=payload.order||payload;
 const customer=order.customer||order.customerInfo||{};
 const products=order.items||order.products||[];
 return {channel:'ifood',externalOrderId:String(order.id||order.orderId||order.displayId||''),customerName:customer.name||order.customerName||'Cliente iFood',items:products.map(x=>({name:x.name||x.productName||'Item',quantity:Number(x.quantity||x.amount||1),unitPrice:Number(x.unitPrice||x.price||0),notes:x.observations||x.notes||''})),deliveryType:order.delivery?.mode||order.deliveryType||'delivery',total:Number(order.total?.orderAmount||order.total||order.totalPrice||0),notes:order.observations||order.notes||'',status:'new',rawPayload:payload};
}
async function syncStatus(order,status){return sendStatus({url:process.env.IFOOD_STATUS_API_URL,token:process.env.IFOOD_ACCESS_TOKEN,orderId:order.external_order_id,status,channel:'ifood'});}
module.exports={normalize,syncStatus};
