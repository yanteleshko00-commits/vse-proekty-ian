import test from 'node:test';
import assert from 'node:assert/strict';
process.env.NEXORA_AMVERA_BOT='1';
const {runPolling}=await import('../telegram-polling.js');
const {createTelegramUserBot}=await import('../telegram-user-bot.js');
const {publicProjectRoute}=await import('../amvera-projects.js');
const me={is_bot:true,username:'NexoraTopNewsBot'};
const msg=(id,text)=>({update_id:id,message:{text,chat:{id:7,type:'private'},from:{id:7,is_bot:false}}});
for(const status of ['member','left'])test('Amvera migration and /start for '+status,async()=>{
 const ctl=new AbortController(),calls=[],sent=[];
 let hook='https://nexora-lobby.onrender.com/telegram-user-webhook',count=0;
 const bot=createTelegramUserBot({env:{TELEGRAM_BOT_TOKEN:'12345:'+'x'.repeat(35)},generation:{checkout:async()=>({ok:true})},fetcher:async(url,opts)=>{
  const method=url.split('/').pop(),body=JSON.parse(opts.body);
  calls.push([method,body]);let result=true;
  if(method==='getMe')result=me;
  if(method==='getWebhookInfo')result={url:hook};
  if(method==='deleteWebhook')hook='';
  if(method==='getUpdates'){
   if(count++===0)result=[msg(76,'/start'),msg(76,'/start')];
   else{ctl.abort();result=[];}
  }
  if(method==='getChatMember')result={status};
  if(method==='sendMessage'){sent.push(body);result={message_id:80};}
  return Response.json({ok:true,result});
 }});
 await bot.poll(ctl.signal);
 assert.deepEqual(calls.map(a=>a[0]).slice(0,5),['getMe','getWebhookInfo','deleteWebhook','getWebhookInfo','getUpdates']);
 assert.deepEqual(calls[2][1],{drop_pending_updates:false});
 assert.equal(calls.at(-1)[1].offset,77);
 assert.equal(sent.length,1);assert.equal(sent[0].chat_id,7);
 assert.match(sent[0].text,status==='member'?/проект/i:/подпишитесь/i);
 assert.doesNotMatch(JSON.stringify(sent),/onrender\.com/);
});
test('No deletion for a different identity or an unrelated webhook',async()=>{
 for(const other of [true,false]){
  const methods=[];
  await runPolling({signal:AbortSignal.timeout(800),log:()=>{},api:async m=>{
   methods.push(m);return m==='getMe'?(other?{...me,username:'DifferentBot'}:me):{url:'https://example.org/webhook'};
  }});
  assert.deepEqual(methods,other?['getMe']:['getMe','getWebhookInfo']);
 }
});
test('A busy handler leaves that update unconfirmed until processed',async()=>{
 const ctl=new AbortController(),offsets=[],seen=[];
 await runPolling({signal:ctl.signal,log:()=>{},sleep:async()=>{},api:async(m,b)=>{
  if(m==='getMe')return me;if(m==='getWebhookInfo')return {url:''};
  offsets.push(b.offset);if(offsets.length===3)ctl.abort();
  return [msg(8,'/start'),msg(9,'/start')];
 },dispatch:async u=>{seen.push(u.update_id);return seen.length===2?429:200;}});
 assert.deepEqual(offsets,[undefined,9,10]);assert.deepEqual(seen,[8,9,9]);
});
test('Expose only public editor and sample routes',()=>{
 assert.equal(publicProjectRoute('POST','/api/paid-project-editor'),true);
 assert.equal(publicProjectRoute('GET','/project-editor.html?x=1'),true);
 for(const path of ['/internal/telegram-project','/api/paid-project-editor/../admin','/api/project-examples/../payment','/billing']){
  for(const method of ['GET','POST'])assert.equal(publicProjectRoute(method,path),false);
 }
});
