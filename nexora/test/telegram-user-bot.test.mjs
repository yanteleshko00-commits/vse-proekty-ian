import test from 'node:test';
import assert from 'node:assert/strict';
import {createTelegramUserBot} from '../telegram-user-bot.js';
test('Telegram interactive bot configures protected webhook and responds only to private user chats',async()=>{
 const calls=[];let webhook='',secret='',clock=1700000000000;
 const bot=createTelegramUserBot({env:{TELEGRAM_BOT_TOKEN:'12345:'+ 'x'.repeat(35)},now:()=>clock,fetcher:async(url,opts)=>{
  const method=url.split('/').pop(),body=JSON.parse(opts.body);calls.push({method,body});
  if(method==='setWebhook'){webhook=body.url;secret=body.secret_token;}
  return {ok:true,json:async()=>({ok:true,result:method==='getMe'?{is_bot:true,username:'TestNexoraBot'}:method==='getWebhookInfo'?{url:webhook,pending_update_count:0}:method==='getChatMember'?{status:'member'}:true})};
 }});
 const setup=await bot.setup();assert.equal(setup.ready,true);assert.equal(setup.branding.name,true);assert.equal(calls.find(c=>c.method==='setMyName').body.name,'NEXORA');assert.equal(setup.menuReady,true);assert.equal(secret.length,64);
 const msg=(id,text,chatType='private')=>({update_id:id,message:{text,chat:{type:chatType,id:42},from:{id:42,is_bot:false}}});
 async function request(update,header=secret){let status;const handled=await bot.handle({method:'POST',headers:{'x-telegram-bot-api-secret-token':header}},{},new URL(webhook),{readJson:async()=>update,send:(_res,s)=>{status=s}});assert.equal(handled,true);return status;}
 const startCount=calls.length;
 assert.equal(await request(msg(1,'/start'),'wrong'),403);
 assert.equal(await request(msg(1,'/start','group')),200);assert.equal(calls.length,startCount);
 assert.equal(await request(msg(1,'/start')),200);
 assert.equal(calls.at(-1).method,'sendMessage');assert.equal(calls.at(-1).body.chat_id,42);assert.match(calls.at(-1).body.text,/NEXORA/);
 assert.equal(await request(msg(1,'/start')),200);assert.equal(calls.length,startCount+2);
 clock+=1000;
 assert.equal(await request({update_id:2,callback_query:{id:'query1',from:{id:42},message:{chat:{id:42,type:'private'}},data:'bonus'}}),200);
 assert.equal(calls.at(-3).method,'answerCallbackQuery');assert.match(calls.at(-1).body.text,/Бонусные/);
 clock+=1000;
 assert.equal(await request(msg(3,'/publish')),200);assert.match(calls.at(-1).body.text,/бот-навигатор/);assert.equal(calls.at(-1).body.chat_id,42);
 assert.equal(calls.filter(c=>c.method==='sendMessage').every(c=>c.body.chat_id===42),true);
});
test('existing external webhook is not overwritten',async()=>{
 const calls=[];const bot=createTelegramUserBot({env:{TELEGRAM_BOT_TOKEN:'12345:'+ 'x'.repeat(35)},fetcher:async(url)=>{const method=url.split('/').pop();calls.push(method);return {ok:true,json:async()=>({ok:true,result:method==='getMe'?{is_bot:true,username:'TestNexoraBot'}:{url:'https://existing.example/webhook'}})}}});
 assert.equal((await bot.setup()).reason,'existing_webhook_conflict');assert.deepEqual(calls,['getMe','getWebhookInfo']);
});

test('QR menu opens Telegram keyboard web app and scanned login requests confirmation',async()=>{
 const calls=[];let clock=1700000000000,secret='',webhook='';
 const bot=createTelegramUserBot({env:{TELEGRAM_BOT_TOKEN:'12345:'+ 'x'.repeat(35)},now:()=>clock,confirmLogin:async({challenge})=>({code:'123456',automatic:challenge==='b'.repeat(32)}),fetcher:async(url,opts)=>{
  const method=url.split('/').pop(),body=JSON.parse(opts.body);calls.push({method,body});
  if(method==='setWebhook'){webhook=body.url;secret=body.secret_token;}
  return {ok:true,json:async()=>({ok:true,result:method==='getMe'?{is_bot:true,username:'TestNexoraBot'}:method==='getWebhookInfo'?{url:webhook}:method==='getChatMember'?{status:'member'}:true})};
 }});
 await bot.setup();
 const message={chat:{id:42,type:'private'},from:{id:42,is_bot:false}};
 async function request(update){let status;await bot.handle({method:'POST',headers:{'x-telegram-bot-api-secret-token':secret}},{},new URL(webhook),{readJson:async()=>update,send:(_res,s)=>{status=s}});assert.equal(status,200);clock+=1000;}
 await request({update_id:1,message:{...message,text:'/qr'}});
 assert.equal(calls.at(-1).body.reply_markup.keyboard[0][0].web_app.url,'https://nexora-lobby.onrender.com/telegram-qr');
 const challenge='a'.repeat(32);
 await request({update_id:2,message:{...message,web_app_data:{data:'nxlogin_'+challenge}}});
 assert.equal(calls.at(-1).body.reply_markup.inline_keyboard[1][0].callback_data,'nxcheck_'+challenge);
 await request({update_id:3,callback_query:{id:'confirm',from:message.from,message,data:'nxcheck_'+challenge}});
 assert.match(calls.at(-1).body.text,/123456/);
 const qrChallenge='b'.repeat(32);
 await request({update_id:4,message:{...message,web_app_data:{data:'nxlogin_'+qrChallenge}}});
 await request({update_id:5,callback_query:{id:'confirm2',from:message.from,message,data:'nxcheck_'+qrChallenge}});
 assert.match(calls.at(-1).body.text,/Сайт автоматически/);
 assert.doesNotMatch(calls.at(-1).body.text,/123456/);
});

