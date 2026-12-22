// Separate Telegram-only checkout. No package credits or web login are involved.
import {completeTelegramFiles} from './telegram-project-standard.js';
import {mountPaidEditor} from './paid-project-editor.js';
import {mountExampleCatalog} from './project-example-catalog.js';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {mkdir,readFile,writeFile,rename,rm,readdir,stat} from 'node:fs/promises';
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
 async function create(chat,order,topic,bot){
  if(!tg(chat)||!uuid.test(order)||topicOf(topic)!==topic||topic.length<2||!/^[A-Za-z0-9_]{5,32}$/.test(bot||''))throw err(400);
  const sig=sign(chat,order,topic);
  const p=await request('',{method:'POST',headers:{'Idempotence-Key':sig},body:JSON.stringify({amount:{value:amt,currency:'RUB'},capture:true,confirmation:{type:'redirect',return_url:'https://t.me/'+bot},description:'NEXORA: школьный проект в Telegram',metadata:{source,chat:String(chat),order,topic,sig}})});
  const info=verify(p,chat);if(info.order!==order||info.topic!==topic)throw err(502);
  let url=null;if(p.status==='pending'){try{const u=new URL(p.confirmation?.confirmation_url);if(u.protocol!=='https:'||u.username||u.password||!['yoomoney.ru','yookassa.ru'].some(h=>u.hostname===h||u.hostname.endsWith('.'+h)))throw Error();url=u.href;}catch{throw err(502);}}
  return {...info,url};
 }
 async function status(chat,id){if(!tg(chat)||!uuid.test(id||''))throw err(400);const p=await request('/'+id);if(p.id!==id)throw err(502);return verify(p,chat);}
 // Read-only check of the actual shop. Never create a test invoice on live credentials.
 async function checkShop(){
  if(!enabled)return 'not_configured';
  try{
   const r=await fetcher('https://api.yookassa.ru/v3/me',{method:'GET',redirect:'error',
    headers:{Authorization:'Basic '+Buffer.from(shop+':'+key).toString('base64')},
    signal:AbortSignal.timeout(8000)});
   if(!r.ok)return [401,403].includes(r.status)?'auth_failed':'unavailable';
   const account=await r.json();
   if(String(account?.account_id)!==shop||account.test!==false)return 'wrong_shop';
   return account.status==='enabled'?'verified':'not_enabled';
  }catch{return 'unavailable';}
 }
 return {enabled,create,status,checkShop};
}
// No public/gateway routes: trusted lobby only, with existing server-to-server billing key.
export function mountTelegramProjectCheckout(app,{generateProject,personalizeDraft,rebuildEditedProject,sharp,env=process.env,fetcher=fetch,now=Date.now,stageTimeoutMs=240000}){
 const payment=createTelegramProjectPayment({env,fetcher}),jobs=new Map(),rates=new Map();let running=0;
 const secret=env.NEXORA_LOBBY_BILLING_KEY||'';
 const directory=env.NEXORA_TELEGRAM_ORDER_DIR||join(tmpdir(),'nexora-telegram-paid-projects');
 const configured=env.NEXORA_TELEGRAM_PROJECT_CHECKOUT==='1'&&env.NEXORA_LOBBY_BILLING_ONLY==='1'&&secret.length>=32;
 if(env.NEXORA_TELEGRAM_PROJECT_CHECKOUT==='1')console.info('[telegram-project-readiness] endpoint='+configured+' checkout='+payment.enabled);
 if(configured&&env.NEXORA_AMVERA_BOT==='1'&&payment.enabled){
  void payment.checkShop().then(status=>console.info('[telegram-project] shop='+status));
 }
 // Only keep the last preview per private chat. A restart loses the job map,
 // but the user can still explicitly retry or reopen a completed payment offer.
 const resumePath=chat=>join(directory,String(chat)+'.preview');
 if(configured&&env.NEXORA_AMVERA_BOT==='1'){
  // Delete expired resume metadata separately from paid drafts and editor files.
  const clean=async()=>{
   for(const name of await readdir(directory).catch(()=>[])){
    if(!/^\d+\.preview$/.test(name))continue;
    const path=join(directory,name);
    const info=await stat(path).catch(()=>null);
    if(info&&now()-info.mtimeMs>3600000)await rm(path,{force:true}).catch(()=>{});
   }
  };
  void clean();
  setInterval(clean,3600000).unref();
 }
 async function remember(j,ready){
  if(env.NEXORA_AMVERA_BOT!=='1')return;
  const path=resumePath(j.chat),tmp=path+'.'+j.id+'.tmp';
  await mkdir(directory,{recursive:true,mode:0o700});
  await writeFile(tmp,JSON.stringify({order:j.id,topic:j.topic,at:now(),ready}),{mode:0o600});
  await rename(tmp,path);
 }
 async function resume(chat,order){
  if(env.NEXORA_AMVERA_BOT!=='1'||!uuid.test(order||''))throw err(404);
  const record=await readFile(resumePath(chat),'utf8').then(JSON.parse).catch(()=>null);
  if(!record||record.order!==order||now()-record.at>3600000||!topicOf(record.topic))throw err(404);
  if(record.ready&&!await cachedDraft(order,chat,record.topic))throw err(409,'telegram_draft_missing');
  return {topic:record.topic,ready:record.ready===true};
 }
 const fileFor=id=>join(directory,id+'.json');
 const draftFor=id=>join(directory,id+'.draft');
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
 const editor=mountPaidEditor(app,{directory,secret,payment,cachedFinal,rebuild:rebuildEditedProject,enabled:configured&&payment.enabled&&typeof rebuildEditedProject==='function',now});
 const catalog=mountExampleCatalog(app,{directory,generateProject,personalizeDraft,now});
 // Prepare the two curated demonstrations on the configured checkout service only.
 // No paid customer data is used. A bounded worker stops when both files exist.
 if(configured&&env.RENDER==='true'){
  const until=now()+20*60*1000;let checking=false;
  const seed=setInterval(async()=>{if(checking)return;checking=true;try{if(now()>=until){clearInterval(seed);return;}const ready=await catalog.prepare(running===0);if(ready.items.length>=2)clearInterval(seed);}catch(e){console.warn('[catalog-seed]',e?.name||'Error');}finally{checking=false;}},20000);
  seed.unref();
 }
 const completed=async(id,chat,files)=>({status:'completed',progress:100,files,editorUrl:await editor.link(id,chat)});
 function prune(){for(const [k,v] of jobs)if(v.status!=='running'&&now()-v.updated>3600000){jobs.delete(k);/* Paid files remain for the editor until the deployment's storage is reset. *//* Keep the original draft available after the in-memory preview expires. */}for(const [k,v] of rates)if(now()-v.at>3600000)rates.delete(k);}
 function rate(chat){const r=rates.get(chat)||{at:now(),n:0};if(++r.n>2)throw err(429);rates.set(chat,r);}
 function start(key,chat,topic,params,preview,draft){
  const existing=jobs.get(key);if(existing){if(existing.chat!==chat||existing.topic!==topic)throw err(404);if(existing.status!=='failed')return existing;}
  if(running>=1||catalog.isRunning()||(!existing&&jobs.size>=20))throw err(429);
  if(preview&&!existing)rate(chat);
  const j={id:key.slice(2),chat,topic,status:'running',progress:0,message:'Готовим проект',updated:now()};jobs.set(key,j);running++;
  // A stalled provider must not permanently occupy the sole generation slot.
  // Ignore late results, including callbacks from an earlier attempt with the same order.
  let timer,expire,expired=false;
  const deadline=new Promise((_,reject)=>{expire=reject;});
  function arm(){
   clearTimeout(timer);
   timer=setTimeout(()=>{
    expired=true;
    console.warn('[telegram-project-timeout]',preview?'preview':'final',j.progress);
    expire(err(504,'generation_timeout'));
   },stageTimeoutMs);
   timer.unref();
  }
  function guard(){if(expired||jobs.get(key)!==j||j.status!=='running')throw err(504,'generation_timeout');}
  const progress=(n,_s,m)=>{
   guard();
   if(n>j.progress)arm();
   j.progress=n;j.message=m;j.updated=now();
  };
  arm();
  const work=Promise.resolve().then(async()=>{
   const body={topic,slidesCount:12,style:'',productType:'',...params};
   if(!preview){
    if(!draft||typeof personalizeDraft!=='function')throw err(409,'telegram_draft_missing');
    return personalizeDraft(draft,body,progress);
   }
   await remember(j,false);
   guard();
   return generateProject(body,progress,plan=>{guard();return saveDraft(key.slice(2),j,plan);});
  });
  void Promise.race([work,deadline])
   .then(async r=>{clearTimeout(timer);guard();if(preview){if(!Array.isArray(r.lockedFiles)||!completeTelegramFiles(r.lockedFiles,'blur',env.NEXORA_AMVERA_BOT==='1')||r.lockedFiles.some(f=>!/_blur\.(pdf|docx|pptx|png|zip)$/i.test(f.name)||!f.base64))throw err(502);await remember(j,true);j.lockedFiles=r.lockedFiles;}else{if(!completeTelegramFiles(r.files,'no_blur'))throw err(502);await saveFinal(key.slice(2),j,r.files);try{await editor.initialize(key.slice(2),j.chat,draft);}catch(e){console.warn('[paid-editor-initialize]',e?.name||'Error');}}j.status='completed';j.progress=100;j.message='Материалы готовы';})
   .catch(e=>{console.warn('[telegram-project-generation]',preview?'preview':'final',Number(e?.status)||500,e?.name||'Error');j.status='failed';j.message='Не удалось завершить генерацию';}).finally(()=>{clearTimeout(timer);j.updated=now();running--;});
  return j;
 }
 const statusOf=async(j,preview)=>({status:j.status,progress:j.progress,message:j.message,...(j.status==='completed'?(preview?{lockedFiles:j.lockedFiles}:{files:JSON.parse(await readFile(j.file,'utf8')).files,editorUrl:await editor.link(j.id,j.chat)}):{})});
 const lookup=(key,chat)=>{const j=jobs.get(key);if(!j||j.chat!==chat)throw err(404);return j;};
 app.post('/internal/telegram-project',async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{
   if(!configured)throw err(503,'checkout_endpoint_disabled');
   if(!equal(req.get('x-nexora-billing-key'),secret)||!req.is('application/json'))throw err(403,'checkout_auth_failed');
   const {action,chat,order,id,bot}=req.body||{};
   if(action==='health')return res.json({ok:true,paymentEnabled:payment.enabled});
   if(!tg(chat))throw err(400);
   if(action==='catalog-list')return res.json(await catalog.prepare(running===0));
   if(action==='catalog-generate'){if(running)throw err(429);return res.json(await catalog.start(req.body.slug));}
   if(action==='editor-link'){const p=await payment.status(chat,id);if(!p.paid)throw err(402);if(!await cachedFinal(id,chat))throw err(404);const editorUrl=await editor.link(id,chat);if(!editorUrl)throw err(404);return res.json({editorUrl});}
   if(!action?.startsWith('preview-')&&!payment.enabled)throw err(503,'payment_not_configured');
   prune();
   if(action==='preview-resume')return res.json(await resume(chat,order));
   if(action==='preview-start'){const topic=topicOf(req.body.topic);if(!uuid.test(order||'')||topic.length<2)throw err(400);return res.json(await statusOf(start('p:'+order,chat,topic,{},true),true));}
   if(action==='preview-status'){if(!uuid.test(order||''))throw err(400);return res.json(await statusOf(lookup('p:'+order,chat),true));}
   if(action==='pay'){if(!uuid.test(order||''))throw err(400);const j=jobs.has('p:'+order)?lookup('p:'+order,chat):await resume(chat,order);
    if(j.status!=='completed'&&!j.ready)throw err(409);
    return res.json(await payment.create(chat,order,j.topic,bot));}
   if(action==='payment-status')return res.json(await payment.status(chat,id));
   if(action==='final-start'){
    const p=await payment.status(chat,id);if(!p.paid)throw err(402);
    const saved=await cachedFinal(id,chat);if(saved)return res.json(await completed(id,chat,saved));
    const q=req.body.params||{},bounded=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
    const params={firstName:bounded(q.firstName,60),lastName:bounded(q.lastName,60),className:bounded(q.className,30),school:bounded(q.school,100),extraRequirements:bounded(q.extraRequirements,1200)};
    const existing=jobs.get('f:'+id);
    if(existing?.status==='running'&&existing.chat===chat&&existing.topic===p.topic)return res.json(await statusOf(existing,false));
    const draft=await cachedDraft(p.order,chat,p.topic);
    if(!draft||typeof personalizeDraft!=='function')throw err(409,'telegram_draft_missing');
    return res.json(await statusOf(start('f:'+id,chat,p.topic,params,false,draft),false));
   }
   if(action==='final-status'){
    if(!uuid.test(id||''))throw err(400);
    const j=jobs.get('f:'+id);if(j&&j.chat!==chat)throw err(404);
    if(j&&j.status!=='completed')return res.json(await statusOf(j,false));
    const p=await payment.status(chat,id);if(!p.paid)throw err(402);
    const saved=await cachedFinal(id,chat);if(saved)return res.json(await completed(id,chat,saved));
    throw err(404);
   }
   throw err(400);
  }catch(e){const status=Number.isInteger(e.status)&&e.status>=400&&e.status<=599?e.status:503;const code=typeof e.code==='string'&&/^[a-z_]{1,60}$/.test(e.code)?e.code:'telegram_project_unavailable';console.warn('[telegram-project-endpoint]',status,code);return res.status(status).json({error:code});}
 });
}
