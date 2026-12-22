import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
process.env.NEXORA_AMVERA_BOT='1';
const {mountTelegramProjectCheckout}=await import('../telegram-project-checkout.js');
const {createTelegramProjectFlow}=await import('../telegram-project-flow.js');
const {telegramProjectNames}=await import('../telegram-project-standard.js');
const lockedFiles=telegramProjectNames.map(name=>({name:name.replace(/\.[^.]+$/,ext=>'_blur'+ext),base64:'YQ=='}));
const order='22345678-1234-4234-8234-123456789abc';
const topic='Когда ребёнку нужен телефон?';
async function until(check){
 for(let i=0;i<200;i++){if(await check())return;await wait(10);}
 assert.fail('Timed out waiting for project state');
}
test('Timeout releases generator, suppresses stale writes and allows owner-only recovery across restarts',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'tg-recovery-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const env={NEXORA_TELEGRAM_ORDER_DIR:directory,NEXORA_AMVERA_BOT:'1',NEXORA_TELEGRAM_PROJECT_CHECKOUT:'1',NEXORA_LOBBY_BILLING_ONLY:'1',NEXORA_LOBBY_BILLING_KEY:'k'.repeat(32)};
 let stale,attempt=0,clock=1;
 function mount(){
  let handle;
  mountTelegramProjectCheckout({get(){},post(path,fn){if(path==='/internal/telegram-project')handle=fn;}},{
   env,stageTimeoutMs:150,now:()=>clock,generateProject:async(body,progress,save)=>{
    progress(64,'defense','Готовим речь');
    if(++attempt===1)return new Promise(resolve=>{stale={resolve,progress,save};});
    await save({title:topic});return {lockedFiles};
   }
  });
  return async(action,chat=7)=>{
   const res={code:200,set(){},status(code){this.code=code;return this;},json(data){this.data=data;}};
   await handle({get:()=>env.NEXORA_LOBBY_BILLING_KEY,is:()=>true,body:{chat,order,topic,action}},res);
   return res;
  };
 }
 const call=mount();
 await call('preview-start');
 await until(async()=> (await call('preview-status')).data.status==='failed');
 assert.deepEqual((await mount()('preview-resume')).data,{topic,ready:false});
 await call('preview-start');
 await until(async()=> (await call('preview-status')).data.status==='completed');
 assert.throws(()=>stale.progress(88));
 assert.throws(()=>stale.save({title:'late'}));
 stale.resolve({lockedFiles:[]});
 const restarted=mount();
 assert.deepEqual((await restarted('preview-resume')).data,{topic,ready:true});
 assert.equal((await restarted('preview-resume',8)).code,404);
 assert.equal((await restarted('pay')).code,503);
 clock+=3600001;
 assert.equal((await restarted('preview-resume')).code,404);
});
test('Payment readiness retry does not regenerate, re-send or initiate payment',async()=>{
 const actions=[],messages=[],sent=[];
 let up=false;
 const flow=createTelegramProjectFlow({
  request:async action=>{
   actions.push(action);
   if(action==='preview-start')return {status:'completed',lockedFiles};
   if(action==='health'&&up)return {paymentEnabled:true};
   throw Error('network');
  },
  sendFile:async(chat,name)=>sent.push(name),
  sendText:async(chat,text,rows)=>{messages.push({text,rows});return {message_id:4};}
 });
 await flow.handle({chatId:7,text:'/project '+topic});
 await until(()=>messages.at(-1)?.rows);
 const callback=messages.at(-1).rows[0][0].callback_data;
 assert.match(callback,/^tp_avail_/);
 up=true;
 await flow.handle({chatId:7,callback});
 await until(()=>messages.at(-1).rows?.[0][0].callback_data.startsWith('tp_pay_'));
 assert.deepEqual(actions,['preview-start','health','health']);
 assert.equal(sent.length,4);
});
test('Checking an interrupted preview after restart requires explicit retry',async()=>{
 const actions=[],messages=[];
 const flow=createTelegramProjectFlow({request:async a=>{actions.push(a);return {topic,ready:false};},
  sendText:async(chat,text,rows)=>messages.push({text,rows})});
 await flow.handle({chatId:7,callback:'tp_retry_'+order});
 await until(()=>messages.length);
 assert.equal(messages[0].rows[0][0].callback_data,'tp_retry_'+order);
 assert.deepEqual(actions,['preview-resume']);
});
test('Amvera generates only the four deliverable previews, preserving the paid package checks',async()=>{
 process.env.NODE_ENV='test';
 const {buildTelegramLockedFiles}=await import('../../server.js');
 const {completeTelegramFiles}=await import('../telegram-project-standard.js');
 const {selectFinalTelegramFiles}=await import('../telegram-project-flow.js');
 const sharp=(await import('sharp')).default;
 const plan={title:topic,summary:'Рекомендации',defense:'Материал для выступления. '.repeat(60),
  slides:Array.from({length:12},(_,i)=>({type:i?'bullets':'cover',title:'Тема '+i,bullets:['Пример']})),
  projectContent:{problem:'Проблема',goal:'Цель',theory:[],practice:{steps:[]},conclusion:'Результат'},product:{format:'Памятка'}};
 const png=await sharp({create:{width:1240,height:1754,channels:3,background:'#537d9a'}}).png().toBuffer();
 const files=await buildTelegramLockedFiles(plan,png,true);
 assert.equal(files.length,4);
 assert.equal(completeTelegramFiles(files,'blur',true),true);
 assert.equal(completeTelegramFiles(files.slice(1),'blur',true),false);
 assert.equal(completeTelegramFiles(files,'no_blur',true),false);
 for(const {name,bytes} of selectFinalTelegramFiles(files,'blur')){
  assert.equal(bytes.subarray(0,2).toString(),name.endsWith('.pdf')?'%P':'PK');
 }
});
