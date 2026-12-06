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
 const setup=await bot.setup();assert.equal(setup.ready,true);assert.equal(setup.branding.name,true);assert.equal(calls.find(c=>c.method==='setMyName').body.name,'NEXALVI');assert.equal(setup.menuReady,true);assert.equal(secret.length,64);
 const msg=(id,text,chatType='private')=>({update_id:id,message:{text,chat:{type:chatType,id:42},from:{id:42,is_bot:false}}});
 async function request(update,header=secret){let status;const handled=await bot.handle({method:'POST',headers:{'x-telegram-bot-api-secret-token':header}},{},new URL(webhook),{readJson:async()=>update,send:(_res,s)=>{status=s}});assert.equal(handled,true);return status;}
 const startCount=calls.length;
 assert.equal(await request(msg(1,'/start'),'wrong'),403);
 assert.equal(await request(msg(1,'/start','group')),200);assert.equal(calls.length,startCount);
 assert.equal(await request(msg(1,'/start')),200);
 assert.equal(calls.at(-1).method,'sendMessage');assert.equal(calls.at(-1).body.chat_id,42);assert.match(calls.at(-1).body.text,/NEXALVI/);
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
