// Separate Telegram-only checkout. No package credits or web login are involved.
import {createHmac,timingSafeEqual} from 'node:crypto';
import {mkdir,readFile,writeFile,rename,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {serialize,deserialize} from 'node:v8';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const tg=x=>Number.isSafeInteger(x)&&x>0;
const err=(status,code='telegram_project_error')=>Object.assign(Error(code),{status,code});
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length>0&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const topicOf=x=>typeof x==='string'?x.trim().slice(0,180):'';
const amt='299.00',source='nexora-telegram-project-v1';
export function createTelegramProjectPayment({env=process.env,fetcher=fetch}={}){
 const shop=env.YOOKASSA_SHOP_ID||'',key=env.YOOKASSA_SECRET_KEY||'',secret=env.PAYMENT_WEBHOOK_SECRET||'';
 const enabled=env.YOOKASSA_MODE==='live'&&env.YOOKASSA_LIVE_APPROVED==='1'&&env.YOOKASSA_PUBLIC_PURCHASES==='1'&&/^\d+$/.test(shop)&&key.startsWith('live_')&&secret.length>=32;
 const sign=(chat,order,topic)=>createHmac('sha256',secret).update(JSON.stringify([source,shop,amt,chat,order,topic])).digest('hex');
 async function request(path,options={}){
  if(!enabled)throw err(503);
  const r=await fetcher('https://api.yookassa.ru/v3/payments'+path,{...options,headers:{Authorization:'Basic '+Buffer.from(shop+':'+key).toString('base64'),'Content-Type':'application/json',...options.headers},redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw err(r.status===404?404:502);return r.json();
 }
 function verify(p,chat){
  const m=p?.metadata;
  if(!tg(chat)||!uuid.test(p?.id||'')||m?.source!==source||m.chat!==String(chat)||!uuid.test(m.order||'')||!m.topic||topicOf(m.topic)!==m.topic||!equal(m.sig,sign(chat,m.order,m.topic))||p.test!==false||String(p.recipient?.account_id)!==shop||p.amount?.currency!=='RUB'||p.amount?.value!==amt)throw err(404);
  const paid=p.status==='succeeded'&&p.paid===true&&(!p.refunded_amount||(p.refunded_amount.currency==='RUB'&&Number(p.refunded_amount.value)===0));
  return {id:p.id,order:m.order,topic:m.topic,status:p.status,paid};
 }
 async function create(chat,order,topic,bot,previous){
  if(!tg(chat)||!uuid.test(order)||topicOf(topic)!==topic||topic.length<2||!/^[A-Za-z0-9_]{5,32}$/.test(bot||''))throw err(400);
  const sig=sign(chat,order,topic);
  let idempotenceKey=sig;
  if(previous){const old=await status(chat,previous);if(old.order!==order||old.topic!==topic||old.status!=='canceled')throw err(409);idempotenceKey=createHmac('sha256',secret).update(sig+':'+previous).digest('hex');}
  const p=await request('',{method:'POST',headers:{'Idempotence-Key':idempotenceKey},body:JSON.stringify({amount:{value:amt,currency:'RUB'},capture:true,confirmation:{type:'redirect',return_url:'https://t.me/'+bot},description:'NEXORA: школьный проект в Telegram',metadata:{source,chat:String(chat),order,topic,sig}})});
  const info=verify(p,chat);if(info.order!==order||info.topic!==topic)throw err(502);
  let url=null;if(p.status==='pending'){try{const u=new URL(p.confirmation?.confirmation_url);if(u.protocol!=='https:'||u.username||u.password||!['yoomoney.ru','yookassa.ru'].some(h=>u.hostname===h||u.hostname.endsWith('.'+h)))throw Error();url=u.href;}catch{throw err(502);}}
  return {...info,url};
 }
 async function status(chat,id){if(!tg(chat)||!uuid.test(id||''))throw err(400);const p=await request('/'+id);if(p.id!==id)throw err(502);return verify(p,chat);}
 return {enabled,create,status};
}
const esc=s=>String(s||'').replace(/[<>&"']/g,x=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[x]));
function lines(text,max=52){const out=[];let line='';for(const word of String(text||'').split(/\s+/)){if(line.length+word.length>max){out.push(line);line='';}line+=(line?' ':'')+word;}if(line)out.push(line);return out.slice(0,9);}
async function card(sharp,title,heading,body){
 const rows=lines(body).map((l,i)=>'<text x="54" y="'+(165+i*28)+'" font-size="21" fill="#24354c">'+esc(l)+'</text>').join('');
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="720" height="440"><rect width="720" height="440" fill="#e7edf7"/><rect x="18" y="18" width="684" height="404" rx="20" fill="white"/><g font-family="DejaVu Sans,sans-serif"><text x="54" y="68" font-size="23" fill="#315edb">'+esc(title)+'</text><text x="54" y="112" font-size="26" fill="#17243a">'+esc(String(heading||'').slice(0,46))+'</text>'+rows+'</g></svg>';
 return sharp(Buffer.from(svg)).blur(13).jpeg({quality:76}).toBuffer();
}
export async function makeLockedPreviews(result,sharp){
 const p=result?.project,slide=p?.slides?.[1]||p?.slides?.[0],product=result?.files?.find(f=>f.name==='Итоговый_продукт.png');
 if(!p?.projectContent||!slide||!product?.base64)throw err(502);
 const text=await card(sharp,'Текст проекта',p.title,[p.projectContent.goal,p.projectContent.relevance,p.projectContent.theory?.[0]?.text].filter(Boolean).join(' '));
 const presentation=await card(sharp,'Презентация',slide.title,[slide.subtitle,slide.body,...(Array.isArray(slide.bullets)?slide.bullets:[])].filter(Boolean).join(' '));
 const raw=sharp(Buffer.from(product.base64,'base64'));const meta=await raw.metadata();
 // First panel of a landscape booklet; only raster pixels, never the clear original.
 const region=/буклет/i.test(p.product?.format||'')&&meta.width>meta.height?raw.extract({left:0,top:0,width:Math.floor(meta.width/3),height:meta.height}):raw;
 const material=await region.resize({width:720,height:700,fit:'inside',withoutEnlargement:true}).blur(18).jpeg({quality:76}).toBuffer();
 return [text,presentation,material].map((b,i)=>({name:['Текст проекта','Презентация','Итоговый продукт'][i],base64:b.toString('base64')}));
}
// No public/gateway routes: trusted lobby only, with existing server-to-server billing key.
export function mountTelegramProjectCheckout(app,{generateProject,personalizeDraft,sharp,env=process.env,fetcher=fetch,now=Date.now}){
 const payment=createTelegramProjectPayment({env,fetcher}),jobs=new Map(),rates=new Map(),readyOrders=new Map();let running=0;
 const secret=env.NEXORA_LOBBY_BILLING_KEY||'';
 const directory=env.NEXORA_TELEGRAM_ORDER_DIR||join(tmpdir(),'nexora-telegram-paid-projects');
 const configured=env.NEXORA_TELEGRAM_PROJECT_CHECKOUT==='1'&&env.NEXORA_LOBBY_BILLING_ONLY==='1'&&secret.length>=32;
 if(env.NEXORA_TELEGRAM_PROJECT_CHECKOUT==='1')console.info('[telegram-project-readiness] endpoint='+configured+' checkout='+payment.enabled);
 const fileFor=id=>join(directory,id+'.json');
 const draftFor=id=>join(directory,id+'.draft');
 const readyFor=id=>join(directory,id+'.ready.json');
 const orderTtl=24*60*60*1000;
 async function saveReady(id,j){const record={chat:j.chat,topic:j.topic,created:now()};await mkdir(directory,{recursive:true,mode:0o700});const target=readyFor(id);await writeFile(target+'.tmp',JSON.stringify(record),{mode:0o600});await rename(target+'.tmp',target);readyOrders.set(id,record);}
 async function readyTopic(id,chat){let r=readyOrders.get(id);if(!r){try{r=JSON.parse(await readFile(readyFor(id),'utf8'));}catch{throw err(404);}}if(!r||r.chat!==chat||!Number.isFinite(r.created)||now()-r.created>=orderTtl||topicOf(r.topic)!==r.topic)throw err(404);readyOrders.set(id,r);return r.topic;}
 async function saveDraft(id,j,plan){
  const data=serialize({chat:j.chat,topic:j.topic,plan});if(data.length>48*1024*1024)throw err(502);
  await mkdir(directory,{recursive:true,mode:0o700});
  const target=draftFor(id),tmp=target+'.tmp';await writeFile(tmp,data,{mode:0o600});await rename(tmp,target);j.draftFile=target;
 }
 async function cachedDraft(id,chat,topic){try{const d=deserialize(await readFile(draftFor(id)));return d.chat===chat&&d.topic===topic?d.plan:null;}catch{return null;}}
 async function saveFinal(id,j,files){
  const data=JSON.stringify({chat:j.chat,topic:j.topic,files});if(Buffer.byteLength(data)>64*1024*1024)throw err(502);
  await mkdir(directory,{recursive:true,mode:0o700});
  const target=fileFor(id),tmp=target+'.tmp';await writeFile(tmp,data,{mode:0o600});await rename(tmp,target);j.file=target;
 }
 async function cachedFinal(id,chat){
  try{const data=JSON.parse(await readFile(fileFor(id),'utf8'));if(data.chat!==chat||!Array.isArray(data.files)||!data.files.length)return null;return data.files;}catch{return null;}
 }
 function prune(){for(const [k,v] of jobs)if(v.status!=='running'&&now()-v.updated>3600000){jobs.delete(k);if(v.file&&!env.NEXORA_TELEGRAM_ORDER_DIR)void rm(v.file,{force:true}).catch(()=>{});if(v.draftFile&&v.status!=='completed'&&!env.NEXORA_TELEGRAM_ORDER_DIR)void rm(v.draftFile,{force:true}).catch(()=>{});}for(const [k,v] of rates)if(now()-v.at>3600000)rates.delete(k);for(const [id,r] of readyOrders)if(now()-r.created>=orderTtl){readyOrders.delete(id);void rm(readyFor(id),{force:true}).catch(()=>{});if(!env.NEXORA_TELEGRAM_ORDER_DIR)void rm(draftFor(id),{force:true}).catch(()=>{});}}
 function rate(chat){const r=rates.get(chat)||{at:now(),n:0};if(++r.n>2)throw err(429);rates.set(chat,r);}
 function start(key,chat,topic,params,preview,order){
  const existing=jobs.get(key);if(existing){if(existing.chat!==chat||existing.topic!==topic)throw err(404);if(existing.status!=='failed')return existing;}
  if(running>=1||jobs.size>=20)throw err(429);
  if(preview&&!existing)rate(chat);
  const j={chat,topic,status:'running',progress:0,message:'Готовим проект',updated:now()};jobs.set(key,j);running++;
  const progress=(n,_s,m)=>{j.progress=n;j.message=m;j.updated=now();};
  void Promise.resolve().then(async()=>{
   const body={topic,slidesCount:12,style:'',productType:'',...params};
   const draft=!preview&&order&&typeof personalizeDraft==='function'&&!params.extraRequirements?await cachedDraft(order,chat,topic):null;
   if(draft)return personalizeDraft(draft,body,progress);
   return generateProject(body,progress,preview?plan=>saveDraft(key.slice(2),j,plan):undefined);
  })
   .then(async r=>{if(preview){j.previews=await makeLockedPreviews(r,sharp);await saveReady(key.slice(2),j);}else{if(!r.files?.length)throw err(502);await saveFinal(key.slice(2),j,r.files);}j.status='completed';j.progress=100;j.message='Материалы готовы';})
   .catch(e=>{console.warn('[telegram-project-generation]',preview?'preview':'final',Number(e?.status)||500,e?.name||'Error');j.status='failed';j.message='Не удалось завершить генерацию';}).finally(()=>{j.updated=now();running--;});
  return j;
 }
 const statusOf=async(j,preview)=>({status:j.status,progress:j.progress,message:j.message,...(j.status==='completed'?(preview?{previews:j.previews}:{files:JSON.parse(await readFile(j.file,'utf8')).files}):{})});
 const lookup=(key,chat)=>{const j=jobs.get(key);if(!j||j.chat!==chat)throw err(404);return j;};
 app.post('/internal/telegram-project',async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{
   if(!configured)throw err(503,'checkout_endpoint_disabled');
   if(!equal(req.get('x-nexora-billing-key'),secret)||!req.is('application/json'))throw err(403,'checkout_auth_failed');
   const {action,chat,order,id,bot,previous}=req.body||{};
   if(action==='health')return res.json({ok:true,paymentEnabled:payment.enabled});
   if(!tg(chat))throw err(400);
   if(!action?.startsWith('preview-')&&!payment.enabled)throw err(503,'payment_not_configured');
   prune();
   if(action==='preview-start'){const topic=topicOf(req.body.topic);if(!uuid.test(order||'')||topic.length<2)throw err(400);return res.json(await statusOf(start('p:'+order,chat,topic,{},true),true));}
   if(action==='preview-status'){if(!uuid.test(order||''))throw err(400);return res.json(await statusOf(lookup('p:'+order,chat),true));}
   if(action==='pay'){if(!uuid.test(order||''))throw err(400);const topic=await readyTopic(order,chat);return res.json(await payment.create(chat,order,topic,bot,previous));}
   if(action==='payment-status')return res.json(await payment.status(chat,id));
   if(action==='final-start'){
    const p=await payment.status(chat,id);if(!p.paid)throw err(402);
    const saved=await cachedFinal(id,chat);if(saved)return res.json({status:'completed',progress:100,files:saved});
    const q=req.body.params||{},bounded=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
    const params={firstName:bounded(q.firstName,60),lastName:bounded(q.lastName,60),className:bounded(q.className,30),school:bounded(q.school,100),extraRequirements:bounded(q.extraRequirements,1200)};
    return res.json(await statusOf(start('f:'+id,chat,p.topic,params,false,p.order),false));
   }
   if(action==='final-status'){
    if(!uuid.test(id||''))throw err(400);
    const j=jobs.get('f:'+id);if(j&&j.chat!==chat)throw err(404);
    if(j&&j.status!=='completed')return res.json(await statusOf(j,false));
    const p=await payment.status(chat,id);if(!p.paid)throw err(402);
    const saved=await cachedFinal(id,chat);if(saved)return res.json({status:'completed',progress:100,files:saved});
    throw err(404);
   }
   throw err(400);
  }catch(e){const status=Number.isInteger(e.status)&&e.status>=400&&e.status<=599?e.status:503;const code=typeof e.code==='string'&&/^[a-z_]{1,60}$/.test(e.code)?e.code:'telegram_project_unavailable';console.warn('[telegram-project-endpoint]',status,code);return res.status(status).json({error:code});}
 });
}
