// All project questions other than the topic are gated by a server-verified payment.
import {randomUUID} from 'node:crypto';
import {readFileSync,mkdirSync,writeFileSync,renameSync} from 'node:fs';
import {dirname} from 'node:path';
import {projectProgress} from './telegram-studios.js';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const fail=(status,code='telegram_project_unavailable')=>Object.assign(Error(code),{status,code});
const btn=(text,callback_data)=>({text,callback_data});
const payRows=id=>[[btn('✅ Проверить оплату','tp_check_'+id)]];
const fields=[['className','В каком вы классе?',30],['fullName','Введите имя и фамилию автора.',120],['school','Введите название школы.',100],['extraRequirements','Есть дополнительные требования?',1200]];
export function createTelegramProjectClient({env=process.env,fetcher=fetch}={}){
 const key=env.NEXORA_LOBBY_BILLING_KEY||'';
 const endpoint='https://vse-proekty-ian.onrender.com/internal/telegram-project';
 return async(action,chat,data={})=>{
  if(env.NEXORA_TELEGRAM_PROJECT_CHECKOUT!=='1'||key.length<32)throw fail(503);
  let r;try{r=await fetcher(endpoint,{method:'POST',headers:{'Content-Type':'application/json','x-nexora-billing-key':key},body:JSON.stringify({action,chat,...data}),redirect:'error',signal:AbortSignal.timeout(45000)});}catch{throw fail(503,'network_error');}
  if(!r.ok){const data=await r.json().catch(()=>({}));const code=typeof data.error==='string'&&/^[a-z_]{1,60}$/.test(data.error)?data.error:'http_error';console.warn('[telegram-project-client]',action,r.status,code);throw fail(r.status,code);}
  const d=await r.json();if(!d||typeof d!=='object')throw fail(502);return d;
 };
}
export function createTelegramProjectFlow({request,sendText,editText,sendPhoto,sendFile,getBotUsername,sleep=wait,now=Date.now,reminderFile=null,reminderIntervalMs=60000}){
 const states=new Map(),busy=new Set(),reminders=new Map();
 const reminderDelay=3*60*60*1000,orderTtl=24*60*60*1000;
 let scanning=false;
 if(reminderFile){try{for(const r of JSON.parse(readFileSync(reminderFile,'utf8'))){if(uuid.test(r.order||'')&&Number.isSafeInteger(r.chat)&&r.chat>0&&Number.isFinite(r.created)&&now()-r.created<orderTtl)reminders.set(r.order,r);}}catch{}}
 function persist(){if(!reminderFile)return;try{mkdirSync(dirname(reminderFile),{recursive:true,mode:0o700});writeFileSync(reminderFile+'.tmp',JSON.stringify([...reminders.values()]),{mode:0o600});renameSync(reminderFile+'.tmp',reminderFile);}catch{console.warn('Telegram project reminder storage unavailable');}}
 function remember(chat,order){const r={chat,order,created:now(),due:now()+reminderDelay,sent:false,paid:false};reminders.set(order,r);persist();return r;}
 function markPaid(chat,id){let changed=false;for(const r of reminders.values()){if(r.chat===chat&&r.paymentId===id&&!r.paid){r.paid=true;changed=true;}}if(changed)persist();}
 async function runReminders(){
  if(scanning)return;scanning=true;
  try{let processed=0;for(const [order,r] of reminders){
   if(now()-r.created>=orderTtl){reminders.delete(order);persist();continue;}
   if(r.sent||r.paid||now()<r.due||busy.has(r.chat)||processed>=20)continue;
   processed++;busy.add(r.chat);
   try{
    if(r.paymentId){const p=await request('payment-status',r.chat,{id:r.paymentId});if(p.paid===true||p.status==='succeeded'){r.paid=true;persist();continue;}if(!['pending','canceled'].includes(p.status))continue;}
    await say(r.chat,'📚 Ваш проект уже ждёт вас! Оплатите 299 ₽, чтобы получить полный комплект без блюра.',[[btn('💳 Оплатить 299 ₽','tp_pay_'+order)]]);r.sent=true;persist();
   }catch{/* Retry later if Telegram or payment verification is unavailable. */}finally{busy.delete(r.chat);}
  }}finally{scanning=false;}
 }
 if(reminderIntervalMs>0){const timer=setInterval(()=>void runReminders(),reminderIntervalMs);timer.unref?.();}
 const say=(chat,text,rows)=>sendText(chat,text,rows);
 function set(chat,s){s.at=now();states.set(chat,s);return s;}
 function get(chat){const s=states.get(chat);if(s&&now()-s.at>3600000){states.delete(chat);return null;}return s;}
 function run(chat,task,retryRows){
  if(busy.has(chat))return false;
  busy.add(chat);
  void Promise.resolve().then(task).catch(async e=>{
   const s=get(chat),beforePayment=s?.step==='preview'||s?.step==='ready';
   console.warn('[telegram-project-flow]',s?.step||'unknown',Number(e.status)||500,e.code||e.name);
   const msg=e.status===429?'⏳ Генератор занят. Попробуйте чуть позже.':beforePayment?'⚠️ Не удалось завершить генерацию. Ничего не списано. Нажмите «Повторить».':'⚠️ Не удалось завершить действие. Если вы уже оплатили, повторите проверку — повторно платить не нужно.';
   await say(chat,msg,retryRows||(beforePayment&&s?.topic?[[btn('🔄 Повторить','tp_retry_'+s.order)]]:undefined)).catch(()=>{});
  }).finally(()=>busy.delete(chat));return true;
 }
 async function poll(chat,action,key,start,messageId=null){
  let j=start,id=messageId,previous='',errors=0;
  for(let i=0;i<240;i++){
   const msg=projectProgress(j);
   if(previous!==msg){try{if(id&&editText)await editText(chat,id,msg);else{id=(await say(chat,msg))?.message_id;}previous=msg;}catch{}}
   if(j.status==='completed')return j;
   if(j.status==='failed')throw fail(502);
   await sleep(5000);
   try{j=await request(action,chat,key);errors=0;}catch(e){if(++errors>=5||[400,401,403,404].includes(e.status))throw e;}
  }
  throw fail(504);
 }
 async function preview(chat,topic,order=randomUUID()){
  set(chat,{step:'preview',order,topic});
  const message=await say(chat,projectProgress({status:'running',progress:0,message:'⏳ Генерируем проект по теме «'+topic+'»'}));
  let started;
  for(let n=0;n<3;n++){
   try{started=await request('preview-start',chat,{order,topic});break;}
   catch(e){if(![502,503,504].includes(e.status)||n===2)throw e;await sleep(3000*(n+1));}
  }
  const result=await poll(chat,'preview-status',{order},started,message?.message_id);
  if(!Array.isArray(result.previews)||result.previews.length!==3)throw fail(502);
  for(const p of result.previews){
   if(typeof p.base64!=='string'||p.base64.length>4_000_000)throw fail(502);
   await sendPhoto(chat,p.name,Buffer.from(p.base64,'base64'));
  }
  set(chat,{step:'ready',order,topic});
  remember(chat,order);
  await say(chat,'🔒 Проект готов! После оплаты заполните данные автора и получите все файлы без блюра.',[[btn('💳 Убрать блюр — 299 ₽','tp_pay_'+order)]]);
 }
 async function question(chat,s){
  const f=fields[s.index];
  await say(chat,f[1],s.index===3?[[btn('Пропустить','tp_skip_'+s.id)]]:undefined);
 }
 async function deliver(chat,files,id){
  if(!Array.isArray(files)||!files.length)throw fail(502);
  let failed=0,sent=0;
  for(const f of files.slice(0,20)){
   if(typeof f.base64!=='string'||f.base64.length>56_000_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(f.base64)){failed++;continue;}
   const b=Buffer.from(f.base64,'base64');if(!b.length||b.length>40*1024*1024){failed++;continue;}
   try{await sendFile(chat,String(f.name||'project').replace(/[\\/\x00-\x1f]/g,'_').slice(0,120),b);sent++;}catch{failed++;}
  }
  if(!sent)throw fail(502);
  await say(chat,failed?'⚠️ Часть файлов не отправилась. Нажмите проверку оплаты для повторной доставки.':'✅ Ваш полный комплект готов! Все файлы без блюра.',payRows(id));
 }
 async function finish(chat,s){
  const [firstName='',...last]=s.answers.fullName.split(/\s+/);
  const params={firstName,lastName:last.join(' '),className:s.answers.className,school:s.answers.school,extraRequirements:s.answers.extraRequirements||''};
  set(chat,{step:'final',id:s.id});
  const started=await request('final-start',chat,{id:s.id,params});
  const j=await poll(chat,'final-status',{id:s.id},started);
  await deliver(chat,j.files,s.id);set(chat,{step:'done',id:s.id});
 }
 async function check(chat,id){
  const p=await request('payment-status',chat,{id});
  if(p.paid!==true){const record=[...reminders.values()].find(r=>r.chat===chat&&r.paymentId===id&&now()-r.created<orderTtl);await say(chat,p.status==='canceled'?'Платёж отменён. '+(record?'Нажмите «Оплатить», чтобы открыть новую оплату.':'Создайте новый проект.'):'Платёж ещё не подтверждён ЮKassa. После оплаты нажмите проверку.',p.status==='canceled'&&record?[[btn('💳 Оплатить 299 ₽','tp_pay_'+record.order)]]:payRows(id));return;}
  markPaid(chat,id);
  // Existing completed jobs can be delivered again; after a restart the paid
  // payment ID still lets the user recover the questionnaire without a new charge.
  let existing=null;
  try{existing=await request('final-status',chat,{id});}catch(e){if(e.status!==404)throw e;}
  if(existing?.status==='completed'){await deliver(chat,existing.files,id);set(chat,{step:'done',id});return;}
  if(existing?.status==='running'){const j=await poll(chat,'final-status',{id},existing);await deliver(chat,j.files,id);set(chat,{step:'done',id});return;}
  const old=get(chat);
  const s=old?.step==='questions'&&old.id===id?old:set(chat,{step:'questions',id,index:0,answers:{}});
  await say(chat,'✅ Оплата 299 ₽ подтверждена. Теперь уточним данные для оформления проекта.');
  await question(chat,s);
 }
 async function handle({chatId:chat,text='',callback}){
  const t=typeof text==='string'?text.trim():'',s=get(chat),project=/^\/(?:project|presentation)(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*))?$/i.exec(t);
  const start=callback==='gen_project'||callback==='gen_presentation'||(!callback&&(project||t==='🚀 Создать проект'));
  const ours=typeof callback==='string'&&callback.startsWith('tp_');
  if(busy.has(chat)&&(start||ours||(!callback&&t&&!t.startsWith('/')))){await say(chat,'⏳ Предыдущий этап ещё выполняется.');return true;}
  if(start){
   const topic=project?.[1]?.trim();
   if(topic&&topic.length>=2&&topic.length<=180){run(chat,()=>preview(chat,topic));return true;}
   set(chat,{step:'topic'});await say(chat,'📚 Напишите тему школьного проекта.');return true;
  }
  if(ours){
   const m=/^tp_(pay|check|skip|retry)_([a-f0-9-]{36})$/i.exec(callback);
   if(!m||!uuid.test(m[2]))return true;
   const [,action,id]=m;
   if(action==='retry'){if(s?.order===id&&s.topic&&s.step==='preview')run(chat,()=>preview(chat,s.topic,id));else await say(chat,'Начните новый проект командой /project.');return true;}
   if(action==='pay'){
    const saved=reminders.get(id);
    if((!saved||saved.chat!==chat||now()-saved.created>=orderTtl)&&(s?.step!=='ready'||s.order!==id)){await say(chat,'Проект устарел. Начните новый проект.');return true;}
    const record=saved||remember(chat,id);
    run(chat,async()=>{
     let p,previous;
     if(record.paymentId){
      const status=await request('payment-status',chat,{id:record.paymentId});
      if(status.paid===true){await check(chat,record.paymentId);return;}
      if(status.status==='pending'&&record.url)p={...status,url:record.url};
      else if(status.status==='canceled')previous=record.paymentId;
      else {await check(chat,record.paymentId);return;}
     }
     if(!p){const bot=await getBotUsername();p=await request('pay',chat,{order:id,bot,...(previous?{previous}:{})});}
     if(!uuid.test(p.id||''))throw fail(502);
     record.paymentId=p.id;record.url=p.url||null;persist();
     if(p.paid===true){await check(chat,p.id);return;}
     set(chat,{step:'payment',id:p.id,order:id});
     await say(chat,'💳 Стоимость полного проекта — 299 ₽. После оплаты вернитесь в бот и нажмите «Проверить оплату».',[...(p.url?[[{text:'Оплатить 299 ₽ через ЮKassa',url:p.url}]]:[]),...payRows(p.id)]);
    },[[btn('Повторить','tp_pay_'+id)]]);return true;
   }
   if(action==='check'){run(chat,()=>check(chat,id),payRows(id));return true;}
   if(action==='skip'&&s?.step==='questions'&&s.id===id&&s.index===3){s.answers.extraRequirements='';run(chat,()=>finish(chat,s),payRows(id));return true;}
   return true;
  }
  if(callback||!t||t.startsWith('/')||['👤 Мой профиль','📈 Заработать','💳 Стоимость проекта','📢 Новости','❓ Помощь','📷 Сканировать QR'].includes(t))return false;
  if(s?.step==='topic'){
   if(t.length<2||t.length>180){await say(chat,'Тема должна содержать от 2 до 180 символов.');return true;}
   run(chat,()=>preview(chat,t));return true;
  }
  if(s?.step==='questions'){
   const f=fields[s.index];if(!f||t.length>f[2]||t.length<2){await say(chat,'Введите корректный ответ.');return true;}
   s.answers[f[0]]=t;s.index++;set(chat,s);
   if(s.index===fields.length)run(chat,()=>finish(chat,s),payRows(s.id));else await question(chat,s);
   return true;
  }
  return false;
 }
 return {handle,runReminders};
}
