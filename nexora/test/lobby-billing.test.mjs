import test from 'node:test';
import assert from 'node:assert/strict';
import {handleLobbyBilling,mountLobbyBillingRelay,lobbyBillingEnabled,lobbyBillingOnly} from '../lobby-billing.js';
const env={RENDER:'true',NEXORA_LOBBY_BILLING:'1',NEXORA_LOBBY_BILLING_ONLY:'1',NEXORA_LOBBY_BILLING_KEY:'test-only-key-not-production-123456789'};
const id='11111111-1111-4111-8111-111111111111',session='22222222-2222-4222-8222-222222222222',other='33333333-3333-4333-8333-333333333333';
const origin='https://nexora-lobby.onrender.com';
test('Lobby relay is explicit and Render-only',()=>{
 assert.equal(lobbyBillingEnabled(env),true);assert.equal(lobbyBillingOnly(env),true);
 assert.equal(lobbyBillingEnabled({...env,RENDER:'false'}),false);
 assert.equal(lobbyBillingEnabled({...env,NEXORA_LOBBY_BILLING_KEY:''}),false);
});
test('Lobby derives account from signed session and never forwards browser identity',async()=>{
 const calls=[];let result;
 const invoke=(headers={},account={id,sessionId:session})=>handleLobbyBilling({method:'POST',headers},{},new URL(origin+'/api/billing/create'),{env,readSession:()=>account,readJson:async()=>({userId:other,sessionId:other,packageId:'mini',orderId:other}),send:(_r,status,body)=>{result={status,body:JSON.parse(body)};},fetchImpl:async(url,opts)=>{calls.push({url,opts});return {status:200,json:async()=>({ok:true})};}});
 await invoke({origin:'https://wrong.example','content-type':'application/json'});assert.equal(result.status,403);assert.equal(calls.length,0);
 await invoke({origin,'content-type':'application/json'},null);assert.equal(result.status,401);assert.equal(calls.length,0);
 await invoke({origin,'content-type':'application/json'});assert.equal(result.status,200);
 assert.equal(calls[0].url,'https://vse-proekty-ian.onrender.com/internal/lobby-billing');
 assert.equal(calls[0].opts.redirect,'error');
 assert.deepEqual(JSON.parse(calls[0].opts.body),{action:'create',userId:id,sessionId:session,packageId:'mini',orderId:other});
});
test('Backend refuses incorrect relay key, inactive session, and non-owner before provider',async()=>{
 let handler;const app={post:(_path,fn)=>{handler=fn;}};let count=0,live=true;
 const billing={enabled:true,mode:'live',origin,canPurchase:u=>u===id,preflight:async()=>{},create:async()=>{count++;return {id:other};}};
 mountLobbyBillingRelay(app,{env,billing,takeRate:()=>true,projectAuthCall:async(_path,b)=>{if(!live)throw Object.assign(Error('no session'),{status:401});return {user:{id:b.userId}};}});
 async function invoke(key,userId){let status=200,body;await handler({get:()=>key,is:()=>true,body:{action:'create',userId,sessionId:session,packageId:'mini',orderId:other}},{set(){},status(s){status=s;return this;},json(v){body=v;return this;}});return {status,body};}
 assert.equal((await invoke('invalid',id)).status,403);
 assert.equal((await invoke(env.NEXORA_LOBBY_BILLING_KEY,other)).status,403);
 live=false;assert.equal((await invoke(env.NEXORA_LOBBY_BILLING_KEY,id)).status,401);assert.equal(count,0);
 live=true;assert.equal((await invoke(env.NEXORA_LOBBY_BILLING_KEY,id)).status,200);assert.equal(count,1);
});

test('admin payment relay requires the internal billing key; public routes cannot forward it',async()=>{
 let handler,calls=0;const app={post:(_p,fn)=>handler=fn};
 mountLobbyBillingRelay(app,{env,billing:{enabled:true,origin,adminPayments:async()=>{calls++;return {items:[]};}},takeRate:()=>true,projectAuthCall:()=>{throw Error('unexpected');}});
 const invoke=async key=>{let status=200;await handler({get:()=>key,is:()=>true,body:{action:'admin-payments'}},{set(){},status(s){status=s;return this;},json(){return this;}});return status;};
 assert.equal(await invoke('invalid'),403);assert.equal(calls,0);
 assert.equal(await invoke(env.NEXORA_LOBBY_BILLING_KEY),200);assert.equal(calls,1);
 assert.equal(await handleLobbyBilling({method:'GET',headers:{}},{},new URL(origin+'/api/billing/admin-payments'),{env}),false);
});
