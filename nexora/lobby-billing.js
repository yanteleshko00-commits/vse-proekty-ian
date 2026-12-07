import crypto from 'node:crypto';
import {plans} from './yookassa-billing.js';
import {projectPrices} from './project-prices.js';

const lobbyOrigin='https://nexora-lobby.onrender.com';
const backendOrigin='https://vse-proekty-ian.onrender.com';
const relayPath='/internal/lobby-billing';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const error=(status,message)=>Object.assign(Error(message),{status});
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length>=32&&Buffer.byteLength(a)===Buffer.byteLength(b)&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
export const lobbyBillingEnabled=(env=process.env)=>env.RENDER==='true'&&env.NEXORA_LOBBY_BILLING==='1'&&String(env.NEXORA_LOBBY_BILLING_KEY||'').length>=32;
export const lobbyBillingOnly=(env=process.env)=>env.RENDER==='true'&&env.NEXORA_LOBBY_BILLING_ONLY==='1';
function safeError(e){return {status:Number.isInteger(e.status)&&e.status>=400&&e.status<=599?e.status:503,error:e.status?e.message:'Оплата временно недоступна.'};}
export function mountLobbyBillingRelay(app,{billing,projectAuthCall,takeRate,env=process.env}){
 app.post(relayPath,async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{
   if(!lobbyBillingOnly(env)||!equal(req.get('x-nexora-billing-key'),env.NEXORA_LOBBY_BILLING_KEY)||!req.is('application/json'))throw error(403,'Запрос отклонён.');
   const {action,userId,sessionId,packageId,orderId,id}=req.body||{};
   if(action==='config')return res.json({enabled:billing.enabled&&billing.origin===lobbyOrigin,test:billing.mode==='test',plans,projectPrices,projectCheckoutEnabled:false});
   if(!billing.enabled||billing.origin!==lobbyOrigin)throw error(503,'Оплата NEXORA ещё не готова.');
   if(action==='admin-payments'){
    return res.json(await billing.adminPayments(id,req.body?.cursor));
   }
   if(!['preflight','create','status'].includes(action)||!uuid.test(userId||'')||!uuid.test(sessionId||''))throw error(400,'Некорректный запрос.');
   if(!takeRate('lobby-billing:'+action+':'+userId,action==='create'?5:action==='preflight'?3:20,60000))throw error(429,'Слишком много попыток.');
   const live=await projectAuthCall('/v1/internal/session/validate',{userId,sessionId});
   if(live?.user?.id!==userId)throw error(401,'Войдите в NEXORA ID.');
   if(!billing.canPurchase(userId))throw error(403,'Покупка пока доступна только владельцу.');
   if(action==='status')return res.json(await billing.status(userId,id));
   if(action==='create'&&packageId==='winter'){
    const access=await projectAuthCall('/v1/internal/winter/access',{userId,sessionId});
    if(access?.unlocked)return res.json({alreadyUnlocked:true});
   }
   await billing.preflight(action==='create'?packageId:undefined);
   if(action==='preflight')return res.json({ok:true,test:billing.mode==='test'});
   return res.json(await billing.create(userId,packageId,orderId));
  }catch(e){const f=safeError(e);return res.status(f.status).json({error:f.error});}
 });
}
export async function handleLobbyBilling(req,res,url,{readSession,readJson,send,env=process.env,fetchImpl=fetch}){
 const path=url.pathname;
 const status=/^\/api\/billing\/status\/([a-f0-9-]{36})$/i.exec(path);
 const action=path==='/api/billing/config'?'config':path==='/api/billing/preflight'?'preflight':path==='/api/billing/create'?'create':status?'status':null;
 if(!action)return false;
 const json=(status,data)=>send(res,status,JSON.stringify(data),{'Content-Type':'application/json; charset=utf-8'});
 try{
  if(!lobbyBillingEnabled(env))throw error(503,'Оплата пока не подключена.');
  if(req.method!==(action==='create'?'POST':'GET'))throw error(405,'Метод не поддерживается.');
  let payload={action};
  if(action!=='config'){
   const account=readSession(req);
   if(!uuid.test(account?.id||'')||!uuid.test(account?.sessionId||''))throw error(401,'Войдите в NEXORA ID.');
   payload={action,userId:account.id,sessionId:account.sessionId};
  }
  if(action==='create'){
   if(req.headers.origin!==lobbyOrigin||!String(req.headers['content-type']||'').startsWith('application/json'))throw error(403,'Запрос отклонён.');
   let body;try{body=await readJson(req,2048);}catch{throw error(400,'Некорректный запрос.');}
   payload.packageId=body?.packageId;payload.orderId=body?.orderId;
  }
  if(action==='status')payload.id=status[1];
  const r=await fetchImpl(backendOrigin+relayPath,{method:'POST',headers:{'Content-Type':'application/json','x-nexora-billing-key':env.NEXORA_LOBBY_BILLING_KEY},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(45000)});
  const d=await r.json().catch(()=>null);
  if(!d||typeof d!=='object')throw error(502,'Оплата временно недоступна.');
  json(r.status,d);
 }catch(e){const f=safeError(e);json(f.status,{error:f.error});}
 return true;
}
