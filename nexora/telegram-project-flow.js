import {projectOrigin,amvera} from './telegram-hosts.js';
// All project questions other than the topic are gated by a server-verified payment.
import {randomUUID} from 'node:crypto';
import {projectProgress} from './telegram-studios.js';
import {completeTelegramFiles} from './telegram-project-standard.js';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const fail=(status,code='telegram_project_unavailable')=>Object.assign(Error(code),{status,code});
const btn=(text,callback_data)=>({text,callback_data});
const payRows=id=>[[btn('✅ Проверить оплату','tp_check_'+id)]];
const editorRows=(id,url)=>{try{const u=new URL(url);if(u.origin===projectOrigin&&u.pathname==='/project-editor.html'&&!u.search&&/^#[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(u.hash))return [[{text:'✏️ Онлайн-редактор проекта',url:u.href}],[btn('🔄 Обновить ссылку редактора','tp_editor_'+id)]];}catch{}return [];};
const fields=[['className','В каком вы классе?',30],['fullName','Введите имя и фамилию автора.',120],['school','Введите название школы.',100],['extraRequirements','Дополнительные пожелания? Добавим их в документ как примечание, без изменения готового проекта.',1200]];
export function createTelegramProjectClient({env=process.env,fetcher=fetch}={}){
 const key=env.NEXORA_LOBBY_BILLING_KEY||'';
 const endpoint=amvera?'http://127.0.0.1:10001/internal/telegram-project':projectOrigin+'/internal/telegram-project';
 return async(action,chat,data={})=>{
  if(env.NEXORA_TELEGRAM_PROJECT_CHECKOUT!=='1'||key.length<32)throw fail(503);
  let r;try{r=await fetcher(endpoint,{method:'POST',headers:{'Content-Type':'application/json','x-nexora-billing-key':key},body:JSON.stringify({action,chat,...data}),redirect:'error',signal:AbortSignal.timeout(45000)});}catch{throw fail(503,'network_error');}
  if(!r.ok){const data=await r.json().catch(()=>({}));const code=typeof data.error==='string'&&/^[a-z_]{1,60}$/.test(data.error)?data.error:'http_error';console.warn('[telegram-project-client]',action,r.status,code);throw fail(r.status,code);}
  const d=await r.json();if(!d||typeof d!=='object')throw fail(502);return d;
 };
}
export const finalTelegramNames=['Индивидуальный_проект_no_blur.docx','Итоговый_продукт_no_blur.pdf','Презентация_проекта_no_blur.pptx','Текст_защиты_no_blur.pdf'];
export function selectFinalTelegramFiles(files,mode='no_blur'){
 if(!['blur','no_blur'].includes(mode))throw fail(502);
 if(!Array.isArray(files))throw fail(502);
 return finalTelegramNames.map(n=>n.replace('_no_blur.','_'+mode+'.')).map(name=>{const matches=files.filter(f=>f?.name===name);if(matches.length!==1)throw fail(502);const f=matches[0];if(typeof f.base64!=='string'||f.base64.length>56_000_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(f.base64))throw fail(502);const bytes=Buffer.from(f.base64,'base64');if(!bytes.length||bytes.length>40*1024*1024)throw fail(502);return {name,bytes};});
}
export function createTelegramProjectFlow({request,sendText,editText,deleteMessage,sendFile,getBotUsername,sleep=wait,now=Date.now}){
 const states=new Map(),busy=new Set(),progressMessages=new Map();
 function rememberProgress(chat,messageId){if(!Number.isSafeInteger(messageId)||messageId<=0)return;let ids=progressMessages.get(chat);if(!ids){ids=new Set();progressMessages.set(chat,ids);}ids.add(messageId);}
 async function clearProgress(chat){const ids=progressMessages.get(chat);progressMessages.delete(chat);for(const id of ids||[]){try{if(!deleteMessage)throw Error('delete unavailable');await deleteMessage(chat,id);}catch{try{if(editText)await editText(chat,id,'Этап генерации завершён.');}catch{}}}}
 const say=(chat,text,rows)=>sendText(chat,text,rows);
 function set(chat,s){s.at=now();states.set(chat,s);return s;}
 function get(chat){const s=states.get(chat);if(s&&now()-s.at>3600000){states.delete(chat);return null;}return s;}
 function run(chat,task,retryRows){
  if(busy.has(chat))return false;
  busy.add(chat);
  void Promise.resolve().then(task).catch(async e=>{
   const s=get(chat),beforePayment=s?.step==='preview'||s?.step==='ready';
   console.warn('[telegram-project-flow]',s?.step||'unknown',Number(e.status)||500,e.code||e.name);
   const msg=s?.step==='ready'?'⚠️ Предпросмотр готов. Не удалось получить ссылку на оплату. Повторите попытку без создания нового проекта.':e.code==='telegram_draft_missing'?'⚠️ Сохранённый проект недоступен. Повторно платить не нужно. Обратитесь в поддержку — проект не будет создан заново автоматически.':e.status===429?'⏳ Генератор занят. Попробуйте чуть позже.':beforePayment?'⚠️ Не удалось завершить генерацию. Ничего не списано. Нажмите «Повторить».':'⚠️ Не удалось завершить действие. Если вы уже оплатили, повторите проверку — повторно платить не нужно.';
   await say(chat,msg,retryRows||(beforePayment&&s?.topic?[[btn('🔄 Повторить','tp_retry_'+s.order)]]:undefined)).catch(()=>{});
  }).finally(async()=>{try{await clearProgress(chat);}finally{busy.delete(chat);}});return true;
 }
 async function poll(chat,action,key,start,messageId=null){
  let j=start,id=messageId,previous='',errors=0,stageAt=now(),lastStage;rememberProgress(chat,id);
  for(let i=0;i<240;i++){
   if(j.progress!==lastStage){stageAt=now();lastStage=j.progress;}
   const minutes=Math.floor((now()-stageAt)/60000);
   const msg=projectProgress(j)+(j.status==='running'&&minutes>0?'\nЭтап выполняется '+minutes+' мин. Повторять запрос не нужно.':'');
   const rows=amvera&&key.order&&j.status==='running'?[[btn('Проверить статус','tp_retry_'+key.order)]]:undefined;
   if(previous!==msg){try{if(id&&editText)await editText(chat,id,msg,rows);else{id=(await say(chat,msg,rows))?.message_id;rememberProgress(chat,id);}previous=msg;}catch{}}
   if(j.status==='completed')return j;
   if(j.status==='failed')throw fail(502);
   await sleep(Number(j.progress)>=85?2500:5000);
   try{j=await request(action,chat,key);errors=0;}catch(e){if(++errors>=5||[400,401,403,404].includes(e.status))throw e;}
  }
  throw fail(504);
 }
 async function preview(chat,topic,order=randomUUID()){
  set(chat,{step:'preview',order,topic});
  const initial=say(chat,projectProgress({status:'running',progress:0,message:'⏳ Генерируем проект по теме «'+topic+'»'})).then(m=>{rememberProgress(chat,m?.message_id);return m;}).catch(()=>null);
  const startRequest=async()=>{for(let n=0;n<3;n++){
   try{return await request('preview-start',chat,{order,topic});}
   catch(e){if(![502,503,504].includes(e.status)||n===2)throw e;await sleep(3000*(n+1));}
  }};
  const [message,startResult]=await Promise.all([initial,startRequest().then(value=>({value}),error=>({error}))]);
  if(startResult.error)throw startResult.error;
  const started=startResult.value;
  const result=await poll(chat,'preview-status',{order},started,message?.message_id);
  const files=result.lockedFiles;
  if(!Array.isArray(files)||!completeTelegramFiles(files,'blur')||files.some(f=>!/_blur\.(pdf|docx|pptx|png|zip)$/i.test(f.name)||typeof f.base64!=='string'||f.base64.length>56_000_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(f.base64)))throw fail(502);
  for(const f of selectFinalTelegramFiles(files,'blur'))await sendFile(chat,f.name,f.bytes);
  await clearProgress(chat);
  set(chat,{step:'ready',order,topic});
  await offerPayment(chat,order);
 }
 async function offerPayment(chat,order){
  if(amvera){
   let available=false;
   try{available=(await request('health',chat)).paymentEnabled===true;}catch{}
   if(!available){
    await say(chat,'Предпросмотр готов. Оплата временно недоступна. Деньги не списаны. В течение часа можно проверить доступность оплаты без повторной генерации.',[[btn('Проверить доступность оплаты','tp_avail_'+order)]]);
    return;
   }
  }
  await say(chat,'✨ Ваш персональный проект уже подготовлен!\n\nВ полном комплекте 4 материала:\n📄 Текст проекта (Word)\n🎨 Проектный продукт (PDF)\n📊 Презентация — 12 слайдов (PowerPoint)\n🎤 Текст устной защиты (PDF)\n\nОцените открытые фрагменты: первые 1–2 страницы, 2 слайда и начало одностраничного продукта.\n\nВесь комплект — 299 ₽. После оплаты уточните данные автора и получите полную версию без размытия.',[[btn('🔓 Получить весь проект — 299 ₽','tp_pay_'+order)]]);
 }
 async function question(chat,s){
  const f=fields[s.index];
  await say(chat,f[1],[[btn('Пропустить','tp_skip_'+s.id+'_'+s.index)]]);
 }
 async function deliver(chat,files,id,editorUrl){
  const selected=selectFinalTelegramFiles(files);
  let failed=0,sent=0;
  for(const f of selected){try{await sendFile(chat,f.name,f.bytes);sent++;}catch{failed++;}}
  if(!sent)throw fail(502);
  await clearProgress(chat);
  await say(chat,failed?'⚠️ Отправлено '+sent+' из 4 файлов. Нажмите проверку оплаты для повторной доставки.':'🎉 Ваш персональный проект готов! Все 4 материала доступны без размытия: текст проекта (Word), проектный продукт (PDF), презентация (PowerPoint) и текст защиты (PDF).',[...editorRows(id,editorUrl),...(failed||!editorRows(id,editorUrl).length?payRows(id):[])]);
 }
 async function finish(chat,s){
  const [firstName='',...last]=(s.answers.fullName||'').split(/\s+/);
  const params={firstName,lastName:last.join(' '),className:s.answers.className||'',school:s.answers.school||'',extraRequirements:s.answers.extraRequirements||''};
  set(chat,{...s,step:'final'});
  const started=await request('final-start',chat,{id:s.id,params});
  const j=await poll(chat,'final-status',{id:s.id},started);
  await deliver(chat,j.files,s.id,j.editorUrl);set(chat,{step:'done',id:s.id});
 }
 async function check(chat,id){
  const p=await request('payment-status',chat,{id});
  if(p.paid!==true){await say(chat,p.status==='canceled'?'Платёж отменён. Создайте новый проект.':'Платёж ещё не подтверждён ЮKassa. После оплаты нажмите проверку.',payRows(id));return;}
  // Existing completed jobs can be delivered again; after a restart the paid
  // payment ID still lets the user recover the questionnaire without a new charge.
  let existing=null;
  try{existing=await request('final-status',chat,{id});}catch(e){if(e.status!==404)throw e;}
  if(existing?.status==='completed'){await deliver(chat,existing.files,id,existing.editorUrl);set(chat,{step:'done',id});return;}
  if(existing?.status==='running'){const j=await poll(chat,'final-status',{id},existing);await deliver(chat,j.files,id,j.editorUrl);set(chat,{step:'done',id});return;}
  const old=get(chat);
  if(old?.step==='final'&&old.id===id&&old.answers){await finish(chat,old);return;}
  const s=old?.step==='questions'&&old.id===id?old:set(chat,{step:'questions',id,index:0,answers:{}});
  await say(chat,'✅ Полная версия разблокирована! Оплата 299 ₽ подтверждена. Осталось уточнить данные автора для персонального оформления.');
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
   const m=/^tp_(pay|check|skip|retry|editor|avail)_([a-f0-9-]{36})(?:_([0-3]))?$/i.exec(callback);
   if(!m||!uuid.test(m[2]))return true;
   const [,action,id,index]=m;
   if(index!==undefined&&action!=='skip')return true;
   if(amvera&&!s&&['retry','avail','pay'].includes(action)){
    run(chat,async()=>{
     const saved=await request('preview-resume',chat,{order:id}).catch(()=>null);
     if(!saved)return say(chat,'Не удалось восстановить заказ. Если вы уже оплатили, нажмите «Проверить оплату» в сообщении со счётом. Для нового проекта используйте /project.');
     if(saved.ready){
      set(chat,{step:'ready',order:id,topic:saved.topic});
      return offerPayment(chat,id);
     }
     set(chat,{step:'preview',order:id,topic:saved.topic});
     return say(chat,'Генерация прервалась. Можно повторить запрос с той же темой.',[[btn('Повторить','tp_retry_'+id)]]);
    });
    return true;
   }
   if(action==='retry'){if(s?.order===id&&s.topic&&s.step==='preview')run(chat,()=>preview(chat,s.topic,id));else await say(chat,'Начните новый проект командой /project.');return true;}
   if(action==='pay'||action==='avail'){
    if(s?.step!=='ready'||s.order!==id){await say(chat,'Срок хранения проекта истёк. Начните новый проект.');return true;}
    run(chat,async()=>{
     if(action==='avail')return offerPayment(chat,id);
     const bot=await getBotUsername();const p=await request('pay',chat,{order:id,bot});
     if(!uuid.test(p.id||''))throw fail(502);
     set(chat,{step:'payment',id:p.id,order:id});
     await say(chat,'✨ Персональный проект — 299 ₽ за все 4 материала.\n\nОдин платёж, без подписки. Оплата через ЮKassa. После оплаты вернитесь в бот и нажмите «Проверить оплату», чтобы продолжить.',[...(p.url?[[{text:'Получить проект — 299 ₽',url:p.url}]]:[]),...payRows(p.id)]);
    },[[btn('Повторить','tp_pay_'+id)]]);return true;
   }
   if(action==='editor'){run(chat,async()=>{const r=await request('editor-link',chat,{id});const rows=editorRows(id,r.editorUrl);if(!rows.length)throw fail(404);await say(chat,'✏️ Откройте онлайн-редактор своего оплаченного проекта. Ссылка действует 24 часа.',rows);});return true;}
   if(action==='check'){run(chat,()=>check(chat,id),payRows(id));return true;}
   if(action==='skip'&&s?.step==='questions'&&s.id===id&&(index===String(s.index)||(index===undefined&&s.index===3))){
    const f=fields[s.index];if(!f)return true;
    s.answers[f[0]]='';s.index++;set(chat,s);
    if(s.index===fields.length)run(chat,()=>finish(chat,s),payRows(id));else await question(chat,s);
    return true;
   }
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
 return {handle};
}