import {createTelegramStudioClient,createTelegramStudioMenu,projectProgress} from '../telegram-studios.js';
import {handleTelegramLink} from '../telegram-link-page.js';

test('Telegram native generation reuses authenticated studio routes and returns actual files',async()=>{
 const calls=[],account={user:{id:'shared-user',name:'Test'},sessionId:'shared-session'};
 const data=(v)=>new Response(JSON.stringify(v),{headers:{'Content-Type':'application/json'}});
 const client=createTelegramStudioClient({
  services:{image:'https://image.example',text:'https://text.example',math:'https://math.example',project:'https://project.example'},
  localOrigin:()=> 'http://127.0.0.1:10000',makeCookie:()=> 'signed',
  env:{NEXORA_STUDIO_AUTH_TOKEN:'a'.repeat(32),MATH_BRIDGE_TOKEN:'b'.repeat(32),TEXT_BRIDGE_TOKEN:'c'.repeat(32),NEXORA_CHAT_INTERNAL_TOKEN:'d'.repeat(32)},
  sleep:async()=>{},
  fetcher:async(url,options)=>{
   const body=options.body?JSON.parse(options.body):null;calls.push({url,headers:options.headers,body});
   if(url.includes('/api/nexora-chat'))return data({answer:'Ответ'});
   if(url.endsWith('/api/generate'))return data({text:'Текст'});
   if(url.endsWith('/api/solve'))return data({solution:{answer:'4'}});
   if(url.endsWith('/api/images/generate'))return data({image:'data:image/png;base64,AAAA'});
   if(url.endsWith('/api/game/code'))return data({ok:true,html:'<html>game</html>'});
   if(url.endsWith('/api/generate-project/start'))return data({jobId:body.requestId,status:'running'});
   if(url.includes('/api/generation-jobs/'))return data({status:'completed',result:{files:[{name:'Презентация_проекта.pptx',base64:'AAAA'},{name:'Итоговый_продукт.pdf',base64:'AAAA'}]}});
   throw Error('Unexpected URL');
  }
 });
 assert.equal((await client.generate(account,'chat','Вопрос')).text,'Ответ');
 assert.match(calls[0].headers.Cookie,/^nexora_session=signed$/);
 assert.equal((await client.generate(account,'text','Тема текста')).text,'Текст');
 assert.match(calls[1].headers.Cookie,/^nx_text_session=/);
 assert.match((await client.generate(account,'math','2+2=?')).text,/Ответ: 4/);
 assert.equal((await client.generate(account,'image','Кот')).files[0].name,'NEXORA.png');
 await assert.rejects(client.generate(account,'game','Игра'),{status:410});
 assert.ok(!calls.some(c=>c.url.includes('/api/game/')));
 assert.equal((await client.generate(account,'presentation','Космос')).files.length,2);
 assert.equal(calls.find(c=>c.url.includes('generate-project/start')).headers['x-nexora-user-id'],'shared-user');
 assert.equal((await client.generate(account,'project','Космос')).files.length,2);
});
test('Telegram offers only projects and profile, and old generator buttons redirect to website',async()=>{
 const messages=[];let generated=0;
 const menu=createTelegramStudioMenu({
  resolveAccount:async()=>{throw Error('must not authenticate');},revokeAccount:async()=>{},
  generate:async()=>{generated++;throw Error('must not generate');},status:async()=>{},
  sendText:async(_chat,text,rows)=>messages.push({text,rows}),sendFile:async()=>{}
 });
 let updateId=0;const ask=x=>menu.handle({chatId:7,updateId:++updateId,...x});
 await ask({text:'/start'});
 const actions=messages.at(-1).rows.flat().map(b=>b.callback_data);
 assert.ok(actions.includes('gen_project'));assert.ok(actions.includes('gen_profile'));
 for(const kind of ['chat','image','math','text']){
  assert.ok(!actions.includes('gen_'+kind));
  await ask({callback:'gen_'+kind});assert.match(messages.at(-1).text,/на сайте NEXORA/);
  await ask({text:'/'+kind+' тест'});assert.match(messages.at(-1).text,/на сайте NEXORA/);
 }
 await ask({text:'🖼️ Создать картинку'});assert.match(messages.at(-1).text,/на сайте NEXORA/);
 assert.equal(generated,0);
});
test('Telegram new account registration stays in chat and preserves channel requirement',async()=>{
 const calls=[];let member=false;
 const menu=createTelegramStudioMenu({
  resolveAccount:async()=>{throw Object.assign(Error('no account'),{status:401});},
  revokeAccount:async()=>{},registerAccount:async(id,name)=>{calls.push(['register',id,name]);return member?{ok:true}:{needsSubscription:true};},
  generate:async()=>{throw Error('must not generate');},status:async()=>{},sendText:async(chat,t,rows)=>calls.push(['message',chat,t,rows]),sendFile:async()=>{}
 });
 const ask=(x)=>menu.handle({chatId:7,name:'Тест',updateId:2,...x});
 await ask({callback:'gen_link'});assert.ok(calls.at(-1)[3].flat().some(b=>b.callback_data==='gen_register'));
 await ask({callback:'gen_register'});assert.match(calls.at(-1)[2],/Подпишитесь/);
 member=true;await ask({callback:'gen_register'});assert.ok(calls.some(c=>c[0]==='message'&&/Аккаунт NEXORA готов/.test(c[2])));
});
test('Telegram account linking API rejects a cross-origin request',async()=>{
 let status,called=false;
 const args={base:'https://lobby.example',enabled:true,readAccount:()=>({id:'uid',sessionId:'sid'}),call:async()=>{called=true;},botInfo:async()=>null,readJson:async()=>({}),send:(_res,s)=>{status=s;}};
 assert.equal(await handleTelegramLink({method:'POST',headers:{origin:'https://evil.example','content-type':'application/json'}},{},new URL('https://lobby.example/api/telegram-link/start'),args),true);
 assert.equal(status,403);assert.equal(called,false);
});

