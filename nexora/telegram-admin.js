import {lobbyOrigin,projectOrigin} from './telegram-hosts.js';
// Private administration over the existing authenticated Telegram webhook.
import {randomBytes} from 'node:crypto';
import {visitorSnapshot} from './visitor-analytics.js';
const button=(text,callback_data)=>({text,callback_data});
const menu=[[button('📊 Сводка','nxadm:stats'),button('👥 Пользователи','nxadm:users')],[button('💳 Платежи','nxadm:payments'),button('🟢 Онлайн','nxadm:online')],[{text:'🔐 Полная админ-панель',url:lobbyOrigin+'/developer'}]];
menu.push([button('📚 Каталог проектов','nxadm:catalog')]);
const back=[[button('← Админ-меню','nxadm:menu')]];
const clean=(value,max=65)=>String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,max);
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export function createTelegramAdmin({env=process.env,resolveAccount,revokeAccount,authOrigin,catalogRequest,fetcher=fetch,visitors=visitorSnapshot}={}){
 const approvals=new Map();
 async function request(path,body){
  const key=String(env.NEXORA_CONSOLE_SECRET||'');
  if(key.length<32||typeof authOrigin!=='function')throw Error('unavailable');
  const r=await fetcher(authOrigin()+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('unavailable');return r.json();
 }
 async function users(){const data=await request('/v1/console/users');if(!Array.isArray(data.users))throw Error('invalid_response');return data.users;}
 return async function handle({chatId,text,callback,updateId,send}){
  if(typeof text==='string'&&/^\/adminid(?:@[a-z0-9_]+)?\s*$/i.test(text)&&Number.isSafeInteger(chatId)&&chatId>0){await send(chatId,'Ваш Telegram ID: '+chatId+'\nПередайте его владельцу NEXORA для настройки доступа.');return true;}
  const cmd=typeof text==='string'&&/^\/admin(?:@[a-z0-9_]+)?\s*$/i.test(text);
  if(!cmd&&!(typeof callback==='string'&&callback.startsWith('nxadm:')))return false;
  const owner=String(env.NEXORA_ADMIN_EMAIL||'').trim().toLowerCase();
  const configuredId=String(env.NEXORA_ADMIN_TELEGRAM_ID||'').trim();
  const delegateId=String(env.NEXORA_DELEGATE_ADMIN_TELEGRAM_ID||'').trim();
  const delegate=Number.isSafeInteger(chatId)&&chatId>0&&/^[1-9]\d{0,15}$/.test(delegateId)&&delegateId===String(chatId);
  if(!owner||owner.endsWith('@telegram.nexora.invalid')||(!delegate&&(typeof resolveAccount!=='function'||typeof revokeAccount!=='function'||(configuredId&&configuredId!==String(chatId))))){await send(chatId,'⛔ Доступ закрыт.');return true;}
  let account;
  if(!delegate){try{account=await resolveAccount(chatId,updateId);}catch{await send(chatId,'⛔ Доступ закрыт или NEXORA ID недоступен.');return true;}}
  try{
   if(!delegate&&String(account?.user?.email||'').trim().toLowerCase()!==owner){await send(chatId,'⛔ Доступ закрыт.');return true;}
   let action=cmd?'menu':callback.slice(6),approved=false;
   for(const [key,value] of approvals)if(value.expires<Date.now())approvals.delete(key);
   if(action.startsWith('approve:')){const key=action.slice(8),a=approvals.get(key);if(!a||a.chatId!==chatId){await send(chatId,'Подтверждение устарело.',back);return true;}approvals.delete(key);approved=true;action='confirm'+a.op+':'+a.id;}
   else {for(const [key,value] of approvals)if(value.chatId===chatId)approvals.delete(key);}
   if(action.startsWith('confirm')&&!approved){await send(chatId,'Требуется новое подтверждение.',back);return true;}
   if(action==='menu'){await send(chatId,'🛡 NEXORA • Администратор\nВыберите раздел.',menu);return true;}
   if(action==='catalog'){await send(chatId,'📚 Создать новый демонстрационный проект без данных покупателей. Выберите тему. Повторное нажатие проверит статус.',[[button('Какие проекты создаёт NEXORA','nxadm:catalog:nexora')],[button('Как выжить в мире','nxadm:catalog:survival')],[button('Экология','nxadm:catalog:ecology')],[button('ИИ в жизни','nxadm:catalog:technology')],[button('Сон и учёба','nxadm:catalog:health')],[button('Солнечная система','nxadm:catalog:space'),button('Цвет и дизайн','nxadm:catalog:art')],[{text:'Открыть каталог',url:projectOrigin+'/project-examples.html'}],...back]);return true;}
   if(/^catalog:(nexora|survival|ecology|technology|health|space|art)$/.test(action)){if(typeof catalogRequest!=='function')throw Error('unavailable');const r=await catalogRequest('catalog-generate',chatId,{slug:action.split(':')[1]});await send(chatId,r.status==='completed'?'✅ Реальный пример опубликован.':'⏳ Генерация демонстрационного проекта запущена. Нажмите тему снова для проверки.',[[button('← Каталог','nxadm:catalog')]]);return true;}
   if(action==='online'){
    const v=visitors(),t=v.totals||{};await send(chatId,'🟢 Посещаемость\nАктивных браузеров: '+(t.online??0)+'\nГостей: '+(t.guests??0)+'\nС аккаунтом: '+(t.registered??0)+'\nПросмотров за 24 часа: '+(t.views24h??0)+'\n\n'+(v.sites||[]).map(s=>clean(s.name)+': '+s.online).join('\n')+'\n\nДанные текущего процесса, не уникальные люди.',back);return true;
   }
   const all=await users();
   if(action==='stats'){
    await send(chatId,'📊 Аккаунты NEXORA\nВсего: '+all.length+'\nЗаблокировано: '+all.filter(u=>u.banned).length+'\nЗапросов: '+all.reduce((a,u)=>a+Number(u.usage_event_count||0),0),back);return true;
   }
   if(action==='payments'){
    const sum=k=>all.reduce((a,u)=>a+Number(u[k]||0),0);
    await send(chatId,'💳 Учтённые покупки NEXORA ID\nПакеты: '+sum('package_purchase_count')+'\nСумма: '+sum('package_spent_rub')+' ₽\nЗимний протокол: '+sum('winter_purchase_count')+'\nСумма: '+sum('winter_spent_rub')+' ₽\n\nОтдельные оплаты проектов Telegram здесь не учтены.',back);return true;
   }
   if(action==='users'){
    const recent=all.filter(u=>uuid.test(u.id)).slice(0,10);
    await send(chatId,'👥 Последние аккаунты ('+recent.length+' из '+all.length+')', [...recent.map(u=>[button((u.banned?'🔴 ':'🟢 ')+clean(u.name,45),'nxadm:user:'+u.id)]),...back]);return true;
   }
   const match=/^(user|ban|unban|confirmban|confirmunban):(.+)$/.exec(action);
   if(!match||!uuid.test(match[2])){await send(chatId,'Неизвестная команда.',back);return true;}
   const [_,op,id]=match,u=all.find(x=>x.id===id);
   if(!u){await send(chatId,'Аккаунт не найден.',back);return true;}
   const self=id===account?.user?.id||String(u.email||'').toLowerCase()===owner;
   if(op==='user'){
    const rows=self?[]:[[button(u.banned?'Разблокировать':'Заблокировать','nxadm:'+(u.banned?'unban':'ban')+':'+id)]];
    await send(chatId,'👤 '+clean(u.name)+'\nСтатус: '+(u.banned?'заблокирован':'активен')+'\nПлатные генерации: '+clean(u.purchasedCreditsRemaining,20)+'\nБонусные: '+clean(u.bonusCreditsRemaining,20)+'\nПокупок пакетов: '+Number(u.package_purchase_count||0),[...rows,[button('← Пользователи','nxadm:users')],...back]);return true;
   }
   if(self){await send(chatId,'Нельзя изменить аккаунт владельца.',back);return true;}
   const ban=op.endsWith('ban')&&!op.endsWith('unban');
   if(op==='ban'||op==='unban'){
    const key=randomBytes(12).toString('hex');if(approvals.size>=100)approvals.delete(approvals.keys().next().value);approvals.set(key,{chatId,op,id,expires:Date.now()+120000});
    await send(chatId,(ban?'Заблокировать ':'Разблокировать ')+clean(u.name)+'?',[[button('Подтвердить','nxadm:approve:'+key)],[button('Отмена','nxadm:user:'+id)]]);return true;
   }
   const result=await request('/v1/console/users',{id,action:ban?'ban':'unban'});
   if(result?.user?.id!==id||result.user.banned!==ban)throw Error('not_confirmed');
   await send(chatId,ban?'✅ Аккаунт заблокирован.':'✅ Аккаунт разблокирован.',back);
  }catch{await send(chatId,'⚠️ Запрос не подтверждён сервером. Проверьте админ-панель.',back);}
  finally{if(account?.sessionId&&account?.user?.id)await revokeAccount(account).catch(()=>{});}
  return true;
 };
}
