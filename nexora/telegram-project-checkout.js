// Isolated project payment adapter. Not wired to production or web billing.
// Caller must supply an authenticated, durable order that owns the retained project.
import {createHmac,timingSafeEqual} from 'node:crypto';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const amount='299.00',source='nexora-telegram-project-v1';
const fail=(message,status=503)=>Object.assign(new Error(message),{status});
export function createTelegramProjectCheckout({env=process.env,fetcher=fetch}={}){
 const shop=String(env.YOOKASSA_SHOP_ID||''),key=String(env.YOOKASSA_SECRET_KEY||''),secret=String(env.PAYMENT_WEBHOOK_SECRET||'');
 const mode=env.YOOKASSA_MODE;
 const bot=String(env.NEXORA_TELEGRAM_CHECKOUT_BOT||'');
 const enabled=env.NEXORA_TELEGRAM_PROJECT_CHECKOUT==='1'&&/^\d+$/.test(shop)&&secret.length>=32&&/^[a-zA-Z0-9_]{5,32}$/.test(bot)&&((mode==='test'&&key.startsWith('test_'))||(mode==='live'&&key.startsWith('live_')&&env.YOOKASSA_LIVE_APPROVED==='1'));
 function requireOrder(order){
  if(!enabled)throw fail('Checkout disabled');
  if(!uuid.test(order?.id||'')||!uuid.test(order?.userId||'')||!uuid.test(order?.projectId||''))throw fail('Invalid order',400);
 }
 function signature(o){return createHmac('sha256',secret).update(JSON.stringify([source,shop,mode,o.id,o.userId,o.projectId,amount])).digest('hex');}
 function equal(a,b){return typeof a==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));}
 async function provider(path,options={}){
  const r=await fetcher('https://api.yookassa.ru/v3/payments'+path,{...options,headers:{Authorization:'Basic '+Buffer.from(shop+':'+key).toString('base64'),'Content-Type':'application/json',...options.headers},redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw fail('Payment provider unavailable',502);
  return r.json();
 }
 function verify(p,o){
  const m=p?.metadata;
  if(!uuid.test(p?.id||'')||p.amount?.value!==amount||p.amount?.currency!=='RUB'||p.test!==(mode==='test')||String(p.recipient?.account_id)!==shop||m?.source!==source||m.orderId!==o.id||m.userId!==o.userId||m.projectId!==o.projectId||!equal(m.signature,signature(o)))throw fail('Payment does not belong to this order',403);
  return p;
 }
 function result(p){
  let url=null;
  if(p.status==='pending'&&p.confirmation?.confirmation_url){
   const u=new URL(p.confirmation.confirmation_url);
   if(u.protocol!=='https:'||u.username||u.password||!['yookassa.ru','yoomoney.ru'].some(h=>u.hostname===h||u.hostname.endsWith('.'+h)))throw fail('Invalid confirmation URL',502);
   url=u.href;
  }
  return {paymentId:p.id,status:p.status,confirmationUrl:url,paid:mode==='live'&&p.status==='succeeded'&&p.paid===true&&(!p.refunded_amount||(p.refunded_amount.currency==='RUB'&&p.refunded_amount.value==='0.00'))};
 }
 async function create(order){
  requireOrder(order);
  // Existing payment must always be reused; a cancelled order requires an explicit new order.
  if(order.paymentId)return status(order);
  const sig=signature(order);
  const p=await provider('',{method:'POST',headers:{'Idempotence-Key':sig},body:JSON.stringify({amount:{value:amount,currency:'RUB'},capture:true,confirmation:{type:'redirect',return_url:'https://t.me/'+bot+'?start=order_'+order.id},description:'NEXORA: индивидуальный проект',metadata:{source,orderId:order.id,userId:order.userId,projectId:order.projectId,signature:sig}})});
  return result(verify(p,order));
 }
 async function status(order){
  requireOrder(order);
  if(!uuid.test(order.paymentId||''))throw fail('Invalid payment ID',400);
  const p=await provider('/'+order.paymentId,{method:'GET'});
  if(p?.id!==order.paymentId)throw fail('Payment ID mismatch',403);
  return result(verify(p,order));
 }
 return {enabled,create,status};
}