test('Project progress displays actual backend values and edits one message',async()=>{
 assert.match(projectProgress({progress:50,message:'Создаём презентацию'}),/^█{8}░{8} 50%/);
 assert.match(projectProgress({progress:100,status:'running'}),/99%/);
 assert.match(projectProgress({status:'completed'}),/^█{16} 100%/);
 const messages=[],edits=[];
 const menu=createTelegramStudioMenu({
  resolveAccount:async()=>({user:{id:'u'},sessionId:'s'}),revokeAccount:async()=>{},
  generate:async(_a,_k,p,report)=>{assert.equal(p.firstName,'Иван');assert.equal(p.lastName,'Иванов');assert.equal(p.productType,undefined);assert.equal(p.slidesCount,12);assert.equal(p.style,'');await report(projectProgress({progress:50}));await report(projectProgress({status:'completed'}));return {text:'Готово'};},
  status:async()=>({text:'status'}),sendText:async(_chat,t,rows)=>{messages.push({t,rows});return {message_id:messages.length};},
  editText:async(_chat,id,t)=>edits.push({id,t}),sendFile:async()=>{}
 });
 let updateId=0;const ask=x=>menu.handle({chatId:7,updateId:++updateId,...x});
 const press=async label=>{const b=messages.at(-1).rows.flat().find(b=>b.text===label);assert.ok(b,label);await ask({callback:b.callback_data});};
 await ask({text:'/project Космос'});
 assert.match(messages.at(-1).t,/Имя и фамилия/);
 await ask({text:'Иван Иванов'});await press('Пропустить');await press('Пропустить');await press('Пропустить');await press('✨ Создать');
 await new Promise(r=>setImmediate(r));
 const initial=messages.findIndex(m=>/0%/.test(m.t))+1;
 assert.ok(initial);assert.equal(edits.length,2);assert.ok(edits.every(e=>e.id===initial));
 assert.match(edits.at(-1).t,/100%/);
});

test('unified Projects menu and old Telegram buttons cannot start game generation',async()=>{
 const messages=[];const menu=createTelegramStudioMenu({resolveAccount:async()=>{throw Error('must not authenticate');},revokeAccount:async()=>{},generate:async()=>{throw Error('must not generate');},status:async()=>{},sendText:async(_chat,text,rows)=>messages.push({text,rows}),sendFile:async()=>{}});
 const ask=x=>menu.handle({chatId:7,updateId:1,...x});
 await ask({text:'/start'});
 const buttons=messages.at(-1).rows.flat().map(b=>b.callback_data);
 assert.ok(buttons.includes('gen_project'));assert.ok(!buttons.includes('gen_presentation'));assert.ok(!buttons.includes('gen_game'));
 await ask({callback:'gen_game'});assert.match(messages.at(-1).text,/Генерация игр отключена/);
 await ask({text:'/game'});assert.match(messages.at(-1).text,/Генерация игр отключена/);
 await ask({callback:'gen_presentation'});assert.match(messages.at(-1).text,/тема школьного проекта/);
});

test('profile lists only actual paid projects and confirmed package purchases',async()=>{
 const messages=[];const id='12345678-1234-4234-8234-123456789abc';
 const menu=createTelegramStudioMenu({resolveAccount:async()=>({user:{id:'u'},sessionId:'s'}),revokeAccount:async()=>{},generate:async()=>{throw Error('must not generate');},profile:async()=>({user:{name:'Тест',email:'test@example.com'},usage:{freeRequestsRemaining:1},purchasedCreditsRemaining:'2',bonusCreditsRemaining:'3',projects:[{jobId:id,title:'Оплаченный космос',funding:'paid'},{title:'Бесплатная тема',funding:'free'}],purchases:[{product:'pro',amountRub:299}],projectTotals:{paid:1}}),status:async()=>{},sendText:async(_chat,text,rows)=>messages.push({text,rows}),sendFile:async()=>{}});
 await menu.handle({chatId:7,updateId:1,text:'/start'});
 const buttons=messages.at(-1).rows.flat().map(b=>b.callback_data);
 assert.ok(buttons.includes('gen_profile'));assert.ok(!buttons.includes('gen_math'));assert.ok(!buttons.includes('gen_text'));
 await menu.handle({chatId:7,updateId:2,text:'/profile'});await new Promise(r=>setImmediate(r));
 assert.match(messages.at(-1).text,/Оплаченный космос/);assert.doesNotMatch(messages.at(-1).text,/Бесплатная тема/);
 assert.ok(messages.at(-1).rows.flat().some(b=>b.callback_data==='profile_job_'+id));
 assert.match(messages.at(-1).text,/299 ₽/);
});


test('Telegram offers no package checkout links when project generation needs payment',async()=>{
 const messages=[];
 const menu=createTelegramStudioMenu({resolveAccount:async()=>({user:{id:'u'},sessionId:'s'}),revokeAccount:async()=>{},generate:async()=>{throw Object.assign(Error('payment'),{status:402});},status:async()=>{},sendText:async(_chat,text,rows)=>messages.push({text,rows}),sendFile:async()=>{}});
 const ask=x=>menu.handle({chatId:7,updateId:1,...x});
 await ask({text:'/start'});
 assert.ok(messages.at(-1).rows.flat().some(b=>b.text==='💳 Стоимость проекта'));
 assert.ok(!JSON.stringify(messages).includes('billing.html'));
 await ask({text:'/project Космос'});
 const press=async(label)=>{const b=messages.at(-1).rows.flat().find(b=>b.text===label);assert.ok(b,label);await ask({callback:b.callback_data});};
 await ask({text:'Иван Иванов'});await press('Пропустить');await press('Пропустить');await press('Пропустить');await press('✨ Создать');
 await new Promise(r=>setImmediate(r));
 assert.match(messages.at(-1).text,/Пакеты генераций в Telegram не продаются/);
 assert.ok(!JSON.stringify(messages).includes('billing.html'));
});

