'use strict';
const {sendStatus}=require('./http');
function normalize(payload={}) {
 const order=payload.order||payload;
 const customer=order.customer||{};
 const products=order.items||order.orderItems||[];
 return {channel:'99food',externalOrderId:String(order.id||order.orderId||order.order_no||''),customerName:customer.name||order.customerName||'Cliente 99Food',items:products.map(x=>({name:x.name||x.productName||'Item',quantity:Number(x.quantity||1),unitPrice:Number(x.unitPrice||x.price||0),notes:x.remark||x.notes||''})),deliveryType:order.deliveryType||order.shipping?.type||'delivery',total:Number(order.total||order.payableAmount||order.amount||0),notes:order.remark||order.notes||'',status:'new',rawPayload:payload};
}
async function syncStatus(order,status){return sendStatus({url:process.env.FOOD99_STATUS_API_URL,token:process.env.FOOD99_ACCESS_TOKEN,orderId:order.external_order_id,status,channel:'99food'});}
module.exports={normalize,syncStatus};
