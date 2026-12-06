import test from 'node:test';
import assert from 'node:assert/strict';
import {createTelegramUserBot} from '../telegram-user-bot.js';
test('Telegram interactive bot configures protected webhook and responds only to private user chats',async()=>{
 const calls=[];let webhook='',secret='',clock=1700000000000;
 const bot=createTelegramUserBot({env:{TELEGRAM_BOT_TOKEN:'12345:'+ 'x'.repeat(35)},now:()=>clock,fetcher:async(url,opts)=>{
  const method=url.split('/').pop(),body=JSON.parse(opts.body);calls.push({method,body});
  if(method==='setWebhook'){webhook=body.url;secret=body.secret_token;}
  return {ok:true,json:async()=>({ok:true,result:method==='getMe'?{is_bot:true,username:'TestNexoraBot'}:method==='getWebhookInfo'?{url:webhook,pending_update_count:0}:true})};
 }});
 const setup=await bot.setup();assert.equal(setup.ready,true);assert.equal(setup.branding.name,true);assert.equal(calls.find(c=>c.method==='setMyName').body.name,'NEXORA');assert.equal(setup.menuReady,true);assert.equal(secret.length,64);
 const msg=(id,text,chatType='private')=>({update_id:id,message:{text,chat:{type:chatType,id:42},from:{id:42,is_bot:false}}});
 async function request(update,header=secret){let status;const handled=await bot.handle({method:'POST',headers:{'x-telegram-bot-api-secret-token':header}},{},new URL(webhook),{readJson:async()=>update,send:(_res,s)=>{status=s}});assert.equal(handled,true);return status;}
 const startCount=calls.length;
 assert.equal(await request(msg(1,'/start'),'wrong'),403);
 assert.equal(await request(msg(1,'/start','group')),200);assert.equal(calls.length,startCount);
 assert.equal(await request(msg(1,'/start')),200);
 assert.equal(calls.at(-1).method,'sendMessage');assert.equal(calls.at(-1).body.chat_id,42);assert.match(calls.at(-1).body.text,/NEXORA/);
 assert.equal(await request(msg(1,'/start')),200);assert.equal(calls.length,startCount+1);
 clock+=1000;
 assert.equal(await request({update_id:2,callback_query:{id:'query1',from:{id:42},message:{chat:{id:42,type:'private'}},data:'bonus'}}),200);
 assert.equal(calls.at(-2).method,'answerCallbackQuery');assert.match(calls.at(-1).body.text,/Бонусные/);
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