test('Every private bot action requires current channel membership; failure never unlocks the bot',async()=>{
 const calls=[];let clock=1700000000000,secret='',webhook='',member={status:'left'},resolved=0,linked=0;
 const bot=createTelegramUserBot({env:{TELEGRAM_BOT_TOKEN:'12345:'+ 'x'.repeat(35)},now:()=>clock,confirmLink:async()=>{linked++;return {code:'123456'};},generation:{
  resolveAccount:async()=>{resolved++;return {user:{id:'u'},sessionId:'s'};},revokeAccount:async()=>{},generate:async()=>{throw Error('must not generate');},status:async()=>{}
 },fetcher:async(url,opts)=>{
  const method=url.split('/').pop(),body=JSON.parse(opts.body);calls.push({method,body});
  if(method==='setWebhook'){webhook=body.url;secret=body.secret_token;}
  if(method==='getChatMember'&&member===null)throw Error('unavailable');
  return {ok:true,json:async()=>({ok:true,result:method==='getMe'?{is_bot:true,username:'TestNexoraBot'}:method==='getWebhookInfo'?{url:webhook}:method==='getChatMember'?member:true})};
 }});
 await bot.setup();
 const message={chat:{id:42,type:'private'},from:{id:42,is_bot:false}};
 let updateId=0;
 async function ask(value,callback=false){
  const u={update_id:++updateId,...(callback?{callback_query:{id:'q'+updateId,from:message.from,message,data:value}}:{message:{...message,text:value}})};
  let status;await bot.handle({method:'POST',headers:{'x-telegram-bot-api-secret-token':secret}},{},new URL(webhook),{readJson:async()=>u,send:(_res,s)=>{status=s}});assert.equal(status,200);clock+=1000;
  return calls.at(-1).body;
 }
 for(const [value,callback] of [['/start',false],['/project Космос',false],['gen_profile',true],['subscription_check',true]]){
  const body=await ask(value,callback);assert.match(body.text,/подпишитесь/i);assert.equal(body.reply_markup.inline_keyboard[0][0].url,'https://t.me/nexoratop');
  assert.equal(body.reply_markup.inline_keyboard[1][0].callback_data,'subscription_check');
 }
 assert.equal(resolved,0);
 const link='nxlinkcheck_'+'a'.repeat(32);
 assert.equal((await ask(link,true)).reply_markup.inline_keyboard[1][0].callback_data,link);assert.equal(linked,0);
 member=null;assert.match((await ask('subscription_check',true)).text,/Не удалось проверить/);
 member={status:'member'};
 assert.ok((await ask('subscription_check',true)).reply_markup.keyboard);
 await ask(link,true);assert.equal(linked,1);
 member={status:'restricted',is_member:false};assert.match((await ask('/profile')).text,/подпишитесь/i);
 member={status:'kicked'};assert.match((await ask('gen_project',true)).text,/подпишитесь/i);
 member={status:'restricted',is_member:true};assert.ok((await ask('subscription_check',true)).reply_markup.keyboard);
 member={status:'administrator'};assert.ok((await ask('/start')).reply_markup.keyboard);
 member={status:'creator'};assert.ok((await ask('/start')).reply_markup.keyboard);
 assert.ok(calls.filter(c=>c.method==='getChatMember').every(c=>c.body.chat_id==='@nexoratop'&&c.body.user_id===42));
});

test('Project wizard selects AI design automatically and provisions Telegram identity before the session',async()=>{
 const messages=[],calls=[];
 const menu=createTelegramStudioMenu({
  registerAccount:async(id,name)=>{calls.push(['register',id,name]);return {ok:true};},
  resolveAccount:async(id,updateId)=>{calls.push(['session',id,updateId]);return {user:{id:'u'},sessionId:'s'};},
  revokeAccount:async()=>{},generate:async(_a,_k,p)=>{calls.push(['generate',p]);return {text:'Готово'};},status:async()=>{},
  sendText:async(_chat,text,rows)=>{messages.push({text,rows});return {message_id:messages.length};},sendFile:async()=>{}
 });
 let updateId=0;const ask=x=>menu.handle({chatId:77,name:'Тест',updateId:++updateId,...x});
 const press=async label=>{const b=messages.at(-1).rows.flat().find(b=>b.text===label);assert.ok(b,label);await ask({callback:b.callback_data});};
 await ask({text:'/project Космос'});
 await ask({text:'Иван Иванов'});await press('Пропустить');await press('Пропустить');await press('Пропустить');
 assert.match(messages.at(-1).text,/Оформление: подберёт ИИ/);
 assert.ok(!messages.some(m=>/Какое оформление предпочитаете/.test(m.text)));
 await press('✨ Создать');await new Promise(r=>setImmediate(r));
 assert.deepEqual(calls.map(x=>x[0]),['register','session','generate']);
 assert.equal(calls[2][1].style,'');assert.equal(calls[2][1].slidesCount,12);
});

