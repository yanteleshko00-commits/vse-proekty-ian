import test from 'node:test';
import assert from 'node:assert/strict';
import {createTelegramProjectFlow} from '../telegram-project-flow.js';
const paymentId='12345678-1234-4234-8234-123456789abc';
const replacementId='22345678-1234-4234-8234-123456789abc';
const settle=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));};
function fixture(){
 let time=1700000000000,status='pending';
 const messages=[],calls=[];
 const flow=createTelegramProjectFlow({now:()=>time,reminderIntervalMs:0,
  request:async(action,chat,d)=>{calls.push({action,chat,d});
   if(action==='preview-start')return {status:'completed',previews:['Текст','Слайды','Продукт'].map(name=>({name,base64:'YQ=='}))};
   if(action==='pay')return {id:d.previous?replacementId:paymentId,url:'https://yookassa.ru/pay',status:'pending',paid:false};
   if(action==='payment-status')return {id:d.id,status,paid:status==='succeeded'};
   throw Error(action);
  },
  sendText:async(chat,text,rows)=>{messages.push({chat,text,rows});return {message_id:messages.length};},
  sendPhoto:async()=>{},sendFile:async()=>{},getBotUsername:async()=>'NexoraTestBot'
 });
 return {flow,messages,calls,advance:ms=>{time+=ms;},setStatus:s=>{status=s;},async project(chat){await flow.handle({chatId:chat,text:'/project Космос'});await settle();return messages.at(-1).rows[0][0].callback_data;},press:(chat,callback)=>flow.handle({chatId:chat,callback})};
}
const hours=3*60*60*1000;
const reminders=f=>f.messages.filter(m=>/Ваш проект уже ждёт вас/.test(m.text));
test('Unpaid preview reminder at three hours, once, and checkout still works',async()=>{
 const f=fixture(),callback=await f.project(7);
 f.advance(hours-1);await f.flow.runReminders();assert.equal(reminders(f).length,0);
 f.advance(1);await f.flow.runReminders();await f.flow.runReminders();
 assert.equal(reminders(f).length,1);assert.equal(reminders(f)[0].rows[0][0].callback_data,callback);
 await f.press(7,callback);await settle();assert.ok(f.messages.at(-1).rows.some(row=>row[0].url==='https://yookassa.ru/pay'));
});
test('Check confirmed payment before reminder even when user never presses check',async()=>{
 const f=fixture(),callback=await f.project(7);
 await f.press(7,callback);await settle();f.setStatus('succeeded');
 f.advance(hours);await f.flow.runReminders();
 assert.equal(reminders(f).length,0);assert.ok(f.calls.some(c=>c.action==='payment-status'));
});
test('Pending checkout link is reused; canceled checkout can be renewed without duplicate payment',async()=>{
 const f=fixture(),callback=await f.project(7);
 await f.press(7,callback);await settle();f.advance(hours);
 await f.flow.runReminders();assert.equal(reminders(f).length,1);
 await f.press(7,callback);await settle();assert.equal(f.calls.filter(c=>c.action==='pay').length,1);
 f.setStatus('canceled');await f.press(7,callback);await settle();
 assert.equal(f.calls.filter(c=>c.action==='pay').length,2);
 assert.equal(f.calls.filter(c=>c.action==='pay').at(-1).d.previous,paymentId);
});
