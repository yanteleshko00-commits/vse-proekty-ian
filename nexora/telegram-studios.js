// Telegram uses the same authenticated and metered endpoints as the browser.
import {randomUUID} from 'node:crypto';
import {studioAccountHeaders} from './studio-gateway.js';

const labels={chat:'💬 Чат с ИИ',text:'📝 Текст',math:'🧮 Математика',image:'🎨 Изображение',project:'📚 Проект',presentation:'📊 Презентация',game:'🎮 Игра'};
const prompts={chat:'Напишите вопрос.',text:'Опишите текст, который нужно написать.',math:'Пришлите условие задачи текстом.',image:'Опишите изображение.',project:'Напишите тему школьного проекта.',presentation:'Напишите тему презентации.',game:'Опишите игру (2–500 символов).'};
const limits={chat:3000,text:1500,math:4000,image:1200,project:180,presentation:180,game:500};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const fail=(status)=>Object.assign(Error('studio request failed'),{status});
const safeFile=name=>String(name||'material').replace(/[\\/\x00-\x1f]/g,'_').slice(0,120)||'material';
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
  for(let i=0;i<240;i++){
   await sleep(5000);
   const p=await request(account,'project','/api/generation-jobs/'+id,undefined,45000);
   if(p.status==='failed')throw fail(502);
   if(p.status==='completed'&&p.result)return p.result;
   if(i%12===11)await progress('⏳ Проект ещё создаётся: '+Math.max(0,Math.min(99,Number(p.progress)||0))+'%.');
  }
  throw fail(504);
 }
 async function generate(account,kind,prompt,progress=async()=>{}){
  if(kind==='chat')return {text:(await request(account,'lobby','/api/nexora-chat',{model:'auto',messages:[{role:'user',content:prompt}]})).answer};
  if(kind==='text')return {text:(await request(account,'text','/api/generate',{action:'create',format:'free',language:'ru',topic:prompt})).text};
  if(kind==='math'){
   const d=await request(account,'math','/api/solve',{problem:prompt,kind:'auto',grade:9,level:'basic'});
   const s=d.solution;
   if(!s)throw fail(502);
   return {text:[s.clarification,s.given?.length?'Дано: '+s.given.join(', '):'',...(Array.isArray(s.steps)?s.steps.map((v,i)=>typeof v==='string'?v:[v.title,v.explanation,v.formula,v.result,v.text].filter(Boolean).join('\n')).filter(Boolean):[]),s.answer?'Ответ: '+s.answer:'',s.verification,s.warning].filter(Boolean).join('\n\n')};
  }
  if(kind==='image'){
   const d=await request(account,'image','/api/images/generate',{prompt,ratio:'square',style:'realistic'},240000);
   const m=String(d.image||'').match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
   if(!m)throw fail(502);
   return {files:[{name:'NEXORA.'+(m[1]==='jpeg'?'jpg':m[1]),base64:m[2],mime:'image/'+m[1]}]};
  }
  if(kind==='game'){
   const d=await request(account,'lobby','/api/game/code',{idea:prompt,dimension:'auto'},600000);
   if(!d.ok||typeof d.html!=='string')throw fail(502);
   return {text:'Готовая игра в HTML. Скачайте и откройте файл в браузере. Запускайте только игры, которым доверяете.',files:[{name:'NEXORA-game.html',mime:'text/html',base64:Buffer.from(d.html).toString('base64')}]};
  }
  if(kind==='project'||kind==='presentation'){
   const requestId=randomUUID();
   const started=await request(account,'project','/api/generate-project/start',{topic:prompt,slidesCount:12,requestId},45000);
   if(!idPattern.test(started.jobId||'')||started.jobId!==requestId)throw fail(502);
   await progress('📌 Номер задания: '+requestId+'\nЕсли бот перезапустится, отправьте /status '+requestId);
   const result=await projectResult(account,requestId,progress);
   if(result.locked)return lockedProject(result,requestId);
   const files=Array.isArray(result.files)?result.files:[];
   const selected=kind==='presentation'?files.filter(f=>/^Презентация.*\.(pptx|pdf)$/i.test(f.name)):files;
   if(!selected.length)throw fail(502);
   return {text:kind==='presentation'?'Презентация готова.':'Материалы проекта готовы.',files:selected};
  }
  throw fail(400);
 }
 function lockedProject(result,id){
  const missing=result.missing==null?'':(' Не хватает '+result.missing+' генераций.');
  return {text:'🔒 Комплект готов. Цена — 9 генераций.'+missing+'\nПополните баланс: https://nexora-lobby.onrender.com/billing.html\nПосле покупки отправьте /status '+id+' или откройте https://nexora-lobby.onrender.com/studio/project/?job='+id,files:(result.previews||[]).map((f,i)=>({name:'Предпросмотр_'+(i+1)+'.png',mime:'image/png',base64:f.base64}))};
 }
 async function status(account,id){
  if(!idPattern.test(id))throw fail(400);
  const p=await request(account,'project','/api/generation-jobs/'+id,undefined,45000);
  if(p.status==='completed'){
   if(p.result?.locked){const unlocked=await request(account,'project','/api/generation-jobs/'+id,{},45000);if(unlocked.result?.locked)return lockedProject(unlocked.result,id);return {text:'Материалы проекта готовы.',files:unlocked.result?.files||[]};}
   return {text:'Материалы проекта готовы.',files:p.result?.files||[]};
  }
  if(p.status==='failed')return {text:'Генерация завершилась ошибкой. Проверьте баланс перед повтором.'};
  return {text:'⏳ Проект создаётся: '+Math.max(0,Math.min(99,Number(p.progress)||0))+'%.'};
 }
 return {generate,status};
}