import {createTelegramProjectFlow,finalTelegramNames} from '../telegram-project-flow.js';
import {createTelegramProjectPayment,mountTelegramProjectCheckout} from '../telegram-project-checkout.js';
const mockLockedFiles=()=>['Проект_текст_blur.pdf','Индивидуальный_проект_blur.docx','Презентация_проекта_blur.pdf','Презентация_проекта_blur.pptx','Итоговый_продукт_blur.pdf','Итоговый_продукт_blur.png','Текст_защиты_blur.pdf','Весь_проект_blur.zip'].map(name=>({name,base64:'YQ=='}));
const expectedPreviewNames=['Индивидуальный_проект_blur.docx','Итоговый_продукт_blur.pdf','Презентация_проекта_blur.pptx','Текст_защиты_blur.pdf'];
const paymentId='12345678-1234-4234-8234-123456789abc';
const settleTasks=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));};
test('Telegram checkout: only topic before blur, payment before questionnaire, paid files after questions',async()=>{
 const messages=[],photos=[],files=[],actions=[],deleted=[];let paid=false;
 const flow=createTelegramProjectFlow({
  request:async(action,chat,d)=>{actions.push({action,chat,d});
   if(action==='preview-start')return {status:'completed',lockedFiles:mockLockedFiles()};
   if(action==='pay')return {id:paymentId,url:'https://yookassa.ru/pay'};
   if(action==='payment-status')return {id:paymentId,paid,status:paid?'succeeded':'pending'};
   if(action==='final-status')throw Object.assign(Error('missing'),{status:404});
   if(action==='delivery-ack')return {delivered:[d.name]};
   if(action==='final-start')return {status:'completed',files:mockLockedFiles().map(f=>({...f,name:f.name.replace('_blur.','_no_blur.')}))};
   throw Error(action);
  },
  sendText:async(_c,text,rows)=>{messages.push({text,rows});return {message_id:messages.length};},
  editText:async()=>{},deleteMessage:async(_c,id)=>deleted.push(id),sendPhoto:async(_c,name)=>photos.push(name),sendFile:async(_c,name)=>files.push(name),getBotUsername:async()=>'NexoraTestBot'
 });
 const ask=text=>flow.handle({chatId:7,text});const press=callback=>flow.handle({chatId:7,callback});
 await ask('/project');assert.match(messages.at(-1).text,/тему/);
 await ask('Космос');await settleTasks();assert.equal(photos.length,0);assert.deepEqual(files,expectedPreviewNames);assert.ok(messages.some(m=>/Генерируем проект/.test(m.text)));assert.ok(!messages.some(m=>/предварительн/i.test(m.text)));
 assert.ok(!messages.some(m=>/В каком вы классе/.test(m.text)));
 const payButton=messages.at(-1).rows[0][0];assert.match(payButton.text,/299/);
 await press(payButton.callback_data);await settleTasks();assert.deepEqual(files,expectedPreviewNames);
 await press('tp_check_'+paymentId);await settleTasks();assert.match(messages.at(-1).text,/не подтверждён/);
 assert.equal(await ask('9А'),false);assert.ok(!actions.some(a=>a.action==='final-start'));
 paid=true;await press('tp_check_'+paymentId);await settleTasks();assert.match(messages.at(-1).text,/классе/);
 await ask('9А');assert.match(messages.at(-1).text,/имя и фамилию/);
 await ask('Иван Иванов');await ask('Школа 1');await press('tp_skip_'+paymentId+'_3');await settleTasks();
 assert.deepEqual(files,[...expectedPreviewNames,...finalTelegramNames]);assert.equal(deleted.length,2);assert.deepEqual(actions.find(a=>a.action==='final-start').d.params,{firstName:'Иван',lastName:'Иванов',className:'9А',school:'Школа 1',extraRequirements:''});
 assert.ok(!messages.some(m=>/выберите дизайн|оформление предпочитаете|Шаг \d+ из \d+|\d+\/\d+/i.test(m.text)));
});
test('Telegram checkout verifies live YooKassa amount, owner and refund status before unlock',async()=>{
 const env={YOOKASSA_SHOP_ID:'123',YOOKASSA_SECRET_KEY:'live_test',PAYMENT_WEBHOOK_SECRET:'s'.repeat(32),YOOKASSA_MODE:'live',YOOKASSA_LIVE_APPROVED:'1',YOOKASSA_PUBLIC_PURCHASES:'1'};
 let provider;
 const pay=createTelegramProjectPayment({env,fetcher:async(_url,opts)=>{
  if(opts.method==='POST'){
   const body=JSON.parse(opts.body);assert.equal(body.amount.value,'299.00');assert.equal(body.confirmation.return_url,'https://t.me/NexoraTestBot');
   provider={id:paymentId,amount:body.amount,metadata:body.metadata,test:false,recipient:{account_id:'123'},status:'pending',paid:false,confirmation:{confirmation_url:'https://yookassa.ru/pay'}};
  }
  return {ok:true,json:async()=>provider};
 }});
 const order='22345678-1234-4234-8234-123456789abc';
 const p=await pay.create(7,order,'Космос','NexoraTestBot');assert.equal(p.paid,false);assert.equal(p.url,'https://yookassa.ru/pay');
 await assert.rejects(pay.status(8,paymentId),e=>e.status===404);
 provider={...provider,status:'succeeded',paid:true};assert.equal((await pay.status(7,paymentId)).paid,true);
 provider={...provider,refunded_amount:{currency:'RUB',value:'299.00'}};assert.equal((await pay.status(7,paymentId)).paid,false);
 provider={...provider,test:true};await assert.rejects(pay.status(7,paymentId),e=>e.status===404);
 provider={...provider,test:false,amount:{value:'1.00',currency:'RUB'}};await assert.rejects(pay.status(7,paymentId),e=>e.status===404);
});
test('Private Telegram final-generation endpoint fails closed without confirmed payment',async()=>{
 const env={NEXORA_TELEGRAM_PROJECT_CHECKOUT:'1',NEXORA_LOBBY_BILLING_ONLY:'1',NEXORA_LOBBY_BILLING_KEY:'k'.repeat(32),YOOKASSA_SHOP_ID:'123',YOOKASSA_SECRET_KEY:'live_test',PAYMENT_WEBHOOK_SECRET:'s'.repeat(32),YOOKASSA_MODE:'live',YOOKASSA_LIVE_APPROVED:'1',YOOKASSA_PUBLIC_PURCHASES:'1'};
 let handler,generated=0;
 mountTelegramProjectCheckout({post:(_p,h)=>{handler=h;}},{env,generateProject:async()=>{generated++;},sharp:null,fetcher:async()=>({ok:true,json:async()=>({id:paymentId,status:'succeeded',paid:true})})});
 async function call(key){let status=200;const res={set(){},status(n){status=n;return this;},json(){return this;}};await handler({get:()=>key,is:()=>true,body:{action:'final-start',chat:7,id:paymentId,params:{}}},res);return status;}
 assert.equal(await call('wrong'),403);assert.equal(await call(env.NEXORA_LOBBY_BILLING_KEY),404);assert.equal(generated,0);
});

