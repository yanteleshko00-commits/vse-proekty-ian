// Bot-only project conversation. Disabled until durable order storage, raster preview,
// final personalization, and a compliant payment provider are connected.
// The store must atomically serialize transactions for each authenticated user.
import {randomUUID} from 'node:crypto';
import {projectProgress} from './telegram-studios.js';
const fields=[['className','В каком классе вы учитесь?'],['fullName','Напишите имя и фамилию.'],['school','Напишите название школы.']];
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const button=(text,callback_data)=>({text,callback_data});
export function createTelegramProjectFlow({store,generateDemo,sendPreview,sendText,editText,checkout,personalize,deliverFinal,enabled=false}){
 if(enabled&&(!store?.transaction||!store?.read||!generateDemo||!sendPreview||!checkout||!personalize||!deliverFinal))throw Error('Project flow dependencies not configured');
 const say=(chat,text,rows)=>sendText(chat,text,rows);
 const unlock=o=>[[button('УБРАТЬ БЛЮР 🔥','nxpu_'+o.id)]];
 async function handle({chat,userId,text='',callback}){
  if(!enabled)return false;
  if(!uuid.test(userId||''))throw Error('Authenticated user required');
  const current=await store.read(userId);
  const action=String(callback||'').match(/^nx(pu|pc|pr)_([a-f0-9-]{36})$/i);
  const start=!callback&&['🚀 Создать проект','/project'].includes(text.trim());
  if(!start&&!action&&(!current||!['topic','details'].includes(current.state)||callback||!text.trim()||text.startsWith('/')))return false;
  await store.transaction(userId,async tx=>{
   let o=await tx.get();
   if(start){
    if(o&&['generating','preview','payment','details','finalizing'].includes(o.state)){
     const rows=o.state==='preview'?unlock(o):o.state==='payment'?[[button('Проверить оплату','nxpc_'+o.id)]]:o.state==='finalizing'?[[button('Получить файлы','nxpr_'+o.id)]]:undefined;
     await say(chat,o.state==='details'?fields[o.step][1]:'У вас уже есть незавершённый проект.',rows);return;
    }
    o={id:randomUUID(),userId,state:'topic'};await tx.save(o);
    await say(chat,'🚀 Напишите тему индивидуального проекта.');return;
   }
   if(action&&(!o||o.id!==action[2])){await say(chat,'Эта кнопка относится к другому проекту.');return;}
   if(!o)return;
   if(o.state==='topic'&&!action){
    const topic=text.trim();if(topic.length<2||topic.length>180){await say(chat,'Введите тему от 2 до 180 символов.');return;}
    o={...o,topic,state:'generating'};await tx.save(o);
    let messageId,last='';
    const progress=async job=>{const display=projectProgress(job);if(last===display)return;try{if(messageId&&editText)await editText(chat,messageId,display);else messageId=(await say(chat,display))?.message_id;last=display;}catch{}};
    await progress({progress:0});
    try{
     // Only opaque retained artifact identifiers may be returned by generateDemo.
     const d=await generateDemo({orderId:o.id,userId,topic,progress});
     if(!uuid.test(d?.projectId||'')||!d?.previewRef||!d?.durable)throw Error('No durable demo');
     o={...o,state:'preview',projectId:d.projectId,previewRef:d.previewRef};await tx.save(o);
     await progress({status:'completed'});
     await sendPreview(chat,o.previewRef,{userId,projectId:o.projectId});
     await say(chat,'✅ ПРОЕКТ ГОТОВ',unlock(o));
    }catch(e){if(o.state==='generating'){o={...o,state:'failed'};await tx.save(o);await say(chat,'⚠️ Не удалось создать демоверсию. Оплата не списана.');}else{await say(chat,'Демоверсия сохранена. Повторите запрос.',[[button('Показать демоверсию','nxpr_'+o.id)]]);}}
    return;
   }
   if(action?.[1]==='pr'&&o.state==='preview'){await sendPreview(chat,o.previewRef,{userId,projectId:o.projectId});await say(chat,'✅ ПРОЕКТ ГОТОВ',unlock(o));return;}
   if(action?.[1]==='pu'&&['preview','payment'].includes(o.state)){
    const p=await checkout.create(o);
    if(!uuid.test(p.paymentId||''))throw Error('Invalid payment');
    o={...o,state:'payment',paymentId:p.paymentId};await tx.save(o);
    const rows=[...(p.confirmationUrl?[[{text:'💳 Перейти к оплате',url:p.confirmationUrl}]]:[]),[button('✅ Проверить оплату','nxpc_'+o.id)]];
    await say(chat,'🔐 Убрать блюр — 299 ₽\n\nОплата открывает только этот проект.',rows);return;
   }
   if(action?.[1]==='pc'&&o.state==='payment'){
    const p=await checkout.status(o);
    if(p.paymentId!==o.paymentId||p.paid!==true){await say(chat,'Платёж ещё не подтверждён.',[[button('Проверить оплату','nxpc_'+o.id)]]);return;}
    o={...o,state:'details',step:0,answers:{}};await tx.save(o);await say(chat,'✅ Оплата подтверждена!\n\n'+fields[0][1]);return;
   }
   if(o.state==='details'&&!action){
    const value=text.trim(),max=[30,120,160][o.step];
    if(value.length<2||value.length>max){await say(chat,fields[o.step][1]);return;}
    o={...o,answers:{...o.answers,[fields[o.step][0]]:value},step:o.step+1};
    if(o.step<fields.length){await tx.save(o);await say(chat,fields[o.step][1]);return;}
    o.state='finalizing';await tx.save(o);
   }
   if(o.state==='finalizing'&&(!action||action[1]==='pr')){
    try{
     const p=await checkout.status(o);
     if(p.paid!==true||p.paymentId!==o.paymentId)throw Error('Payment not verified');
     const final=await personalize({orderId:o.id,userId,projectId:o.projectId,answers:o.answers});
     await deliverFinal(chat,final,{userId,projectId:o.projectId});
     await tx.save({...o,state:'delivered',answers:undefined});
     await say(chat,'✅ Ваш проект готов и сохранён в профиле.');
    }catch{await say(chat,'Проект оплачен. Не платите повторно. Попробуйте получить файлы снова.',[[button('📥 Получить файлы','nxpr_'+o.id)]]);}
   }
  });
  return true;
 }
 return {handle};
}
