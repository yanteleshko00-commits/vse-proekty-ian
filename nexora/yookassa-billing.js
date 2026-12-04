import crypto from 'node:crypto';
export const plans=Object.freeze({mini:Object.freeze({amount:'99.00',credits:5}),pro:Object.freeze({amount:'299.00',credits:20}),max:Object.freeze({amount:'499.00',credits:50})});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const planFor=id=>typeof id==='string'&&Object.hasOwn(plans,id)?plans[id]:null;
const safeEqual=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function createBilling({env=process.env,authOrigin,fetchImpl=fetch}={}){
 const mode=env.YOOKASSA_MODE||'disabled',shop=env.YOOKASSA_SHOP_ID||'',key=env.YOOKASSA_SECRET_KEY||'',secret=env.PAYMENT_WEBHOOK_SECRET||'';
 const ownerId=env.YOOKASSA_PILOT_USER_ID||'';
 let origin='';
 try{const u=new URL(env.YOOKASSA_RETURN_ORIGIN||env.RENDER_EXTERNAL_URL||'');if(u.protocol==='https:'&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash)origin=u.origin;}catch{}
 const enabled=/^\d+$/.test(shop)&&secret.length>=32&&Boolean(origin)&&((mode==='test'&&key.startsWith('test_'))||(mode==='live'&&key.startsWith('live_')&&env.YOOKASSA_LIVE_APPROVED==='1'));
 function ready(){if(!enabled)throw fail(503,'Оплата пока не подключена.');}
 function canPurchase(userId){return enabled&&(mode==='test'||(uuid.test(ownerId)&&userId===ownerId));}
 async function verifyProvider(){ready();await provider('?limit=1',{method:'GET'});}
 async function verifyGrant(){
  ready();
  let r;try{r=await fetchImpl(authOrigin+'/v1/internal/payments/grant',{method:'POST',headers:{'Content-Type':'application/json','x-payment-webhook-secret':secret},body:'{}',redirect:'error',signal:AbortSignal.timeout(12000)});}catch{throw Object.assign(fail(503,'Учёт генераций недоступен.'),{diagnostic:'network_error'});}
  const d=await r.json().catch(()=>null);
  if(r.status!==400||d?.error!=='invalid_payment_event')throw Object.assign(fail(503,'Учёт генераций не подтверждён. Оплата недоступна.'),{diagnostic:'http_'+r.status});
 }
 async function preflight(){
  ready();if(mode!=='live')return;
  await verifyProvider();await verifyGrant();
 }
 function sign(userId,packageId,orderId){return crypto.createHmac('sha256',secret).update(JSON.stringify([shop,mode,userId,packageId,orderId])).digest('hex');}
 async function provider(path,options={}){
  ready();
  let response;
  try{response=await fetchImpl('https://api.yookassa.ru/v3/payments'+path,{...options,headers:{Authorization:'Basic '+Buffer.from(shop+':'+key).toString('base64'),'Content-Type':'application/json',...options.headers},redirect:'error',signal:AbortSignal.timeout(12000)});}catch{throw Object.assign(fail(502,'Сервис оплаты временно недоступен.'),{diagnostic:'network_error'});}
  if(!response.ok)throw Object.assign(fail(response.status===404?404:502,'Не удалось получить подтверждение от ЮKassa.'),{diagnostic:'http_'+response.status});
  try{return await response.json();}catch{throw Object.assign(fail(502,'Некорректный ответ сервиса оплаты.'),{diagnostic:'invalid_json'});}
 }
 function verified(p){
  const m=p?.metadata,plan=planFor(m?.packageId);
  if(!uuid.test(p?.id||'')||!uuid.test(m?.userId||'')||!uuid.test(m?.orderId||'')||!plan||
   m?.source!=='nexora-project-billing-v1'||String(p?.recipient?.account_id)!==shop||p?.test!==(mode==='test')||
   p?.amount?.currency!=='RUB'||p?.amount?.value!==plan.amount||!safeEqual(m?.signature,sign(m.userId,m.packageId,m.orderId)))return null;
  return {userId:m.userId,packageId:m.packageId,plan};
 }
 async function create(userId,packageId,orderId){
  ready();const plan=planFor(packageId);
  if(!plan||!uuid.test(userId||'')||!uuid.test(orderId||''))throw fail(400,'Некорректный тариф или номер заказа.');
  const metadata={source:'nexora-project-billing-v1',userId,packageId,orderId,signature:sign(userId,packageId,orderId)};
  const p=await provider('',{method:'POST',headers:{'Idempotence-Key':metadata.signature},body:JSON.stringify({amount:{value:plan.amount,currency:'RUB'},capture:true,confirmation:{type:'redirect',return_url:origin+'/billing.html?returned=1'},description:'NEXORA: '+plan.credits+' генераций',metadata})});
  if(!verified(p))throw fail(502,'Платёж не прошёл проверку.');
  const url=p.confirmation?.confirmation_url;
  if(p.status==='pending'){
   try{const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||!['yoomoney.ru','yookassa.ru'].some(h=>u.hostname===h||u.hostname.endsWith('.'+h)))throw Error();}catch{throw fail(502,'Некорректная ссылка на оплату.');}
  }
  return {id:p.id,status:p.status,confirmationUrl:p.status==='pending'?url:null,test:p.test};
 }
 async function read(id){if(!uuid.test(id||''))throw fail(400,'Некорректный номер платежа.');return provider('/'+id);}
 function refundedKopecks(p,info){
  if(p.refunded_amount==null)return 0;
  const {currency,value}=p.refunded_amount;
  if(currency!=='RUB'||typeof value!=='string'||!/^\d{1,6}\.\d{2}$/.test(value))throw fail(502,'Некорректная сумма возврата.');
  const [rub,kop]=value.split('.');const amount=Number(rub)*100+Number(kop);
  if(amount>Math.round(Number(info.plan.amount)*100))throw fail(502,'Возврат превышает сумму платежа.');
  return amount;
 }
 async function settle(p,info){
  if(p.status!=='succeeded'||p.paid!==true||!info)return false;
  if(mode==='test')return false; // Never issue usable credits for test money.
  let r;try{r=await fetchImpl(authOrigin+'/v1/internal/payments/grant',{method:'POST',headers:{'Content-Type':'application/json','x-payment-webhook-secret':secret},body:JSON.stringify({eventId:'yookassa:'+shop+':'+p.id,userId:info.userId,packageId:info.packageId,amountRub:Number(info.plan.amount),refundedKopecks:refundedKopecks(p,info)}),redirect:'error',signal:AbortSignal.timeout(12000)});}catch{throw fail(503,'Начисление временно недоступно.');}
  if(!r.ok)throw fail(503,'Начисление временно недоступно.');
  const data=await r.json().catch(()=>null);if(data?.ok!==true)throw fail(503,'Начисление не подтверждено.');
  return true;
 }
 async function status(userId,id){const p=await read(id),info=verified(p);if(!info||info.userId!==userId||p.id!==id)throw fail(404,'Платёж не найден.');const credited=await settle(p,info);return {id:p.id,status:p.status,credited,test:p.test,credits:info.plan.credits};}
 async function webhook(body){
  ready();if(body?.type!=='notification'||!['payment.succeeded','refund.succeeded'].includes(body.event))return;
  const refund=body.event==='refund.succeeded';const id=refund?body.object?.payment_id:body.object?.id;
  const p=await read(id);if(p.id!==id)throw fail(502,'Не совпадает номер платежа.');
  const info=verified(p);if(!info)return;
  if(p.status!=='succeeded'||p.paid!==true||refund&&refundedKopecks(p,info)===0)throw fail(503,'Платёж или возврат пока не подтверждён.');
  await settle(p,info);
 }
 let reconciling=false;
 async function reconcile({now=Date.now(),maxPages=5}={}){
  if(!enabled||mode!=='live'||reconciling)return {skipped:true};
  reconciling=true;let checked=0,failed=0,cursor=null;
  try{
   for(let page=0;page<maxPages;page++){
    const q=new URLSearchParams({limit:'100',status:'succeeded','created_at.gte':new Date(now-7*86400000).toISOString()});
    if(cursor)q.set('cursor',cursor);
    const list=await provider('?'+q.toString(),{method:'GET'});
    if(!Array.isArray(list?.items))throw fail(502,'Некорректный список платежей.');
    for(const p of list.items){const info=verified(p);if(!info||p.status!=='succeeded'||p.paid!==true)continue;try{await settle(p,info);checked++;}catch{failed++;}}
    cursor=typeof list.next_cursor==='string'&&list.next_cursor?list.next_cursor:null;
    if(!cursor)break;
   }
   return {checked,failed,truncated:Boolean(cursor)};
  }finally{reconciling=false;}
 }
 return {enabled,mode,origin,canPurchase,preflight,verifyProvider,verifyGrant,create,status,webhook,reconcile};
}
export function mountBilling(app,{billing,liveProjectAccount,takeRate,lobbyOnly=false}){
 const guard=fn=>async(req,res)=>{res.set('Cache-Control','no-store');try{await fn(req,res);}catch(e){res.status(Number.isInteger(e.status)&&e.status>=400&&e.status<=599?e.status:503).json({error:e.status?e.message:'Оплата временно недоступна.'});}};
 app.get('/api/billing/config',guard(async(_req,res)=>res.json({enabled:billing.enabled&&!lobbyOnly,test:billing.mode==='test',plans})));
 app.post('/api/billing/create',guard(async(req,res)=>{
  if(lobbyOnly)throw fail(403,'Откройте оплату в NEXORA Lobby.');
  if(!billing.enabled)throw fail(503,'Оплата пока не подключена.');
  if(req.get('origin')!==billing.origin||!req.is('application/json'))throw fail(403,'Запрос отклонён.');
  const {user}=await liveProjectAccount(req);
  if(!takeRate('billing:create:'+user.id,5,60000))throw fail(429,'Слишком много попыток.');
  if(!billing.canPurchase(user.id))throw fail(403,'Покупка пока доступна только владельцу.');
  await billing.preflight();
  res.json(await billing.create(user.id,req.body?.packageId,req.body?.orderId));
 }));
 app.get('/api/billing/preflight',guard(async(req,res)=>{
  const {user}=await liveProjectAccount(req);
  if(!billing.canPurchase(user.id))throw fail(403,'Проверка доступна только владельцу.');
  if(!takeRate('billing:preflight:'+user.id,3,60000))throw fail(429,'Слишком много попыток.');
  await billing.preflight();res.json({ok:true,test:billing.mode==='test'});
 }));
 app.get('/api/billing/status/:id',guard(async(req,res)=>{
  if(!billing.enabled)throw fail(503,'Оплата пока не подключена.');
  const {user}=await liveProjectAccount(req);
  if(!takeRate('billing:status:'+user.id,20,60000))throw fail(429,'Слишком много попыток.');
  res.json(await billing.status(user.id,req.params.id));
 }));
 app.post('/api/billing/yookassa/webhook',guard(async(req,res)=>{await billing.webhook(req.body);res.sendStatus(200);}));
}

 // Optional startup diagnostic. Does not enable checkout or create payments.
 export async function verifyBillingReadiness({env=process.env,authOrigin,fetchImpl=fetch,log=console.info}={}){
  if(env.YOOKASSA_READINESS_CHECK!=='1')return null;
  const probe=createBilling({env:{...env,YOOKASSA_MODE:'live',YOOKASSA_LIVE_APPROVED:'1'},authOrigin,fetchImpl});
  if(!probe.enabled){log('[billing-readiness] missing or invalid configuration');return false;}
  const results=await Promise.allSettled([probe.verifyProvider(),probe.verifyGrant()]);
  for(const [i,name] of ['provider','grant'].entries()){
   const r=results[i],detail=r.status==='fulfilled'?'ok':r.reason?.diagnostic;
   const safe=typeof detail==='string'&&/^(ok|network_error|invalid_json|http_[1-5][0-9]{2})$/.test(detail)?detail:'unknown_error';
   log('[billing-readiness] '+name+'='+safe+'; no payment created');
  }
  return results.every(r=>r.status==='fulfilled');
 }