test('Quick Telegram commands are not dropped and callback acknowledgement does not block the reply',async()=>{
 const calls=[];let webhook='',secret='',clock=1700000000000,releaseAck;
 const ackGate=new Promise(resolve=>{releaseAck=resolve;});
 const bot=createTelegramUserBot({env:{TELEGRAM_BOT_TOKEN:'12345:'+ 'x'.repeat(35)},now:()=>clock,fetcher:async(url,opts)=>{
  const method=url.split('/').pop(),body=JSON.parse(opts.body);calls.push({method,body});
  if(method==='setWebhook'){webhook=body.url;secret=body.secret_token;}
  if(method==='answerCallbackQuery')await ackGate;
  return {ok:true,json:async()=>({ok:true,result:method==='getMe'?{is_bot:true,username:'TestNexoraBot'}:method==='getWebhookInfo'?{url:webhook}:method==='getChatMember'?{status:'member'}:true})};
 }});
 await bot.setup();
 const message={chat:{id:42,type:'private'},from:{id:42,is_bot:false}};
 async function ask(u){let status;await bot.handle({method:'POST',headers:{'x-telegram-bot-api-secret-token':secret}},{},new URL(webhook),{readJson:async()=>u,send:(_res,s)=>{status=s}});return status;}
 try{
  const first=ask({update_id:1,callback_query:{id:'query1',from:message.from,message,data:'bonus'}});
  const second=ask({update_id:2,message:{...message,text:'/news'}});
  await new Promise(resolve=>setImmediate(resolve));
  const replies=calls.filter(c=>c.method==='sendMessage');
  assert.equal(replies.length,2);
  assert.match(replies[0].body.text,/Бонусные/);
  assert.match(replies[1].body.text,/Новости NEXORA/);
  assert.equal(calls.filter(c=>c.method==='getChatMember'&&c.body.user_id===42).length,2);
  assert.deepEqual(await Promise.all([first,second]),[200,200]);
 }finally{releaseAck();}
});

test('Project generation retries transient start errors with the same order and immediately shows progress',async()=>{
 const messages=[],actions=[];let attempts=0;
 const flow=createTelegramProjectFlow({
  request:async(action,chat,d)=>{actions.push({action,chat,d});if(action==='preview-start'){if(++attempts===1)throw Object.assign(Error('offline'),{status:503});return {status:'completed',lockedFiles:mockLockedFiles()};}throw Error(action);},
  sendText:async(_c,text,rows)=>{messages.push({text,rows});return {message_id:messages.length};},
  editText:async()=>{},sendPhoto:async()=>{},sendFile:async()=>{},getBotUsername:async()=>'NexoraTestBot',sleep:async()=>{}
 });
 await flow.handle({chatId:7,text:'/project Деньги'});await settleTasks();
 assert.equal(attempts,2);assert.equal(actions[0].d.order,actions[1].d.order);
 assert.match(messages[0].text,/0%[\s\S]*Генерируем проект/);
 assert.match(messages.at(-1).text,/Проект готов/);
 assert.ok(!messages.some(m=>/предварительн/i.test(m.text)));
});
test('Telegram checkout health and blurred generation do not require payment credentials; full files remain locked',async()=>{
 const env={NEXORA_TELEGRAM_PROJECT_CHECKOUT:'1',NEXORA_LOBBY_BILLING_ONLY:'1',NEXORA_LOBBY_BILLING_KEY:'k'.repeat(32)};
 let handler,generated=0;
 const mockSharp=()=>{const p={metadata:async()=>({width:720,height:440}),extract:()=>p,resize:()=>p,blur:()=>p,jpeg:()=>p,toBuffer:async()=>Buffer.from('sample')};return p;};
 mountTelegramProjectCheckout({post:(_p,h)=>{handler=h;}},{env,generateProject:async()=>{generated++;return {lockedFiles:mockLockedFiles()};},sharp:mockSharp});
 async function call(body,key=env.NEXORA_LOBBY_BILLING_KEY){let status=200,data;const res={set(){},status(n){status=n;return this;},json(d){data=d;return this;}};await handler({get:()=>key,is:()=>true,body},res);return {status,data};}
 const order='22345678-1234-4234-8234-123456789abc';
 assert.equal((await call({action:'health'},'wrong')).status,403);
 assert.deepEqual((await call({action:'health'})).data,{ok:true,paymentEnabled:false});
 const start=await call({action:'preview-start',chat:7,order,topic:'Деньги'});assert.equal(start.status,200);await settleTasks();
 const ready=await call({action:'preview-status',chat:7,order});assert.equal(ready.data.status,'completed');assert.equal(ready.data.lockedFiles.length,8);assert.equal(ready.data.previews,undefined);assert.equal(ready.data.files,undefined);assert.equal(generated,1);
 assert.equal((await call({action:'final-start',chat:7,id:paymentId})).status,503);assert.equal(generated,1);
});

