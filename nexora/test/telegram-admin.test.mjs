import test from 'node:test';
import assert from 'node:assert/strict';
import {createTelegramAdmin} from '../telegram-admin.js';
const ownerId='11111111-1111-4111-8111-111111111111';
const userId='22222222-2222-4222-8222-222222222222';
function fixture(email='owner@example.invalid'){
 const sent=[],writes=[],revoked=[];
 const users=[{id:ownerId,email:'owner@example.invalid',name:'Owner'},{id:userId,email:'user@example.invalid',name:'User',banned:false}];
 const handle=createTelegramAdmin({env:{NEXORA_ADMIN_EMAIL:'owner@example.invalid',NEXORA_CONSOLE_SECRET:'x'.repeat(32)},authOrigin:()=> 'https://auth.example.invalid',
 resolveAccount:async()=>({user:{id:ownerId,email},sessionId:'session'}),
 revokeAccount:async a=>revoked.push(a.sessionId),
 fetcher:async(url,options)=>{if(options.method==='POST'){const body=JSON.parse(options.body);writes.push(body);return {ok:true,json:async()=>({user:{id:body.id,banned:body.action==='ban'}})};}return {ok:true,json:async()=>({users})};}});
 let updateId=0;
 const run=async(text,callback)=>handle({chatId:10,text,callback,updateId:++updateId,send:async(chat,text,rows)=>sent.push({chat,text,rows})});
 return {run,sent,writes,revoked};
}
test('ordinary commands do not enter administration',async()=>{const f=fixture();assert.equal(await f.run('/start'),false);assert.equal(f.sent.length,0);});
test('non-owner cannot invoke menu or forge callbacks',async()=>{const f=fixture('other@example.invalid');await f.run('/admin');await f.run(null,'nxadm:stats');assert.equal(f.writes.length,0);assert.ok(f.sent.every(x=>x.text.includes('Доступ закрыт')));assert.equal(f.revoked.length,2);});
test('owner can view menu and users, but mutations require a fresh single-use approval',async()=>{const f=fixture();await f.run('/admin');assert.match(f.sent.at(-1).text,/Администратор/);await f.run(null,'nxadm:users');assert.match(f.sent.at(-1).text,/Последние аккаунты/);await f.run(null,'nxadm:confirmban:'+userId);assert.equal(f.writes.length,0);await f.run(null,'nxadm:ban:'+userId);const approval=f.sent.at(-1).rows[0][0].callback_data;await f.run(null,approval);assert.deepEqual(f.writes,[{id:userId,action:'ban'}]);assert.match(f.sent.at(-1).text,/заблокирован/);await f.run(null,approval);assert.equal(f.writes.length,1);await f.run(null,'nxadm:ban:'+ownerId);assert.match(f.sent.at(-1).text,/владельца/);});