export function createTelegramStudioMenu({resolveAccount,revokeAccount,generate,status,sendText,sendFile,now=Date.now}){
 const pending=new Map(),active=new Set();
 const loginRows=[[{text:'🔐 Войти / зарегистрироваться',url:'https://nexora-lobby.onrender.com/auth/start'}],[{text:'🔗 Привязать Telegram к существующему аккаунту',url:'https://nexora-lobby.onrender.com/telegram-link'}]];
 const menuRows=[[{text:'💬 Чат',callback_data:'gen_chat'},{text:'📝 Текст',callback_data:'gen_text'}],[{text:'🎨 Изображение',callback_data:'gen_image'},{text:'🧮 Математика',callback_data:'gen_math'}],[{text:'📚 Проект',callback_data:'gen_project'},{text:'📊 Презентация',callback_data:'gen_presentation'}],[{text:'💳 Мой баланс',callback_data:'gen_balance'},{text:'🔗 Связать аккаунт',callback_data:'gen_link'}],[{text:'🏠 Главное меню',callback_data:'menu'}]];
 const say=(chat,text,rows)=>sendText(chat,text,rows);
 const show=chat=>say(chat,'✨ Выберите генератор. Результат придёт сюда, а генерации списываются с общего аккаунта NEXORA. Игры: /game.',menuRows);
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
 async function run(chat,kind,prompt,updateId){
  let account;
  try{
   account=await resolveAccount(chat,updateId);
   if(!account?.user?.id||!account.sessionId)throw fail(401);
   if(kind==='balance'){
    const u=account.usage||{};
    await say(chat,'👤 '+account.user.name+'\nБесплатные генерации: '+(u.freeRequestsRemaining??0)+'\nПлатные и бонусные: '+(u.paidCredits??0)+'\nПодписка: '+(account.subscription?.active?'активна':'не активна'),menuRows);
    return;
   }
   if(kind!=='status')await say(chat,'⏳ '+labels[kind]+' — запрос принят. Подождите результат в этом чате.');
   const result=kind==='status'?await status(account,prompt):await generate(account,kind,prompt,t=>say(chat,t).catch(()=>{}));
   await deliver(chat,result);
  }catch(e){
   const code=e.status;
   if(code===401)await say(chat,'🔐 Для генераций войдите на сайте через этот же Telegram-аккаунт, затем вернитесь в бот.',loginRows).catch(()=>{});
   else if(code===402)await say(chat,'💳 Генерации закончились. Пополните общий баланс на сайте.',[[{text:'Открыть тарифы',url:'https://nexora-lobby.onrender.com/billing.html'}]]).catch(()=>{});
   else await say(chat,code===429?'Слишком много запросов. Попробуйте позже.':'⚠️ Не удалось получить результат. Проверьте баланс или статус задания перед повтором.',menuRows).catch(()=>{});
  }finally{
   if(account?.user?.id&&account.sessionId)await revokeAccount(account).catch(()=>{});
   active.delete(chat);
  }
 }
 async function handle({chatId,text,callback,updateId}){
  const chat=chatId,t=typeof text==='string'?text.trim():'';
  const cmd=t.match(/^\/([a-z]+)(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*))?$/i);
  let kind=callback?.startsWith('gen_')?callback.slice(4):cmd?.[1]?.toLowerCase();
  let prompt=cmd?.[2]?.trim()||'';
  if(callback==='studio'||kind==='studio'){pending.delete(chat);await show(chat);return true;}
  if(kind==='link'){await say(chat,'🔗 Откройте страницу привязки и войдите в свой существующий аккаунт. Подтвердите владение Telegram одноразовым кодом. Баланс и покупки сохранятся.',loginRows);return true;}
  if(kind==='cancel'||kind==='start'||kind==='menu'||callback==='menu'){pending.delete(chat);if(kind==='cancel'){await show(chat);return true;}return false;}
  if(!kind&&!callback&&t&&!t.startsWith('/')){
   const p=pending.get(chat);
   if(p&&p.expires>now()){kind=p.kind;prompt=t;}else pending.delete(chat);
  }
  if(!kind||!Object.hasOwn(labels,kind)&&!['balance','status'].includes(kind))return false;
  if(active.has(chat)){await say(chat,'⏳ Предыдущая генерация ещё выполняется.');return true;}
  if(kind==='status'&&!idPattern.test(prompt)){await say(chat,'Отправьте /status и номер задания, который прислал бот.');return true;}
  if(Object.hasOwn(labels,kind)&&!prompt){
   if(pending.size>=5000)pending.delete(pending.keys().next().value);
   pending.set(chat,{kind,expires:now()+600000});await say(chat,prompts[kind],[[{text:'Отмена',callback_data:'gen_cancel'}]]);return true;
  }
  if(Object.hasOwn(labels,kind)&&(prompt.length<2||prompt.length>limits[kind])){await say(chat,'Введите описание от 2 до '+limits[kind]+' символов.');return true;}
  if(active.size>=4){await say(chat,'Все генераторы заняты. Повторите немного позже.');return true;}
  pending.delete(chat);active.add(chat);void run(chat,kind,prompt,updateId);return true;
 }
 return {handle};
}