test('Fast webhook menus use one response, retain a live membership check and do not call sendMessage',async()=>{
 const calls=[];let webhook='',secret='',member={status:'member'};
 const bot=createTelegramUserBot({env:{RENDER:'true',TELEGRAM_BOT_TOKEN:'12345:'+ 'x'.repeat(35)},generation:{resolveAccount:async()=>{},revokeAccount:async()=>{},generate:async()=>{},status:async()=>{}},fetcher:async(url,opts)=>{
  const method=url.split('/').pop(),body=JSON.parse(opts.body);calls.push({method,body});
  if(method==='setWebhook'){webhook=body.url;secret=body.secret_token;}
  return {ok:true,json:async()=>({ok:true,result:method==='getMe'?{is_bot:true,username:'TestNexoraBot'}:method==='getWebhookInfo'?{url:webhook}:method==='getChatMember'?member:true})};
 }});
 await bot.setup();
 let update=0;
 async function ask(text){const responses=[];await bot.handle({method:'POST',headers:{'x-telegram-bot-api-secret-token':secret}},{},new URL(webhook),{readJson:async()=>({update_id:++update,message:{chat:{id:42,type:'private'},from:{id:42},text}}),send:(_r,status,body)=>responses.push({status,body})});assert.equal(responses.length,1);return responses[0];}
 const a=await ask('/start');assert.equal(a.status,200);assert.equal(JSON.parse(a.body).method,'sendMessage');assert.ok(JSON.parse(a.body).reply_markup.keyboard);
 const b=await ask('/news');assert.match(JSON.parse(b.body).text,/Новости/);
 assert.equal(calls.filter(c=>c.method==='sendMessage').length,0);
 member={status:'left'};const denied=await ask('/start');assert.equal(denied.body,'');assert.match(calls.filter(c=>c.method==='sendMessage').at(-1).body.text,/подпишитесь/i);
 assert.equal(calls.filter(c=>c.method==='getChatMember'&&c.body.user_id===42).length,3);
});
test('Project generation starts before the first Telegram message finishes sending and sends only locked documents',async()=>{
 let releaseMessage,started=false;const documents=[];
 const gate=new Promise(r=>{releaseMessage=r;});
 let messages=0;
 const flow=createTelegramProjectFlow({
  request:async(action)=>{assert.equal(action,'preview-start');started=true;return {status:'completed',lockedFiles:mockLockedFiles()};},
  sendText:async()=>{if(++messages===1)await gate;return {message_id:messages};},
  editText:async()=>{},sendPhoto:async()=>{throw Error('must not send photos');},sendFile:async(_chat,name,bytes)=>documents.push({name,bytes}),getBotUsername:async()=>'NexoraTestBot'
 });
 try{await flow.handle({chatId:7,text:'/project Деньги'});await settleTasks();assert.equal(started,true);assert.equal(documents.length,0);}finally{releaseMessage();}
 await settleTasks();assert.deepEqual(documents.map(d=>d.name),expectedPreviewNames);assert.ok(documents.every(p=>Buffer.isBuffer(p.bytes)&&p.name.includes('_blur.')));
});


test('Checkout-only Telegram menu refuses legacy project generation, old wizard buttons and raw status retrieval',async()=>{
 const messages=[];let calls=0;
 const forbidden=async()=>{calls++;throw Error('legacy access');};
 const menu=createTelegramStudioMenu({checkoutOnly:true,resolveAccount:forbidden,revokeAccount:async()=>{},generate:forbidden,status:forbidden,sendText:async(_chat,text)=>messages.push(text),sendMenu:async()=>{},sendFile:forbidden});
 for(const payload of [{text:'/project test'},{text:'/presentation test'},{text:'/status 12345678-1234-4234-8234-123456789abc'},{callback:'profile_job_12345678-1234-4234-8234-123456789abc'},{callback:'gen_project'},{callback:'wiz_aabbccddeeff_go'}]){
  assert.equal(await menu.handle({chatId:42,updateId:1,...payload}),true);
 }
 assert.equal(calls,0);
 assert.equal(messages.length,6);
 assert.ok(messages.every(t=>t.includes('защищённый предпросмотр')));
});
test('Before payment Telegram refuses a response containing unblurred project files',async()=>{
 const messages=[],files=[];
 const flow=createTelegramProjectFlow({request:async(action)=>{assert.equal(action,'preview-start');return {status:'completed',lockedFiles:mockLockedFiles().map(f=>({...f,name:f.name.replace('_blur.','_no_blur.')}))};},
 sendText:async(_chat,text,rows)=>{messages.push({text,rows});return {message_id:messages.length};},editText:async()=>{},deleteMessage:async()=>{},sendFile:async(_chat,name)=>files.push(name),sleep:async()=>{}});
 await flow.handle({chatId:7,text:'/project Проверка'});await settleTasks();
 assert.equal(files.length,0);assert.match(messages.at(-1).text,/Не удалось завершить генерацию/);
 assert.ok(!messages.some(m=>m.rows?.flat().some(b=>b.callback_data?.startsWith('tp_pay_'))));
});

