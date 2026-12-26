"use strict";
const jwt=require("jsonwebtoken");
const {WebSocketServer,WebSocket}=require("ws");
module.exports=function createRealtimeHub(pool,jwtSecret){
 const servers=new Set();
 const cookieValue=(header,name)=>{const item=String(header||"").split(";").map(v=>v.trim()).find(v=>v.startsWith(name+"="));if(!item)return"";try{return decodeURIComponent(item.slice(name.length+1))}catch{return""}};
 async function authenticateSocket(req,protocols){
  const authProtocol=[...protocols].find(v=>v.startsWith("auth."));
  if(authProtocol){try{const payload=jwt.verify(authProtocol.slice(5),jwtSecret);if(payload.role!=="admin"||!Number.isSafeInteger(Number(payload.id)))return null;const [[admin]]=await pool.execute("SELECT id FROM administradores WHERE id=? AND ativo=TRUE LIMIT 1",[Number(payload.id)]);return admin?{role:"admin",userId:Number(payload.id),expiresAt:Number(payload.exp||0)}:null}catch{return null}}
  const token=cookieValue(req.headers.cookie,"arruda_customer_session");if(!token)return null;
  try{const payload=jwt.verify(token,jwtSecret);if(payload.role!=="customer"||!Number.isSafeInteger(Number(payload.id))||!payload.jti)return null;const [[session]]=await pool.execute("SELECT s.jti FROM storefront_customer_sessions s INNER JOIN clientes c ON c.id=s.cliente_id WHERE s.jti=? AND s.cliente_id=? AND s.revoked_at IS NULL AND s.expires_at>UTC_TIMESTAMP() AND c.ativo=TRUE LIMIT 1",[String(payload.jti),Number(payload.id)]);return session?{role:"customer",userId:Number(payload.id),sessionJti:String(payload.jti)}:null}catch{return null}
 }
 async function deliverToAuthenticatedClient(client,message,event){
  try{
   if(client.auth?.role==="admin"){
    if(client.auth.expiresAt&&client.auth.expiresAt<=Math.floor(Date.now()/1000)){client.close(1008,"Session expired");return}
    const [[admin]]=await pool.execute("SELECT id FROM administradores WHERE id=? AND ativo=TRUE LIMIT 1",[client.auth.userId]);
    if(!admin){client.close(1008,"Session expired");return}
   }else if(client.auth?.role==="customer"&&Number(client.auth.userId)===Number(event.customerId)){
    const [[session]]=await pool.execute("SELECT s.jti FROM storefront_customer_sessions s INNER JOIN clientes c ON c.id=s.cliente_id WHERE s.jti=? AND s.cliente_id=? AND s.revoked_at IS NULL AND s.expires_at>UTC_TIMESTAMP() AND c.ativo=TRUE LIMIT 1",[client.auth.sessionJti,client.auth.userId]);
    if(!session){client.close(1008,"Session expired");return}
   }else return;
   if(client.readyState===WebSocket.OPEN)client.send(message);
  }catch{try{client.close(1011,"Temporary server error")}catch{}}
 }
 function publishOrderUpdate(event){
  const message=JSON.stringify({type:event.type||"order:updated",order:event.order});
  for(const wss of servers)for(const client of wss.clients){if(client.readyState===WebSocket.OPEN)void deliverToAuthenticatedClient(client,message,event)}
 }
 function attach(server){
  const wss=new WebSocketServer({noServer:true,maxPayload:1024,handleProtocols:protocols=>protocols.has("arruda-admin")?"arruda-admin":false});servers.add(wss);
  let detached=false;
  const heartbeat=setInterval(()=>{for(const ws of wss.clients){if(!ws.isAlive){ws.terminate();continue}ws.isAlive=false;ws.ping()}},30000);
  heartbeat.unref?.();
  const onServerClose=()=>{
   if(detached)return;detached=true;
   clearInterval(heartbeat);
   server.removeListener("upgrade",onUpgrade);
   servers.delete(wss);
   for(const client of wss.clients){client.removeAllListeners("pong");client.removeAllListeners("error");try{client.close(1001,"Server shutting down")}catch{}}
   try{wss.close()}catch{}
  };
  const onUpgrade=async(req,socket,head)=>{
   let pathname="";try{pathname=new URL(req.url,"http://localhost").pathname}catch{}
   if(pathname!=="/ws"){socket.destroy();return;}
   try{const originUrl=new URL(String(req.headers.origin||""));const allowed=new Set(["www.arrudaschocolates.com.br","arrudaschocolates.com.br","localhost","127.0.0.1"]);const configured=process.env.BASE_URL?new URL(process.env.BASE_URL).host:"";if(!allowed.has(originUrl.hostname)&&originUrl.host!==configured)throw new Error("origin")}catch{socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");socket.destroy();return}
   const protocols=new Set(String(req.headers["sec-websocket-protocol"]||"").split(",").map(v=>v.trim()).filter(Boolean));
   const auth=await authenticateSocket(req,protocols).catch(()=>null);
   if(!auth){socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");socket.destroy();return}
   wss.handleUpgrade(req,socket,head,ws=>{ws.auth=auth;wss.emit("connection",ws,req)});
  };
  server.on("upgrade",onUpgrade);
  server.once("close",onServerClose);
  wss.on("connection",ws=>{
   ws.isAlive=true;
   const onPong=()=>{ws.isAlive=true};
   const onError=()=>{};
   ws.on("pong",onPong);ws.on("error",onError);
   ws.once("close",()=>{ws.removeListener("pong",onPong);ws.removeListener("error",onError)});
  });
  wss.once("close",()=>{clearInterval(heartbeat);server.removeListener("upgrade",onUpgrade);server.removeListener("close",onServerClose);servers.delete(wss)});
 }
 return{attach,publishOrderUpdate};
};
