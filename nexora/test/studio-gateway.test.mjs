import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHmac} from 'node:crypto';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStudioGateway,unifiedNavigation,studioSource,allowedStudioRoute,studioAccountHeaders} from '../studio-gateway.js';
import {createStudioTicketStore} from '../studio-ticket-store.js';

const services={image:'https://image.test',math:'https://math.test',text:'https://text.test',project:'https://project.test',lobby:'https://lobby.test',publicLobby:'https://public.test'};
test('forgetting an account removes only that account’s studio tickets in both storage modes', async t => {
 const path = await mkdtemp(join(tmpdir(), 'nexora-test-tickets-'));
 t.after(() => rm(path, {recursive:true, force:true}));
 for (const directory of ['', path]) {
   const store = createStudioTicketStore({directory});
   const state = 'a'.repeat(43);
   const forgotten = await store.issue({state,userId:'forgotten',sessionId:'session-one'});
   const kept = await store.issue({state,userId:'kept',sessionId:'session-two'});
   await store.forgetUser('forgotten');
   await store.forgetUser('forgotten');
   assert.equal(await store.consume(forgotten,state), null);
   assert.equal((await store.consume(kept,state)).userId, 'kept');
 }
});
test('all seven destinations use the lobby origin',()=>{
 const html=['image','math','project','lobby','chat','text','game'].map(k=>'<a data-tool="'+k+'" href="https://old.test/">x</a>').join('');
 const links=[...unifiedNavigation(html,services).matchAll(/href="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(links,['/studio/image/','/studio/math/','/studio/project/','/','/chat','/studio/text/','/game']);
 assert.equal(unifiedNavigation('<a href="https://evil.test/">x</a>',services),'<a href="https://evil.test/">x</a>');
});
test('prefix APIs, assets and analytics without changing shared dock or third-party links',()=>{
 const input='<script src="/assets/project-script-1.js?v=1"></script><script src="/nexora-app-dock.js?v=10"></script><a href="/auth/start">Login</a><script>fetch("/api/generation-jobs/"+id);fetch("/api/chat");</script>';
 const output=studioSource(input,'project',services,{html:true});
 assert.match(output,/\/studio\/project\/assets\/project-script-1\.js/);
 assert.match(output,/\/studio\/project\/api\/generation-jobs\//);
 assert.match(output,/\/studio\/project\/api\/chat/);
 assert.match(output,/href="https:\/\/project\.test\/auth\/start"/);
 assert.match(output,/src="\/nexora-app-dock\.js/);
 assert.equal(allowedStudioRoute('project','/api/nexora-chat/internal','POST'),false);
 assert.equal(allowedStudioRoute('image','/internal/alice/chat','POST'),false);
 assert.equal(allowedStudioRoute('project','/assets/../../server.js','GET'),false);
});
test('proxy forwards only permitted public endpoints, scoped cookies and job headers',async()=>{
 const calls=[];
 const handler=createStudioGateway(services,{fetcher:async(url,options)=>{
  calls.push({url,options});
  return new Response(JSON.stringify({ok:true}),{headers:{'content-type':'application/json','set-cookie':'projects_guest=abc; Path=/; HttpOnly; SameSite=Lax'}});
 }});
 const server=createServer(async(req,res)=>{const base='http://127.0.0.1:'+server.address().port;if(!await handler(req,res,new URL(req.url,base),base)){res.writeHead(404);res.end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  const result=await fetch(base+'/studio/project/api/chat',{method:'POST',headers:{'content-type':'application/json',origin:base,cookie:'nexora_admin=secret; nexora_session=secret; projects_guest=abc','x-nexora-job':'test'},body:'{}'});
  assert.equal(result.status,200);assert.equal(calls[0].url,'https://project.test/api/chat');assert.equal(calls[0].options.headers.Cookie,'projects_guest=abc');assert.equal(calls[0].options.headers['x-nexora-job'],'test');
  assert.match(result.headers.get('set-cookie'),/Path=\/studio\/project\//);
  assert.equal((await fetch(base+'/studio/project/internal/support-project/a')).status,404);
  assert.equal((await fetch(base+'/studio/math/api/solve',{method:'POST',headers:{'content-type':'application/json',origin:'https://evil.test'},body:'{}'})).status,403);
  assert.equal(calls.length,1);
 }finally{await new Promise(r=>server.close(r));}
});

test('cold studio retries GET then renders HTML; exhausted dependency shows recovery page',async()=>{
 let calls=0,broken=false;
 const handler=createStudioGateway(services,{wait:async()=>{},fetcher:async()=>{calls++;return broken||calls===1?new Response('starting',{status:503,headers:{'content-type':'text/plain'}}):new Response('<html><title>Math Studio</title></html>',{headers:{'content-type':'text/html'}});}});
 const server=createServer(async(req,res)=>{const base='http://127.0.0.1:'+server.address().port;await handler(req,res,new URL(req.url,base),base);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{let r=await fetch(base+'/studio/math/');assert.equal(r.status,200);assert.equal(calls,2);assert.match(await r.text(),/Math Studio/);broken=true;r=await fetch(base+'/studio/math/');assert.equal(r.status,503);assert.equal(calls,5);const waiting=await r.text();assert.match(waiting,/Открываем Математика/);assert.match(waiting,/aria-label="NEXALVI"/);assert.match(waiting,/Генерация ещё не началась/);assert.match(r.headers.get('content-type'),/text\/html/);r=await fetch(base+'/studio/math/api/solve',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});assert.equal(calls,6);assert.equal(r.status,502);}
 finally{await new Promise(r=>server.close(r));}
});

test('shared account bridge uses only verified server identity and studio-specific credentials',async()=>{
 const env={MATH_BRIDGE_TOKEN:'m'.repeat(40),TEXT_BRIDGE_TOKEN:'t'.repeat(40),NEXORA_STUDIO_AUTH_TOKEN:'i'.repeat(40),NEXORA_CHAT_INTERNAL_TOKEN:'p'.repeat(40)};
 const user={id:'11111111-1111-4111-8111-111111111111',sessionId:'22222222-2222-4222-8222-222222222222'};
 for(const k of ['math','text','image']){
  const h=studioAccountHeaders(k,user,env,()=>1000);
  const [name,token]=h.Cookie.split('='),[v,sig]=token.split('.');
  const data=JSON.parse(Buffer.from(v,'base64url').toString());
  assert.equal(name,k==='image'?'nexora_image_session':'nx_'+k+'_session');
  assert.equal(data.userId,user.id);assert.equal(data.sessionId,user.sessionId);
  assert.equal(data.exp??data.expiresAt,301000);
  const key=k==='math'?env.MATH_BRIDGE_TOKEN:k==='text'?env.TEXT_BRIDGE_TOKEN:env.NEXORA_STUDIO_AUTH_TOKEN;
  assert.equal(sig,createHmac('sha256',key).update((k==='image'?'image-studio-session-v1:':k+':session:')+v).digest('base64url'));
 }
 assert.equal(studioAccountHeaders('math',user,{}),null);
 assert.equal(studioAccountHeaders('project',null,env),null);
 const calls=[];let account=null,revoked=false;
 const handler=createStudioGateway(services,{env,requireAccount:true,readAccount:()=>account,verifyAccount:async()=>{if(revoked)throw Object.assign(Error('revoked'),{status:401});},fetcher:async(url,options)=>{
  calls.push({url,options});
  return url.endsWith('/')?new Response('<html><a class="nx-signin" href="/auth/start">Войти</a></html>',{headers:{'content-type':'text/html'}}):new Response('{"ok":true}',{headers:{'content-type':'application/json'}});
 }});
 const server=createServer(async(req,res)=>{const base='http://127.0.0.1:'+server.address().port;await handler(req,res,new URL(req.url,base),base);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  const post=()=>fetch(base+'/studio/project/api/chat',{method:'POST',headers:{'content-type':'application/json','x-nexora-user-id':'forged','x-nexora-session-id':'forged','x-nexora-chat-token':'forged',cookie:'nexora_session=private; projects_guest=abc'},body:'{}'});
  assert.equal((await post()).status,401);assert.equal(calls.length,0);
  account=user;revoked=true;assert.equal((await post()).status,401);assert.equal(calls.length,0);
  revoked=false;assert.equal((await post()).status,200);
  assert.equal(calls[0].options.headers['x-nexora-user-id'],user.id);
  assert.equal(calls[0].options.headers['x-nexora-session-id'],user.sessionId);
  assert.equal(calls[0].options.headers['x-nexora-chat-token'],env.NEXORA_CHAT_INTERNAL_TOKEN);
  assert.equal(calls[0].options.headers.Cookie,undefined);
  const page=await fetch(base+'/studio/math/');assert.match(await page.text(),/href="\/"[^>]*>Аккаунт/);
  assert.equal(calls[1].options.headers['x-nexora-gateway-view'],'1');
  account=null;const guest=await fetch(base+'/studio/math/');assert.match(await guest.text(),/auth\/start\?next=%2Fstudio%2Fmath%2F/);
 }finally{await new Promise(r=>server.close(r));}
});


test('public dock replaces Game Studio with an earnings placeholder without rewriting generic game URLs',()=>{
 const html='<nav class="nx-pwa-dock"><a data-tool="game" href="/game" aria-label="Game Studio"><svg></svg><span>Игры</span></a></nav>';
 const output=unifiedNavigation(html,services);
 assert.match(output,/data-tool="earn" href="\/earn"/);
 assert.doesNotMatch(output,/data-tool="game"/);
 assert.match(output,/Начать зарабатывать/);
});