test('Every paid question can be skipped and stale skip buttons cannot skip the next question',async()=>{
 const messages=[],actions=[],files=[];
 const flow=createTelegramProjectFlow({
  request:async(action,chat,d)=>{actions.push({action,d});
   if(action==='payment-status')return {paid:true,status:'succeeded'};
   if(action==='final-status')throw Object.assign(Error('missing'),{status:404});
   if(action==='delivery-ack')return {delivered:[d.name]};
   if(action==='final-start')return {status:'completed',files:mockLockedFiles().map(f=>({...f,name:f.name.replace('_blur.','_no_blur.')}))};
   throw Error(action);
  },
  sendText:async(_c,text,rows)=>{messages.push({text,rows});return {message_id:messages.length};},
  editText:async()=>{},deleteMessage:async()=>{},sendFile:async(_c,name)=>files.push(name)
 });
 const press=callback=>flow.handle({chatId:7,callback});
 await press('tp_check_'+paymentId);await settleTasks();
 for(let i=0;i<4;i++){
  const button=messages.at(-1).rows[0][0];assert.equal(button.text,'Пропустить');assert.equal(button.callback_data,'tp_skip_'+paymentId+'_'+i);
  if(i>0){const count=messages.length;await press('tp_skip_'+paymentId+'_'+(i-1));assert.equal(messages.length,count);}
  await press(button.callback_data);
 }
 await settleTasks();assert.deepEqual(files,finalTelegramNames);
 assert.equal(actions.filter(a=>a.action==='final-start').length,1);
 assert.deepEqual(actions.find(a=>a.action==='final-start').d.params,{firstName:'',lastName:'',className:'',school:'',extraRequirements:''});
});
test('Paid final checkout personalizes saved draft with extra note and refuses missing drafts without regeneration',async()=>{
 const {mkdtemp,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const directory=await mkdtemp(join(tmpdir(),'telegram-draft-test-'));
 const env={NEXORA_TELEGRAM_ORDER_DIR:directory,NEXORA_TELEGRAM_PROJECT_CHECKOUT:'1',NEXORA_LOBBY_BILLING_ONLY:'1',NEXORA_LOBBY_BILLING_KEY:'k'.repeat(32),YOOKASSA_SHOP_ID:'123',YOOKASSA_SECRET_KEY:'live_test',PAYMENT_WEBHOOK_SECRET:'s'.repeat(32),YOOKASSA_MODE:'live',YOOKASSA_LIVE_APPROVED:'1',YOOKASSA_PUBLIC_PURCHASES:'1'};
 let provider,handler,generated=0,personalized=0;
 const fetcher=async(_url,opts)=>{
  if(opts.method==='POST'){const body=JSON.parse(opts.body);provider={id:paymentId,amount:body.amount,metadata:body.metadata,test:false,recipient:{account_id:'123'},status:'pending',paid:false,confirmation:{confirmation_url:'https://yookassa.ru/pay'}};}
  return {ok:true,json:async()=>provider};
 };
 const order='22345678-1234-4234-8234-123456789abc';
 mountTelegramProjectCheckout({post:(_p,h)=>{handler=h;}},{env,fetcher,generateProject:async(_body,_progress,onDraft)=>{generated++;await onDraft({original:'unchanged'});return {lockedFiles:mockLockedFiles()};},personalizeDraft:async(draft,body)=>{personalized++;assert.deepEqual(draft,{original:'unchanged'});assert.equal(body.extraRequirements,'Примечание');return {files:mockLockedFiles().map(f=>({...f,name:f.name.replace('_blur.','_no_blur.')}))};}});
 async function call(body){let status=200,data;const res={set(){},status(n){status=n;return this;},json(d){data=d;return this;}};await handler({get:()=>env.NEXORA_LOBBY_BILLING_KEY,is:()=>true,body:{chat:7,...body}},res);return {status,data};}
 async function ready(action,key){for(let i=0;i<100;i++){const r=await call({action,...key});if(r.data.status==='completed')return r;assert.notEqual(r.data.status,'failed');await new Promise(r=>setTimeout(r,10));}throw Error('timeout');}
 try{
  await call({action:'preview-start',order,topic:'Космос'});await ready('preview-status',{order});
  await call({action:'pay',order,bot:'NexoraTestBot'});provider={...provider,status:'succeeded',paid:true};
  await call({action:'final-start',id:paymentId,params:{extraRequirements:'Примечание'}});await ready('final-status',{id:paymentId});
  assert.equal(generated,1);assert.equal(personalized,1);
  assert.deepEqual((await call({action:'payment-status',id:paymentId})).data.delivered,[]);
  const name=finalTelegramNames[0];
  assert.deepEqual((await call({action:'delivery-ack',id:paymentId,name})).data.delivered,[name]);
  assert.deepEqual((await call({action:'delivery-ack',id:paymentId,name})).data.delivered,[name]);
  assert.deepEqual((await call({action:'payment-status',id:paymentId})).data.delivered,[name]);
  assert.equal((await call({action:'delivery-ack',id:paymentId,name:'unapproved.zip'})).status,400);
  assert.equal((await call({action:'delivery-ack',id:paymentId,name,chat:8})).status,404);

  // Remove saved files to simulate unavailable storage after restart.
  await rm(join(directory,order+'.draft'),{force:true});await rm(join(directory,paymentId+'.json'),{force:true});
  const missing=await call({action:'final-start',id:paymentId,params:{}});
  assert.equal(missing.status,409);assert.equal(missing.data.error,'telegram_draft_missing');assert.equal(generated,1);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('Confirmed payment removes old buttons and delivers each final file only once',async()=>{
 const delivered=[],messages=[],sent=[],hidden=[];let failOne=true;
 const finalFiles=mockLockedFiles().map(f=>({...f,name:f.name.replace('_blur.','_no_blur.')}));
 const makeFlow=()=>createTelegramProjectFlow({
  request:async(action,chat,d)=>{
   if(action==='payment-status')return {paid:true,status:'succeeded',delivered:[...delivered]};
   if(action==='final-status')return {status:'completed',files:finalFiles};
   if(action==='delivery-ack'){if(!delivered.includes(d.name))delivered.push(d.name);return {delivered:[...delivered]};}
   throw Error(action);
  },
  sendText:async(_c,text,rows)=>{messages.push({text,rows});return {message_id:messages.length};},
  clearButtons:async(_c,id)=>hidden.push(id),editText:async()=>{},deleteMessage:async()=>{},
  sendFile:async(_c,name)=>{if(name===finalTelegramNames[1]&&failOne){failOne=false;throw Error('temporary error');}sent.push(name);}
 });
 const press=async(flow,messageId)=>{await flow.handle({chatId:7,callback:'tp_check_'+paymentId,messageId});await settleTasks();};
 const first=makeFlow();
 await press(first,10);
 assert.equal(sent.length,3);assert.equal(delivered.length,3);
 assert.match(messages.at(-1).rows[0][0].text,/недостающие/);
 await press(first,11);
 assert.equal(sent.length,4);assert.deepEqual(new Set(sent),new Set(finalTelegramNames));
 assert.equal(messages.at(-1).rows,undefined);
 await press(first,10);
 assert.equal(sent.length,4);assert.match(messages.at(-1).text,/ранее отправлены/);
 await press(makeFlow(),12);
 assert.equal(sent.length,4);assert.deepEqual(hidden,[10,11,10,12]);
});
