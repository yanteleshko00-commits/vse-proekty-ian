import test from 'node:test';
import assert from 'node:assert/strict';
import {createTelegramProjectFlow,selectFinalTelegramFiles,finalTelegramNames} from '../telegram-project-flow.js';
import {telegramProjectNames} from '../telegram-project-standard.js';
const files=telegramProjectNames.map(n=>({name:n.replace(/\.[^.]+$/,e=>'_no_blur'+e),base64:'YQ=='}));
const payment='12345678-1234-4234-8234-123456789012';
test('exactly four distinct final documents; reject missing, duplicate or invalid files before sending',()=>{
 assert.deepEqual(selectFinalTelegramFiles(files).map(f=>f.name),finalTelegramNames);
 assert.equal(finalTelegramNames.length,4);
 assert.throws(()=>selectFinalTelegramFiles(files.filter(f=>f.name!==finalTelegramNames[0])));
 assert.throws(()=>selectFinalTelegramFiles([...files,files.find(f=>f.name===finalTelegramNames[0])]));
 assert.throws(()=>selectFinalTelegramFiles(files.map(f=>f.name===finalTelegramNames[0]?{...f,base64:''}:f)));
});
test('paid running project sends exactly four documents then deletes its progress message',async()=>{
 const events=[];
 let resolveDone;
 const done=new Promise(r=>resolveDone=r);
 const flow=createTelegramProjectFlow({
 request:async(action)=>action==='payment-status'?{paid:true}:action==='final-status'?(events.some(e=>e[0]==='progress')?{status:'completed',progress:100,files}:{status:'running',progress:35}):assert.fail(action),
 sendText:async(chat,msg)=>{if(msg.includes('Ваш полный комплект')||msg.includes('Ваш персональный проект готов')){events.push(['done']);resolveDone();}else events.push(['progress']);return {message_id:42};},
 editText:async()=>{},
 deleteMessage:async(chat,id)=>events.push(['delete',id]),
 sendFile:async(chat,name)=>events.push(['file',name]),
 sleep:async()=>{}
 });
 await flow.handle({chatId:10,callback:'tp_check_'+payment});
 await Promise.race([done,new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('delivery timeout')),2000);t.unref();})]);
 assert.deepEqual(events.filter(e=>e[0]==='file').map(e=>e[1]),finalTelegramNames);
 assert.deepEqual(events.slice(-2),[['delete',42],['done']]);
});

test('paid delivery shows a private editor link, and refreshing it does not resend files',async()=>{
 const messages=[],sent=[],url='https://vse-proekty-ian.onrender.com/project-editor.html#abc.def';
 const flow=createTelegramProjectFlow({
 request:async(action)=>action==='payment-status'?{paid:true}:action==='final-status'?{status:'completed',progress:100,files,editorUrl:url}:action==='editor-link'?{editorUrl:url}:assert.fail(action),
 sendText:async(_chat,text,rows)=>{messages.push({text,rows});return {message_id:123};},
 sendFile:async(_chat,name)=>sent.push(name),sleep:async()=>{},deleteMessage:async()=>{}
 });
 await flow.handle({chatId:10,callback:'tp_check_'+payment});
 for(let i=0;i<30&&!messages.some(m=>m.rows?.[0]?.[0]?.url===url);i++)await new Promise(r=>setImmediate(r));
 assert.equal(sent.length,4);assert.equal(messages.at(-1).rows[0][0].url,url);
 assert.equal(messages.at(-1).rows[1][0].callback_data,'tp_editor_'+payment);
 await new Promise(r=>setImmediate(r));
 await flow.handle({chatId:10,callback:'tp_editor_'+payment});
 for(let i=0;i<30&&messages.length<2;i++)await new Promise(r=>setImmediate(r));
 assert.equal(sent.length,4);assert.equal(messages.at(-1).rows[0][0].url,url);
});
