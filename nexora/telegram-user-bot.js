import {createHmac,timingSafeEqual} from 'node:crypto';
import {createTelegramStudioMenu} from './telegram-studios.js';
import {createTelegramProjectFlow} from './telegram-project-flow.js';
import {createExampleDelivery} from './telegram-example-delivery.js';
import {projectPrices} from './project-prices.js';
import {lobbyOrigin as SITE,projectOrigin,amvera} from './telegram-hosts.js';
import {runPolling} from './telegram-polling.js';
const CHANNEL='https://t.me/nexoratop',PATH='/telegram-user-webhook';
const commands=[{command:'start',description:'Главное меню'},{command:'studio',description:'Открыть студии'},{command:'prices',description:'Стоимость проекта'},{command:'bonus',description:'Получить бонусы'},{command:'news',description:'Новости NEXORA'},{command:'help',description:'Помощь'},{command:'qr',description:'Сканировать QR для входа'}];
const link=(text,path)=>({text,url:SITE+path}),button=(text,callback_data)=>({text,callback_data});
const back=[button('🏠 Главное меню','menu')];
const screens={
 menu:{text:'👋 Добро пожаловать в NEXORA!\n\nСоздавайте школьные проекты и управляйте аккаунтом. Все остальные инструменты доступны на сайте. Выберите раздел:',rows:[[link('🚀 Открыть NEXORA','/')],[button('✨ Студии','studio'),button('💳 Стоимость проекта','prices')],[button('🎁 Бонусы','bonus'),button('❓ Помощь','help')],[button('📢 Новости','news')],[button('📷 Сканировать QR','qr')]]},
 studio:{text:'📚 Проекты NEXORA\n\nГенерации временно доступны на сайте после входа в аккаунт.',rows:[[link('📚 Проекты','/studio/project/')],[link('👤 Мой профиль','/profile')],[link('🌐 Все инструменты сайта','/')],back]},
 prices:{text:'💳 Стоимость школьного проекта — '+projectPrices.telegram+' ₽.\n\nВ Telegram предусмотрена покупка только проектов. Отдельная оплата проекта пока недоступна. Пакеты генераций и подписки в боте не продаются.',rows:[back]},
 bonus:{text:'🎁 Бонусные генерации\n\nВыполняйте доступные квесты, приглашайте друзей и получайте бонусы. Условия и статус заданий доступны на сайте.',rows:[[link('Открыть задания','/earn')],back]},
 news:{text:'📢 Новости NEXORA\n\nОбновления, анонсы и новые функции — в нашем официальном канале.',rows:[[{text:'Перейти в канал',url:CHANNEL}],back]},
 help:{text:'❓ Помощь\n\nДля начала откройте NEXORA и войдите в аккаунт. Выберите студию, опишите задачу и запустите генерацию. Баланс и тарифы доступны на сайте.\n\nЯ бот-навигатор: не принимаю пароли, платежи или файлы и не запускаю генерации в Telegram. Для общения с ИИ откройте NEXORA Chat.',rows:[[link('💬 Открыть чат с ИИ','/chat')],[link('🌐 На сайт','/')],back]}
};
function route(text){
 const t=String(text||'').trim().toLowerCase().slice(0,200);
 const cmd=t.match(/^\/([a-z]+)(?:@[a-z0-9_]+)?(?:\s|$)/)?.[1];
 if(cmd)return ({start:'menu',menu:'menu',studio:'studio',prices:'prices',bonus:'bonus',news:'news',help:'help',qr:'qr'})[cmd]||'help';
 if(t==='📷 сканировать qr')return 'qr';
 if(/тариф|цен|оплат|подписк|баланс|стоимост/.test(t))return 'prices';
 if(/бонус|квест|реферал|приглас|бесплат/.test(t))return 'bonus';
 if(/новост|канал|обновлен/.test(t))return 'news';
 if(/студи|презентац|проект|картин|изображ|математ|текст|генер/.test(t))return 'studio';
 if(/^(привет|здравствуй|здравствуйте|меню|начать|hi|hello)[!. ]*$/.test(t))return 'menu';
 return 'help';
}
export function createTelegramUserBot({env=process.env,fetcher=fetch,now=Date.now,confirmLogin=null,confirmLink=null,generation=null,admin=null}={}){
 const token=String(env.TELEGRAM_BOT_TOKEN||'').trim();
 const enabled=/^\d+:[A-Za-z0-9_-]{20,}$/.test(token);
 const secret=createHmac('sha256',token).update('nexora-user-webhook-v1').digest('hex');
 const methods=new Set(['getUpdates','deleteWebhook','getMe','getWebhookInfo','setWebhook','setMyCommands','setMyName','getChat','setChatTitle','setChatDescription','setMyDescription','setMyShortDescription','setChatMenuButton','sendMessage','editMessageText','deleteMessage','answerCallbackQuery','getChatMember']);
 const seen=new Map(),chatQueues=new Map(),visitorWindows=new Map();let active=0,windowStart=0,windowCount=0,identity=null,identityPromise=null,identityRetry=0;
 async function api(method,body={},signal){
  if(!enabled||!methods.has(method))throw Error('bot_unavailable');
  try{
   const r=await fetcher('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(38000)]):AbortSignal.timeout(7000)});
   const j=await r.json().catch(()=>null);
   if(!r.ok||j?.ok!==true)throw Object.assign(Error('telegram_error'),{status:r.status||j?.error_code,retryAfter:j?.parameters?.retry_after});
   if(amvera && method==='sendMessage')console.info('[telegram] reply accepted');
   return j.result;
  }catch(e){throw Object.assign(Error('telegram_error'),{status:Number(e.status)||0,retryAfter:Number(e.retryAfter)||0});}
 }
 async function isSubscribed(userId){
  const member=await api('getChatMember',{chat_id:'@nexoratop',user_id:userId});
  return ['creator','administrator','member'].includes(member?.status)||(member?.status==='restricted'&&member.is_member===true);
 }
 async function requireSubscription(chatId,userId,retry='subscription_check'){
  let subscribed;
  try{subscribed=await isSubscribed(userId);}catch{subscribed=null;}
  if(subscribed===true)return true;
  const text=subscribed===null?'⚠️ Не удалось проверить подписку. Попробуйте ещё раз.':'🔒 Для доступа к боту NEXORA подпишитесь на наш официальный Telegram-канал.\n\nПосле подписки нажмите «Проверить подписку».';
  await loginScreen(chatId,text,[[{text:'📢 Подписаться на NEXORA',url:CHANNEL}],[button('✅ Проверить подписку',retry)]]);
  return false;
 }
 async function sendFile(chatId,name,bytes){
  if(!enabled)throw Error('bot_unavailable');
  const body=new FormData();body.set('chat_id',String(chatId));body.set('document',new Blob([bytes]),name);
  const r=await fetcher('https://api.telegram.org/bot'+token+'/sendDocument',{method:'POST',body,redirect:'error',signal:AbortSignal.timeout(90000)});
  const j=await r.json();if(!r.ok||j?.ok!==true)throw Error('telegram_error');
 }
 const projectFlow=generation?.checkout?createTelegramProjectFlow({
  request:generation.checkout,now,sendFile,
  getBotUsername:async()=>{if(identity?.username)return identity.username;const info=await api('getMe');if(!info?.is_bot||!/^[A-Za-z0-9_]{5,32}$/.test(info.username||''))throw Error('bot_unavailable');identity={username:info.username,id:info.id};return info.username;},
  sendText:(chat,text,rows)=>api('sendMessage',{chat_id:chat,text,...(rows?{reply_markup:{inline_keyboard:rows}}:{}),link_preview_options:{is_disabled:true}}),
  editText:(chat,messageId,text,rows)=>api('editMessageText',{chat_id:chat,message_id:messageId,text,...(rows?{reply_markup:{inline_keyboard:rows}}:{}),link_preview_options:{is_disabled:true}}),
  deleteMessage:(chat,messageId)=>api('deleteMessage',{chat_id:chat,message_id:messageId})
 }):null;
 const exampleDelivery=generation?.checkout?createExampleDelivery({request:generation.checkout,sendText:(chat,text,rows)=>api('sendMessage',{chat_id:chat,text,...(rows?{reply_markup:{inline_keyboard:rows}}:{}),link_preview_options:{is_disabled:true}}),sendFile,fetcher,now}):null;
 const menuPayload=(chat,text)=>({chat_id:chat,text,reply_markup:{keyboard:[[{text:'🚀 Создать проект'}],[{text:'📚 Посмотреть примеры проектов'}],[{text:'👤 Мой профиль'},{text:'📈 Заработать'}],[{text:'💳 Стоимость проекта'},{text:'📢 Новости'}],[{text:'❓ Помощь'},{text:'📷 Сканировать QR'}]],resize_keyboard:true,is_persistent:true,one_time_keyboard:false}});
 // Every studio action below is reached only after a fresh subscription check.
 const studioMenu=generation?createTelegramStudioMenu({...generation,checkoutOnly:!!projectFlow||env.RENDER==='true'||env.NEXORA_TELEGRAM_PROJECT_CHECKOUT==='1',now,sendMenu:(chat,text)=>api('sendMessage',menuPayload(chat,text)),sendText:(chat,text,rows)=>api('sendMessage',{chat_id:chat,text,...(rows?{reply_markup:{inline_keyboard:rows}}:{}),link_preview_options:{is_disabled:true}}),editText:(chat,messageId,text)=>api('editMessageText',{chat_id:chat,message_id:messageId,text,link_preview_options:{is_disabled:true}}),sendFile}):null;
 const botCommands=studioMenu?[...commands,...[
  ['project','Создать проект'],['examples','Посмотреть примеры проектов'],['profile','Мой профиль'],['link','Объединить аккаунт'],['status','Статус проекта'],['cancel','Отмена выбора']
 ].map(([command,description])=>({command,description}))]:commands;
 async function loginInfo(){
  if(!enabled||typeof confirmLogin!=='function')return null;
  if(identity)return identity;
  if(identityPromise)return identityPromise;
  if(now()<identityRetry)return null;
  identityPromise=(async()=>{try{const me=await api('getMe');if(me?.is_bot!==true||!/^\w{5,32}$/.test(me.username||''))return null;identity={username:me.username,id:me.id};return identity;}catch{return null;}finally{identityRetry=now()+30000;identityPromise=null;}})();
  return identityPromise;
 }
 const loginPattern=/^[A-Za-z0-9_-]{32}$/;
 async function loginScreen(chatId,text,rows=[]){await api('sendMessage',{chat_id:chatId,text,reply_markup:{inline_keyboard:rows},link_preview_options:{is_disabled:true}});}
 async function handleLink(m,from,cb){
  const cmd=!cb&&typeof m.text==='string'?m.text.match(/^\/start(?:@[A-Za-z0-9_]+)?\s+nxlink_([A-Za-z0-9_-]{32})\s*$/):null;
  const check=typeof cb?.data==='string'&&cb.data.startsWith('nxlinkcheck_')?cb.data.slice(12):null;
  if(!cmd&&!(check&&loginPattern.test(check)))return false;
  const challenge=cmd?cmd[1]:check;
  if(typeof confirmLink!=='function'){await loginScreen(m.chat.id,'Привязка Telegram временно недоступна.');return true;}
  if(cmd){await loginScreen(m.chat.id,'🔗 Привязка Telegram к NEXORA\n\nПодтвердите только если вы сами нажали «Начать привязку» в своём аккаунте на сайте. Это не создаст новый аккаунт.',[[button('✅ Подтвердить привязку','nxlinkcheck_'+challenge)]]);return true;}
  if(!await requireSubscription(m.chat.id,from.id,'nxlinkcheck_'+challenge))return true;
  try{
   const proof=await confirmLink({challenge,telegramId:from.id});
   if(!/^\d{6}$/.test(proof?.code||''))throw Error('invalid proof');
   await loginScreen(m.chat.id,'Код привязки: '+proof.code+'\nВведите его на странице NEXORA, где начали привязку. Никому не передавайте этот код.');
  }catch{await loginScreen(m.chat.id,'Ссылка привязки истекла или уже использована. Начните привязку заново на сайте.');}
  return true;
 }
 async function handleLogin(m,from,cb){
  const scanned=!cb&&typeof m.web_app_data?.data==='string'?m.web_app_data.data.match(/^nxlogin_([A-Za-z0-9_-]{32})$/):null;
  const cmd=!cb&&typeof m.text==='string'?m.text.match(/^\/start(?:@[A-Za-z0-9_]+)?\s+nxlogin_([A-Za-z0-9_-]{32})\s*$/):null;
  const check=typeof cb?.data==='string'&&cb.data.startsWith('nxcheck_')?cb.data.slice(8):null;
  if(!cmd&&!scanned&&!(check&&loginPattern.test(check)))return false;
  const challenge=cmd?cmd[1]:scanned?scanned[1]:check;
  if(typeof confirmLogin!=='function'){await loginScreen(m.chat.id,'Вход через Telegram временно недоступен.');return true;}
  const rows=[[{text:'📢 Подписаться на канал',url:CHANNEL}],[button('✅ Подтвердить мой вход','nxcheck_'+challenge)]];
  if(cmd||scanned){await loginScreen(m.chat.id,'🔐 Вход в NEXORA\n\nЕсли вы сами начали вход на сайте, подпишитесь на официальный канал NEXORA, затем нажмите «Подтвердить мой вход». Подтверждайте только вход, начатый вами на своём устройстве.',rows);return true;}
  if(!await requireSubscription(m.chat.id,from.id,'nxcheck_'+challenge))return true;
  try{
   const proof=await confirmLogin({challenge,telegramId:from.id,name:[from.first_name,from.last_name].filter(x=>typeof x==='string').join(' ').slice(0,60)});
   if(proof?.automatic===true){await loginScreen(m.chat.id,'✅ Вход подтверждён!\n\nСайт автоматически откроет ваш аккаунт. Вводить код не нужно.'.replace(/\n/g,'\n'));return true;}
   if(!/^(?:\d{6}|\d{8})$/.test(proof?.code||''))throw Error('invalid proof');
   await loginScreen(m.chat.id,'✅ Подписка подтверждена!\n\nВаш одноразовый код входа: '+proof.code+'\n\nВернитесь в браузер, где начали вход, и введите этот код. Никому его не сообщайте. Код действует до истечения 10 минут с начала входа.');
  }catch{await loginScreen(m.chat.id,'Ссылка входа устарела или сервис временно недоступен. Начните вход заново на сайте NEXORA.');}
  return true;
 }
 async function updateBrand(bot){
  const name=await api('setMyName',{name:'NEXORA'}).then(()=>true,()=>false);
  let channel=false;
  try{
   const chat=await api('getChat',{chat_id:'@nexoratop'});
   if(chat?.type!=='channel'||chat?.username?.toLowerCase()!=='nexoratop')return {name,channel};
   const member=await api('getChatMember',{chat_id:chat.id,user_id:bot.id});
   if(member?.status!=='creator'&&!(member?.status==='administrator'&&member?.can_change_info===true))return {name,channel};
   const brand=s=>String(s||'').replace(/nexalvi|нексалви|нексорой|nexora|нексора/gi,'NEXORA');
   const title=brand(chat.title);
   const nextTitle=/NEXORA/i.test(title)?title:'NEXORA';
   const description=brand(chat.description);
   if(chat.title!==nextTitle)await api('setChatTitle',{chat_id:chat.id,title:nextTitle});
   if(description!==String(chat.description||''))await api('setChatDescription',{chat_id:chat.id,description:description.slice(0,255)});
   const actual=await api('getChat',{chat_id:chat.id});
   channel=actual?.title===nextTitle&&String(actual.description||'')===description.slice(0,255);
  }catch{}
  return {name,channel};
 }
 async function setup(){
  if(amvera)return {ready:false,reason:'polling_only'};
  if(!enabled)return {ready:false,reason:'not_configured'};
  const bot=await api('getMe'),existing=await api('getWebhookInfo');
  if(bot?.is_bot!==true||!/^\w{5,32}$/.test(bot.username||''))throw Error('bot_unavailable');
  identity={username:bot.username,id:bot.id};
  if(existing?.url&&existing.url!==SITE+PATH)return {ready:false,reason:'existing_webhook_conflict'};
  await api('setWebhook',{url:SITE+PATH,secret_token:secret,max_connections:15,allowed_updates:['message','callback_query'],drop_pending_updates:false});
  const settings=await Promise.allSettled([
   api('setMyCommands',{commands:botCommands,scope:{type:'all_private_chats'}}),
   api('setMyDescription',{description:studioMenu?'NEXORA — школьные проекты, профиль, баланс и история покупок в Telegram. Математика, русский язык, изображения и чат доступны на сайте.':'NEXORA — студии ИИ для проектов и изображений. Откройте меню, узнайте о тарифах и бонусах, перейдите к генерации на сайте.'}),
   api('setMyShortDescription',{short_description:'NEXORA: школьные проекты, профиль, бонусы и новости.'}),
   api('setChatMenuButton',{menu_button:{type:'commands'}})
  ]);
  const branding=await updateBrand(bot);
  const info=await api('getWebhookInfo');
  return {branding,ready:info?.url===SITE+PATH,username:bot.username,menuReady:settings.every(s=>s.status==='fulfilled'),pending:Number(info?.pending_update_count||0)};
 }
 function prune(map,cutoff,max){for(const [k,v] of map)if(v<cutoff)map.delete(k);while(map.size>=max)map.delete(map.keys().next().value);}
 async function handle(req,res,url,{readJson,send}){
  if(url.pathname!==PATH)return false;
  let replied=false;
  const reply=(status)=>{if(!replied){replied=true;send(res,status,'',{ 'Cache-Control':'no-store' });}return true;};
  const fast=env.RENDER==='true'&&env.NEXORA_TELEGRAM_FAST_REPLIES!=='0';
  const fastMessage=body=>{if(replied)throw Error('webhook_already_replied');replied=true;send(res,200,JSON.stringify({method:'sendMessage',...body}),{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});return true;};
  if(amvera)return reply(404);
  if(!enabled)return reply(503);
  const header=req.headers['x-telegram-bot-api-secret-token'];
  if(typeof header!=='string'||Buffer.byteLength(header)!==Buffer.byteLength(secret)||!timingSafeEqual(Buffer.from(header),Buffer.from(secret)))return reply(403);
  if(req.method!=='POST')return reply(405);
  let u;try{u=await readJson(req,131072);}catch{return reply(400);}
  return dispatch(u,reply,fast,fastMessage);
 }
 async function dispatch(u,reply,fast=false,fastMessage=null){
  if(!Number.isSafeInteger(u?.update_id))return reply(400);
  const cb=u.callback_query,m=cb?.message||u.message,from=cb?.from||m?.from;
  if(m?.chat?.type!=='private'||!Number.isSafeInteger(m.chat.id)||from?.is_bot||from?.id!==m.chat.id)return reply(200);
  const t=now();prune(seen,t-3600000,5000);
  if(seen.has(u.update_id))return reply(200);
  if(t-windowStart>=60000){windowStart=t;windowCount=0;for(const [id,w] of visitorWindows)if(t-w.start>=60000)visitorWindows.delete(id);}
  const chatId=m.chat.id;
  let queue=chatQueues.get(chatId),visitor=visitorWindows.get(chatId);
  if(!visitor||t-visitor.start>=60000)visitor={start:t,count:0};
  // Keep the webhook bounded while allowing different chats to run concurrently.
  // Never discard quick legitimate commands; serialize steps within each chat.
  if(active>=15||windowCount>=240||visitor.count>=60||(queue?.pending||0)>=4)return reply(429);
  if(!queue){queue={tail:Promise.resolve(),pending:0};chatQueues.set(chatId,queue);}
  const previous=queue.tail;
  let release;
  queue.tail=new Promise(resolve=>{release=resolve;});
  queue.pending++;
  seen.set(u.update_id,t);visitor.count++;visitorWindows.set(chatId,visitor);windowCount++;active++;
  // Dismiss Telegram's button spinner immediately, without delaying the actual reply.
  if(cb?.id)void api('answerCallbackQuery',{callback_query_id:cb.id}).catch(()=>{});
  try{
   await previous;
   if(admin&&await admin({chatId:m.chat.id,text:m.text,callback:cb?.data,updateId:u.update_id,send:loginScreen}))return reply(200);
   if(await handleLink(m,from,cb))return reply(200);
   if(await handleLogin(m,from,cb))return reply(200);
   // Check every private update, including old buttons and previously registered users.
   if(!await requireSubscription(m.chat.id,from.id))return reply(200);
   if(cb?.data==='subscription_check'){
    if(studioMenu){await studioMenu.handle({chatId:m.chat.id,text:'/start',updateId:u.update_id,name:[from.first_name,from.last_name].filter(x=>typeof x==='string').join(' ').slice(0,120)});}
    else await loginScreen(m.chat.id,screens.menu.text,screens.menu.rows);
    return reply(200);
   }
   if(cb?.data==='qr'||(!cb&&route(m.text)==='qr')){await api('sendMessage',{chat_id:m.chat.id,text:'📷 Откройте сканер и наведите камеру на QR-код входа NEXORA. Подтверждайте только свой вход. После сканирования нажмите «Подтвердить мой вход» — браузер войдёт автоматически.',reply_markup:{keyboard:[[{text:'📷 Сканировать QR',web_app:{url:SITE+'/telegram-qr'}}]],resize_keyboard:true,one_time_keyboard:false}});return reply(200);}
   if(cb?.data==='project_examples'||(!cb&&(['📚 Примеры проектов','📚 Посмотреть примеры проектов'].includes(m.text)||/^\/examples(?:@[a-z0-9_]+)?\s*$/i.test(m.text||'')))){if(exampleDelivery)void exampleDelivery.deliver(m.chat.id).catch(()=>{});else await loginScreen(m.chat.id,'📚 Посмотрите реальные демонстрационные работы NEXORA.',[[{text:'Открыть каталог',url:projectOrigin+'/project-examples.html'}]]);return reply(200);}
   if(projectFlow&&await projectFlow.handle({chatId:m.chat.id,text:m.text,callback:cb?.data}))return reply(200);
   if(studioMenu&&await studioMenu.handle({chatId:m.chat.id,text:m.text,callback:cb?.data,replyMenu:fast?(chat,text)=>fastMessage(menuPayload(chat,text)):undefined,updateId:u.update_id,name:[from.first_name,from.last_name].filter(x=>typeof x==='string').join(' ').slice(0,120)}))return reply(200);
   const name=cb?(Object.hasOwn(screens,cb.data)?cb.data:'help'):route(m.text);
   const screen=screens[name];
   const payload={chat_id:m.chat.id,text:projectFlow&&name==='prices'?'✨ Персональный школьный проект — 299 ₽ за весь комплект.\n\nТекст проекта, проектный продукт, презентация на 12 слайдов и текст защиты. Сначала оцените предварительные материалы, затем оплатите один раз и уточните данные автора. Начните с /project.':projectFlow&&name==='help'?'❓ Отправьте /project, чтобы создать проект. Регистрация на сайте не нужна. После предпросмотра оплатите проект и укажите данные автора.':studioMenu&&name==='help'?'❓ Создайте проект через /project или откройте профиль через /profile. Баланс общий: /balance. Другие генераторы доступны на сайте. Не отправляйте пароли или коды входа.':screen.text,reply_markup:{inline_keyboard:screen.rows},link_preview_options:{is_disabled:true}};
   if(fast)return fastMessage(payload);
   await api('sendMessage',payload);
   return reply(200);
  }catch{
   if(amvera)console.warn('[telegram] update handler failed');
   // Avoid re-sending a possibly delivered message after an ambiguous timeout.
   return reply(200);
  }finally{active--;queue.pending--;release();if(queue.pending===0)chatQueues.delete(chatId);}
 }
 async function poll(signal){
  if(!enabled||!amvera)throw Error('polling_disabled');
  return runPolling({signal,api,dispatch:async u=>{
   const status=await dispatch(u,code=>code);
   return status;
  }});
 }
 return {handle,setup,enabled,loginInfo,poll};
}
