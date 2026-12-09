// Telegram uses the same authenticated and metered endpoints as the browser.
import {randomUUID} from 'node:crypto';
import {studioAccountHeaders} from './studio-gateway.js';
import {createTelegramWizard} from './telegram-wizard.js';

const labels={project:'📚 Проекты'};
const prompts={chat:'Напишите вопрос.',text:'Опишите текст, который нужно написать.',math:'Пришлите условие задачи текстом.',image:'Опишите изображение.',project:'Напишите тему школьного проекта.'};
const limits={chat:3000,text:1500,math:4000,image:1200,project:180};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const fail=(status)=>Object.assign(Error('studio request failed'),{status});
const safeFile=name=>String(name||'material').replace(/[\\/\x00-\x1f]/g,'_').slice(0,120)||'material';
export function projectProgress(job={},id='',kind='project'){
 const completed=job.status==='completed';
 const percent=completed?100:Math.max(0,Math.min(99,Math.floor(Number(job.progress)||0)));
 const filled=Math.floor(percent*16/100);
 const stage=completed?'✅ Материалы готовы':String(job.message||'🧩 Формируем структуру проекта').replace(/[\r\n]+/g,' ').slice(0,180);
 return '█'.repeat(filled)+'░'.repeat(16-filled)+' '+percent+'%\n\n'+stage+(completed?'':'\n\n⏱️ Это займёт несколько минут')+(id?'\n\nНомер задания: '+id+'\n/status '+id:'');
}
function splitText(value){
 const chars=Array.from(String(value||'').trim()),out=[];
 for(let i=0;i<chars.length;i+=1700)out.push(chars.slice(i,i+1700).join(''));
 return out;
}
async function boundedJSON(r,max=64*1024*1024){
 if(!r.ok)throw fail(r.status);
 if(!/^application\/json\b/i.test(r.headers.get('content-type')||''))throw fail(502);
 let size=0;const chunks=[];
 for await(const part of r.body){const bytes=Buffer.from(part);size+=bytes.length;if(size>max)throw fail(413);chunks.push(bytes);}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export function createTelegramStudioClient({services,localOrigin,makeCookie,env=process.env,fetcher=fetch,sleep=wait,clock=Date.now}){
 async function request(account,studio,path,body,timeout=240000){
  let origin,headers;
  if(studio==='lobby'){origin=localOrigin();headers={Cookie:'nexora_session='+makeCookie(account)};}
  else{origin=services[studio];headers=studioAccountHeaders(studio,{id:account.user.id,sessionId:account.sessionId},env,clock);}
  if(!headers||!origin||!account?.sessionId)throw fail(503);
  const r=await fetcher(origin+path,{method:body===undefined?'GET':'POST',headers:{...headers,Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(timeout)});
  return boundedJSON(r);
 }
 async function projectResult(account,id,progress){
  let previous='',temporaryFailures=0;
  for(let i=0;i<240;i++){
   await sleep(5000);
   let p;
   try{
    p=await request(account,'project','/api/generation-jobs/'+id,undefined,45000);
    temporaryFailures=0;
   }catch(e){
    if(e.status&&![408,429,500,502,503,504].includes(e.status))throw e;
    if(++temporaryFailures>=5)throw Object.assign(fail(504),{jobId:id});
    continue;
   }
   if(['failed','interrupted'].includes(p.status))throw fail(502);
   const display=projectProgress(p,id);
   if(display!==previous){await progress(display);previous=display;}
   if(p.status==='completed'&&p.result)return p.result;
  }
  throw Object.assign(fail(504),{jobId:id});
 }
 async function generate(account,kind,input,progress=async()=>{}){
  const p=typeof input==='string'?{prompt:input}:input||{};
  const prompt=p.prompt;
  if(kind==='chat')return {text:(await request(account,'lobby','/api/nexora-chat',{model:'auto',messages:[{role:'user',content:prompt}]})).answer};
  if(kind==='text')return {text:(await request(account,'text','/api/generate',{action:'create',format:p.format||'free',language:p.language||'ru',size:p.size||'medium',tone:p.tone||'neutral',requirements:p.requirements||'',topic:prompt})).text};
  if(kind==='math'){
   const d=await request(account,'math','/api/solve',{problem:prompt,kind:p.kind||'auto',grade:p.grade||9,level:p.level||'basic'});
   const s=d.solution;
   if(!s)throw fail(502);
   return {text:[s.clarification,s.given?.length?'Дано: '+s.given.join(', '):'',...(Array.isArray(s.steps)?s.steps.map((v,i)=>typeof v==='string'?v:[v.title,v.explanation,v.formula,v.result,v.text].filter(Boolean).join('\n')).filter(Boolean):[]),s.answer?'Ответ: '+s.answer:'',s.verification,s.warning].filter(Boolean).join('\n\n')};
  }
  if(kind==='image'){
   const d=await request(account,'image','/api/images/generate',{prompt,ratio:p.ratio||'square',style:p.style||'realistic'},240000);
   const m=String(d.image||'').match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
   if(!m)throw fail(502);
   return {files:[{name:'NEXORA.'+(m[1]==='jpeg'?'jpg':m[1]),base64:m[2],mime:'image/'+m[1]}]};
  }
  if(kind==='game')throw fail(410);
  if(kind==='project'||kind==='presentation'){
   const requestId=randomUUID();
   const started=await request(account,'project','/api/generate-project/start',{topic:prompt,slidesCount:12,firstName:p.firstName||'',lastName:p.lastName||'',className:p.className||'',school:p.school||'',productType:'',style:'',extraRequirements:p.extraRequirements||'',requestId},45000);
   if(!idPattern.test(started.jobId||'')||started.jobId!==requestId)throw fail(502);
   await progress(projectProgress(started,requestId,kind));
   const result=await projectResult(account,requestId,progress);
   const files=Array.isArray(result.files)?result.files:[];
   const selected=files;
   if(!selected.length)throw fail(502);
   return {text:'Материалы проекта готовы.',files:selected};
  }
  throw fail(400);
 }
 async function status(account,id){
  if(!idPattern.test(id))throw fail(400);
  const p=await request(account,'project','/api/generation-jobs/'+id,undefined,45000);
  if(p.status==='completed')return {text:'Материалы проекта готовы.',files:p.result?.files||[]};
  if(p.status==='failed')return {text:'Генерация завершилась ошибкой. Проверьте баланс перед повтором.'};
  if(p.status==='interrupted')return {text:'⚠️ Генерация прервалась. Проверьте баланс перед повторным запуском.'};
  return {text:projectProgress(p,id)};
 }
 return {generate,status};
}

export function createTelegramStudioMenu({resolveAccount,revokeAccount,registerAccount,generate,status,profile,sendText,sendMenu,editText,sendFile,checkoutOnly=false,now=Date.now}){
 const active=new Set(),wizard=createTelegramWizard({sendText,now});
 const loginRows=[...(registerAccount?[[{text:'✅ Создать аккаунт в Telegram',callback_data:'gen_register'}]]:[]),[{text:'🔗 У меня уже есть аккаунт на сайте',url:'https://nexora-lobby.onrender.com/telegram-link'}],[{text:'🏠 Главное меню',callback_data:'menu'}]];
 const menuRows=[[{text:'📚 Проекты',callback_data:'gen_project'}],[{text:'👤 Мой профиль',callback_data:'gen_profile'},{text:'📈 Заработать',url:'https://nexora-lobby.onrender.com/earn'}],[{text:'💳 Стоимость проекта',callback_data:'prices'},{text:'📢 Новости',callback_data:'news'}],[{text:'❓ Помощь',callback_data:'help'},{text:'📷 Сканировать QR',callback_data:'qr'}],[{text:'🏠 Главное меню',callback_data:'menu'}]];
 const say=(chat,text,rows)=>sendText(chat,text,rows);
 const show=(chat,replyMenu)=>(replyMenu||sendMenu||say)(chat,'👋 NEXORA — ваш ИИ-помощник.\n\nВыберите раздел: школьные проекты, профиль или информация. Математика, русский язык, изображения и чат доступны на сайте NEXORA.',menuRows);
 async function deliver(chat,result){
  let delivered=0;
  if(result?.text)for(const chunk of splitText(result.text)){await say(chat,chunk);delivered++;}
  let failed=0;
  for(const file of Array.isArray(result?.files)?result.files.slice(0,20):[]){
   if(typeof file.base64!=='string'||file.base64.length>56_000_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(file.base64)){failed++;continue;}
   const b=Buffer.from(file.base64,'base64');
   if(!b.length||b.length>40*1024*1024){failed++;continue;}
   try{await sendFile(chat,safeFile(file.name),b);delivered++;}catch{failed++;}
  }
  if(failed)await say(chat,'⚠️ Не удалось отправить '+failed+' файл(а). Для проектов можно повторно запросить /status с номером задания.');
  if(!delivered)throw fail(502);
 }
 async function run(chat,kind,prompt,updateId,name){
  let account;
  try{
   // Register idempotently before requesting the single-use webhook session.
   // A failed session lookup consumes its update ID, so never retry it.
   if(registerAccount&&kind==='project'){
    const registered=await registerAccount(chat,name);
    if(registered?.needsSubscription){
     await say(chat,'Подпишитесь на канал NEXORA, затем повторите попытку.',[[{text:'📢 Подписаться',url:'https://t.me/nexoratop'}],[{text:'✅ Проверить подписку',callback_data:'subscription_check'}]]);return;
    }
   }
   account=await resolveAccount(chat,updateId);
   if(!account?.user?.id||!account.sessionId)throw fail(401);
   if(kind==='profile'||kind==='balance'){
    const d=profile?await profile(account):null;
    const a=d||account,u=a.usage||{},user=a.user||{};
    const paid=(d?.projects||[]).filter(p=>p.funding==='paid');
    const others=(d?.projects||[]).filter(p=>p.funding!=='paid');
    const date=v=>v?new Date(v).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow'}):'—';
    const lines=['👤 Мой профиль','',user.name||'Пользователь',user.email?'Почта: '+user.email:'Почта не указана',user.createdAt?'Регистрация: '+date(user.createdAt):'', 'Бесплатные генерации: '+(u.freeRequestsRemaining??0),'Купленные: '+(d?.purchasedCreditsRemaining??'—'),'Бонусные: '+(d?.bonusCreditsRemaining??'—'),'Подписка: '+(a.subscription?.active?'активна':'не активна'),'','📚 Проекты за купленные генерации: '+(d?.projectTotals?.paid??'—')];
    for(const p of paid.slice(0,8))lines.push('• '+p.title+' — '+date(p.createdAt));
    if(d?.projectTotals?.legacyPaid)lines.push('Ранее оплаченных генераций без сохранённого названия: '+d.projectTotals.legacyPaid);
    if(d&&!paid.length&&!d.projectTotals?.legacyPaid)lines.push('Пока нет оплаченных проектов.');
    if(others.length)lines.push('Бесплатные / бонусные / по подписке: '+others.length+' (в последних 100 проектах)');
    if(!d)lines.push('История временно недоступна.');
    const purchases=d?.purchases||[];
    if(purchases.length){lines.push('','💳 Последние покупки пакетов:');for(const p of purchases.slice(0,5))lines.push('• '+p.product+' — '+p.amountRub+' ₽, '+date(p.createdAt));}
    const rows=paid.slice(0,8).filter(p=>idPattern.test(p.jobId||'')).map((p,i)=>[{text:'📥 '+(i+1)+'. '+String(p.title).slice(0,40),callback_data:'profile_job_'+p.jobId}]);
    rows.push([{text:'🌐 Полный профиль',url:'https://nexora-lobby.onrender.com/profile'}],[{text:'🔗 Связать аккаунт',callback_data:'gen_link'}],[{text:'🏠 Главное меню',callback_data:'menu'}]);
    for(const chunk of splitText(lines.filter(x=>x!==undefined).join('\n')))await say(chat,chunk,rows);
    return;
   }
   let progressId=null,lastProgress='';
   const isProject=kind==='project'||kind==='presentation';
   const report=async(t)=>{
    if(t===lastProgress)return;
    try{
     if(isProject&&progressId&&editText){await editText(chat,progressId,t);}
     else{const msg=await say(chat,t);if(isProject&&msg?.message_id)progressId=msg.message_id;}
     lastProgress=t;
    }catch{}
   };
   if(isProject)await report(projectProgress());
   else if(kind!=='status')await say(chat,'⏳ '+labels[kind]+' — запрос принят. Подождите результат в этом чате.');
   const result=kind==='status'?await status(account,prompt):await generate(account,kind,prompt,report);
   await deliver(chat,result);
   if(kind!=='status')await say(chat,'✨ Что создадим дальше?',menuRows);
  }catch(e){
   const code=e.status;
   if(code===401)await say(chat,'🔐 У вас ещё нет связанного аккаунта NEXORA. Создайте его прямо здесь или привяжите уже существующий аккаунт сайта. После этого снова выберите генератор.',loginRows).catch(()=>{});
   else if(code===402)await say(chat,'⚠️ Отдельная оплата проекта пока недоступна. Пакеты генераций в Telegram не продаются.',menuRows).catch(()=>{});
   else if(idPattern.test(e.jobId||''))await say(chat,'⚠️ Связь с генератором временно потеряна. Не запускайте проект повторно: проверьте статус существующего задания.',[[{text:'🔄 Проверить статус',callback_data:'profile_job_'+e.jobId}]]).catch(()=>{});
   else await say(chat,code===429?'Слишком много запросов. Попробуйте позже.':'⚠️ Не удалось получить результат. Проверьте баланс или статус задания перед повтором.',menuRows).catch(()=>{});
  }finally{
   if(account?.user?.id&&account.sessionId)await revokeAccount(account).catch(()=>{});
   active.delete(chat);
  }
 }
 async function handle({chatId,text,callback,updateId,name,replyMenu}){
  const chat=chatId,t=typeof text==='string'?text.trim():'';
  const cmd=t.match(/^\/([a-z]+)(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*))?$/i);
  const keyboardActions={'🚀 Создать проект':'project','👤 Мой профиль':'profile','📈 Заработать':'earn'};
  const requested=(!callback&&Object.hasOwn(keyboardActions,t))?keyboardActions[t]:callback?.startsWith('profile_job_')?'status':callback?.startsWith('gen_')?callback.slice(4):cmd?.[1]?.toLowerCase();
  const kind=requested==='presentation'?'project':requested;
  // Legacy project wizard and website-job retrieval must never bypass Telegram checkout.
  if(checkoutOnly&&(kind==='project'||kind==='status'||String(callback||'').startsWith('wiz_'))){wizard.forget(chat);await say(chat,'🔒 Проекты в Telegram доступны только через защищённый предпросмотр и оплату. Начните командой /project. Для ранее оплаченного проекта используйте кнопку «Проверить оплату».',menuRows);return true;}
  if(kind==='game'){wizard.forget(chat);await say(chat,'Генерация игр отключена. Выберите другой инструмент.',menuRows);return true;}
  const prompt=callback?.startsWith('profile_job_')?callback.slice(12):cmd?.[2]?.trim()||'';
  if(['text','math','chat','image'].includes(kind)||(!callback&&['ChatGPT','🖼️ Создать картинку'].includes(t))){wizard.forget(chat);await say(chat,'Этот инструмент доступен на сайте NEXORA. В Telegram можно создавать проекты и открывать профиль.',[[{text:'🌐 Открыть NEXORA',url:'https://nexora-lobby.onrender.com/'}],...menuRows]);return true;}
  if(callback==='studio'||callback==='menu'||['studio','menu','start','cancel'].includes(kind)){
   wizard.forget(chat);await show(chat,replyMenu);return true;
  }
  if(['prices','bonus','news','help','qr'].includes(callback||kind)||(!callback&&['💳 Тарифы','💳 Стоимость проекта','📢 Новости','❓ Помощь','📷 Сканировать QR'].includes(t))){wizard.forget(chat);return false;}
  if(kind==='earn'){wizard.forget(chat);await say(chat,'🎁 Выполняйте задания и получайте бонусные генерации.',[[{text:'Открыть задания',url:'https://nexora-lobby.onrender.com/earn'}]]);return true;}
  if(kind==='link'){
   wizard.forget(chat);
   await say(chat,'🔗 Если у вас уже есть аккаунт сайта, подтвердите привязку Telegram одноразовым кодом. Если аккаунт новый, создайте его прямо в боте.',loginRows);return true;
  }
  if(kind==='register'&&registerAccount){
   if(active.has(chat)){await say(chat,'⏳ Предыдущий запрос ещё обрабатывается.');return true;}
   if(active.size>=4){await say(chat,'Сервис занят. Повторите немного позже.');return true;}
   active.add(chat);
   try{
    const r=await registerAccount(chat,name);
    if(r?.needsSubscription){await say(chat,'Подпишитесь на канал NEXORA, затем нажмите «Проверить и создать».',[[{text:'📢 Подписаться',url:'https://t.me/nexoratop'}],[{text:'✅ Проверить и создать',callback_data:'gen_register'}]]);return true;}
    await say(chat,'✅ Аккаунт NEXORA готов. Он будет доступен и на сайте при входе через этот Telegram.');
    await show(chat);
   }catch(e){await say(chat,e.status===403?'Аккаунт заблокирован.':'Не удалось зарегистрировать аккаунт. Попробуйте позже.',loginRows);}
   finally{active.delete(chat);}
   return true;
  }
  if(active.has(chat)&&((kind&&(Object.hasOwn(labels,kind)||['profile','balance','status'].includes(kind)))||String(callback||'').startsWith('wiz_')||(!callback&&t&&!cmd))){
   await say(chat,'⏳ Предыдущая генерация ещё выполняется.');return true;
  }
  if(Object.hasOwn(labels,kind)){await wizard.start(chat,kind,prompt);return true;}
  let request=null;
  if(kind==='balance'||kind==='profile')request={kind,prompt:''};
  else if(kind==='status'){
   if(!idPattern.test(prompt)){await say(chat,'Отправьте /status и номер задания, который прислал бот.');return true;}
   request={kind,prompt};
  }else{
   const next=await wizard.handle(chat,{text:t,callback});
   if(!next.handled)return false;
   if(!next.request)return true;
   if(next.request.kind!=='project'){await say(chat,'Этот инструмент доступен на сайте NEXORA.',menuRows);return true;}
   request={kind:next.request.kind,prompt:next.request.params};
  }
  if(active.size>=4){await say(chat,'Все генераторы заняты. Повторите немного позже, выбрав генератор снова.',menuRows);return true;}
  active.add(chat);void run(chat,request.kind,request.prompt,updateId,name);return true;
 }
 return {handle};
}
