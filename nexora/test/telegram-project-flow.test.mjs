import test from 'node:test';
import assert from 'node:assert/strict';
import {createTelegramProjectFlow} from '../telegram-project-flow.js';
const userId='11111111-1111-4111-8111-111111111111',projectId='22222222-2222-4222-8222-222222222222',paymentId='33333333-3333-4333-8333-333333333333';
test('bot is disabled until dependencies are explicitly configured',async()=>assert.equal(await createTelegramProjectFlow({}).handle({}),false));
test('demo first, verified payment, then class/name/school, then original files',async()=>{
 let order,paid=false,delivered=0;const messages=[],previews=[];
 const store={read:async()=>order,transaction:async(_u,fn)=>fn({get:async()=>order,save:async v=>{order=v;}})};
 const flow=createTelegramProjectFlow({enabled:true,store,sendText:async(_c,t,r)=>{messages.push({t,r});return {message_id:1}},editText:async(_c,_m,t)=>messages.push({t}),generateDemo:async({topic,progress})=>{assert.equal(topic,'Космос');await progress({progress:94,message:'📊 Оформляем презентацию'});return {projectId,previewRef:'opaque-raster',durable:true};},sendPreview:async(_c,ref)=>previews.push(ref),checkout:{create:async()=>({paymentId,confirmationUrl:'https://yookassa.ru/pay'}),status:async()=>({paymentId,paid})},personalize:async({answers})=>{assert.deepEqual(answers,{className:'9 А',fullName:'Иван Иванов',school:'Школа 12'});return 'final';},deliverFinal:async()=>{delivered++}});
 const send=(text,callback)=>flow.handle({chat:1,userId,text,callback});
 await send('/project');assert.equal(order.state,'topic');
 await send('Космос');assert.equal(order.state,'preview');assert.deepEqual(previews,['opaque-raster']);assert.ok(messages.some(x=>x.t.includes('94%')));assert.equal(delivered,0);
 await send('', 'nxpu_'+order.id);assert.equal(order.state,'payment');
 await send('', 'nxpc_'+order.id);assert.equal(order.state,'payment');assert.equal(delivered,0);
 paid=true;await send('', 'nxpc_'+order.id);assert.equal(order.state,'details');assert.match(messages.at(-1).t,/классе/);
 await send('9 А');await send('Иван Иванов');await send('Школа 12');assert.equal(delivered,1);assert.equal(order.state,'delivered');
});
