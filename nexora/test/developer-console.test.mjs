import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {handlePasskey} from '../developer-passkeys.js';
import {decodeSecret,totp,developerRoute,activeMaintenance,trustedPost,validLoginNonce} from '../developer-console.js';
test('TOTP matches RFC 6238 SHA1 test vector',()=>{
 const secret=decodeSecret('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
 assert.equal(secret.toString(),'12345678901234567890');
 assert.equal(totp(secret,1),'287082');
 assert.equal(decodeSecret('invalid'),null);
});
test('private API fails closed without administrator session',async()=>{
 let output;const req={method:'GET',headers:{}};
 const handled=await developerRoute(req,{},new URL('https://example.com/developer/api/users'),'https://example.com',(_,status)=>{output=status});
 assert.equal(handled,true);assert.equal(output,401);
});
test('unrelated routes remain unaffected',async()=>{
 assert.equal(await developerRoute({method:'GET',headers:{}},{},new URL('https://example.com/health'),'https://example.com',()=>{}),false);
});
test('cross-origin mutation is rejected',async()=>{
 let output;await developerRoute({method:'POST',headers:{origin:'https://other.example'}},{},new URL('https://example.com/developer/api/users'),'https://example.com',(_,status)=>{output=status});
 assert.equal(output,403);
});

test('passkey challenges are tied to the login form and can only be used once', async t => {
 const origin = 'https://example.com';
 const challenge = 'a'.repeat(43);
 const credential = {id: 'synthetic-key'};
 let backendCalls = 0;
 t.mock.method(globalThis, 'fetch', async (_url, options) => {
   backendCalls++;
   const payload = JSON.parse(options.body);
   if (payload.action === 'login_options') return Response.json({challenge});
   assert.deepEqual(payload, {action:'login_verify', challenge, response:credential});
   return Response.json({ok:true});
 });
 async function request(action, csrf, data = {}, overrides = {}) {
   let result;
   await handlePasskey({headers:{origin,'content-type':'application/json'}, socket:{remoteAddress:'192.0.2.2'}}, {
     action, origin, authUrl:'https://auth.example.com',
     read:async () => JSON.stringify({csrf, ...data}), validNonce:nonce => nonce === csrf,
     json:(status, body) => {result = {status,body};},
     login:id => {result = {status:200,id};},
     ...overrides
   });
   return result;
 }
 assert.equal((await request('register_options', 'test')).status, 401);
 const first = await request('login_options', 'original-form');
 const data = {requestId:first.body.requestId, credential};
 assert.equal((await request('login_verify', 'different-form', data)).status, 403);
 assert.deepEqual(await request('login_verify', 'original-form', data), {status:200,id:credential.id});
 assert.equal((await request('login_verify', 'original-form', data)).status, 403);
 assert.equal(backendCalls, 2);
});

test('developer console forwards verified account deletion and clears lobby data only on success', async t => {
 const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
 const serviceKey = 'test-only-service-key-for-developer-console';
 const consoleSecret = 'test-only-console-key-for-developer-console';
 const savedEnv = new Map();
 for (const [key, value] of Object.entries({
   NEXORA_ADMIN_TOTP_SECRET: secret,
   AUTH_SERVICE_API_KEY: serviceKey,
   NEXORA_CONSOLE_SECRET: consoleSecret
 })) {
   savedEnv.set(key, process.env[key]);
   process.env[key] = value;
 }
 t.after(() => {
   for (const [key, value] of savedEnv) {
     if (value === undefined) delete process.env[key];
     else process.env[key] = value;
   }
 });
 const id = 'b3d59d70-ae4c-45b4-9abc-111111111111';
 const email = 'synthetic@example.test';
 const payload = {id, action:'forget', confirmation:email};
 const cleared = [];
 let forwarded = 0;
 t.mock.method(globalThis, 'fetch', async (url, options) => {
   if (url.endsWith('/v1/internal/admin/attempt')) return Response.json({allowed:true});
   assert.ok(url.endsWith('/v1/console/users'));
   assert.equal(options.headers.Authorization, 'Bearer ' + consoleSecret);
   assert.deepEqual(JSON.parse(options.body), payload);
   return ++forwarded === 1
     ? Response.json({error:'confirmation_mismatch'}, {status:409})
     : Response.json({forgotten:true});
 });
 const base = 'https://example.com';
 async function request(path, method, data, cookie) {
   const req = Readable.from(data ? [Buffer.from(data)] : []);
   Object.assign(req, {method, socket:{remoteAddress:'127.0.0.1'}, headers:{origin:base,cookie}});
   let result;
   await developerRoute(req, {}, new URL(path, base), base, (_,status,body,headers) => {
     result = {status,body,headers};
   }, async userId => { cleared.push(userId); });
   return result;
 }
 const path = '/developer/api/users';
 assert.equal((await request(path, 'POST', JSON.stringify(payload))).status, 401);
 const page = await request('/developer', 'GET');
 const nonce = page.body.match(/name="csrf" value="([a-f0-9]{64})"/)[1];
 const code = totp(decodeSecret(secret), Math.floor(Date.now()/30000));
 const login = await request('/developer/login', 'POST', new URLSearchParams({csrf:nonce,code}).toString(),
   page.headers['Set-Cookie'].split(';')[0]);
 assert.equal(login.status, 303);
 const session = login.headers['Set-Cookie'].split(';')[0];
 assert.equal((await request(path, 'POST', JSON.stringify({id,action:'forget'}), session)).status, 400);
 assert.equal((await request(path, 'POST', JSON.stringify(payload), session)).status, 409);
 assert.deepEqual(cleared, []);
 assert.equal((await request(path, 'POST', JSON.stringify(payload), session)).status, 200);
 assert.deepEqual(cleared, [id]);
});

test('Safari login supports missing origin only with matching nonce',()=>{
 const nonce='a'.repeat(64),req={headers:{cookie:'__Host-nexora_login='+nonce}};
 assert.equal(trustedPost(req,'https://example.com',true),true);
 assert.equal(validLoginNonce(req,nonce),true);
 assert.equal(validLoginNonce(req,'b'.repeat(64)),false);
 assert.equal(validLoginNonce({headers:{}},nonce),false);
 assert.equal(trustedPost(req,'https://example.com',false),false);
});
test('Render canonical origin is accepted despite different configured APP_URL',()=>{
 assert.equal(trustedPost({headers:{origin:'https://nexora-lobby.onrender.com'}},'https://example.com',true),true);
 assert.equal(trustedPost({headers:{origin:'https://other.example'}},'https://example.com',true),false);
 assert.equal(trustedPost({headers:{'sec-fetch-site':'cross-site'}},'https://example.com',true),false);
});
test('login form issues host-only nonce and shows HTML instead of raw forbidden',async()=>{
 let output;const send=(_,status,body,headers)=>{output={status,body,headers}};
 await developerRoute({method:'GET',headers:{}},{},new URL('https://example.com/developer'),'https://example.com',send);
 assert.equal(output.status,200);
 const nonce=output.body.match(/name="csrf" value="([a-f0-9]{64})"/)?.[1];
 assert.ok(nonce);
 assert.ok(output.headers['Set-Cookie'].startsWith('__Host-nexora_login='+nonce+';'));
 await developerRoute({method:'POST',headers:{origin:'https://other.example'}},{},new URL('https://example.com/developer/login'),'https://example.com',send);
 assert.equal(output.status,403);
 assert.match(output.body,/Вход разработчика/);
});

test('owner diagnostics and session revocation require administrator session',async()=>{
 for(const [path,method] of [['owner','GET'],['revoke-sessions','POST']]){
  let status;await developerRoute({method,headers:{origin:'https://example.com'}},{},new URL('https://example.com/developer/api/'+path),'https://example.com',(_,s)=>{status=s});
  assert.equal(status,401);
 }
});

test('history and maintenance are private',async()=>{
 for(const [path,method] of [['history','GET'],['maintenance','GET'],['maintenance','POST']]){
  let status;await developerRoute({method,headers:{origin:'https://example.com'}},{},new URL('https://example.com/developer/api/'+path),'https://example.com',(_,s)=>{status=s});assert.equal(status,401);
 }
});
test('maintenance is disabled by default and excludes auth and health',()=>{
 for(const p of ['/api/nexora-chat','/api/game/code','/health','/developer','/api/auth/login'])assert.equal(activeMaintenance(p),null);
});

test('brand assets have valid PNG dimensions and app manifest paths',async()=>{const {brandPNG,serveBrand}=await import('../brand.js');for(const n of [180,192,512]){const png=brandPNG(n);assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(png.readUInt32BE(16),n);assert.equal(png.readUInt32BE(20),n);}let result;const res={writeHead(status,headers){result={status,headers};},end(body){result.body=body;}};assert.equal(serveBrand({method:'GET'},res,'/nexora-admin.webmanifest'),true);assert.equal(JSON.parse(result.body).start_url,'/developer');assert.equal(serveBrand({method:'GET'},res,'/api/health'),false);});

test('visitor analytics cannot be read without an administrator session',async()=>{
 let status;await developerRoute({method:'GET',headers:{}},{},new URL('https://example.com/developer/api/visitors'),'https://example.com',(_,s)=>{status=s});assert.equal(status,401);
});
test('guest heartbeats deduplicate views, distinguish sites and expire online activity',async()=>{
 const {handleAnalytics,visitorSnapshot}=await import('../visitor-analytics.js');
 const {Readable}=await import('node:stream');
 const visitor='b3d59d70-ae4c-45b4-9abc-111111111111',page='c3d59d70-ae4c-45b4-9abc-222222222222';
 async function ping(site,registered=false){const req=Readable.from([Buffer.from(JSON.stringify({visitor,page,registered:true}))]);req.method='POST';req.headers={'content-type':'application/json',host:'localhost',origin:'http://localhost'};let status;await handleAnalytics(req,{writeHead(s){status=s;},end(){}},'/api/visitors/ping',{site,collector:true,registered:()=>registered});assert.equal(status,204);}
 await ping('nexora-lobby');await ping('nexora-lobby');await ping('nexora-text-studio',true);
 const d=visitorSnapshot();assert.equal(d.totals.online,2);assert.equal(d.totals.guests,1);assert.equal(d.totals.registered,1);assert.equal(d.totals.views24h,2);assert.equal(visitorSnapshot(Date.now()+91000).totals.online,0);
 let status;await handleAnalytics({method:'POST',headers:{}},{writeHead(s){status=s;},end(){}},'/internal/visitors/ingest',{collector:true});assert.equal(status,403);
});

test('recreational broadcasts require opt-in and accept only bounded effects',async()=>{
 const {handleAnalytics,publishFunEvent}=await import('../visitor-analytics.js');
 const {Script}=await import('node:vm');
 assert.equal(publishFunEvent({kind:'sound',sound:'unknown'}).error,'invalid_sound');
 assert.equal(publishFunEvent({kind:'message',text:'a'.repeat(161)}).error,'invalid_message');
 assert.equal(publishFunEvent({kind:'message',text:'Привет!'}).ok,true);
 const visitor='a3d59d70-ae4c-45b4-9abc-333333333333',page='a3d59d70-ae4c-45b4-9abc-444444444444';
 async function ping(fun){const req=Readable.from([Buffer.from(JSON.stringify({visitor,page,fun,section:'chat'}))]);req.method='POST';req.headers={'content-type':'application/json',host:'localhost',origin:'http://localhost'};let status,body;await handleAnalytics(req,{writeHead(s){status=s;},end(v){body=v;}},'/api/visitors/ping',{site:'nexora-lobby',collector:true});return {status,body};}
 assert.equal((await ping(false)).status,204);
 const response=await ping(true);assert.equal(response.status,200);assert.equal(JSON.parse(response.body).event.text,'Привет!');
 assert.equal(publishFunEvent({kind:'stop'}).ok,true);assert.equal(JSON.parse((await ping(true)).body).event,null);
 let script;await handleAnalytics({method:'GET'},{writeHead(){},end(s){script=s;}},'/nexora-visitors.js');assert.doesNotThrow(()=>new Script(script));
 let status;await developerRoute({method:'POST',headers:{origin:'https://example.com'}},{},new URL('https://example.com/developer/api/fun'),'https://example.com',(_,s)=>{status=s});assert.equal(status,401);
});

test('live polls accept only opt-in valid votes, deduplicate by anonymous browser and report totals',async()=>{
 const {handleAnalytics,publishFunEvent,funStatus}=await import('../visitor-analytics.js');
 const now=Date.now()+6000;
 assert.equal(publishFunEvent({kind:'poll',text:'Выбор',options:['A','A']},now).error,'invalid_options');
 assert.equal(publishFunEvent({kind:'poll',text:'Выбор',options:['A','B']},now).ok,true);
 const event=funStatus(now).event;
 const page='b3d59d70-ae4c-45b4-9abc-555555555555';
 async function vote(visitor,fun,choice){const req=Readable.from([Buffer.from(JSON.stringify({visitor,page,fun,vote:{eventId:event.id,choice}}))]);req.method='POST';req.headers={'content-type':'application/json',host:'localhost',origin:'http://localhost'};let status,body;await handleAnalytics(req,{writeHead(s){status=s;},end(v){body=v;}},'/api/visitors/ping',{site:'nexora-lobby',collector:true});return {status,body:body?JSON.parse(body):null};}
 const a='b3d59d70-ae4c-45b4-9abc-666666666666',b='b3d59d70-ae4c-45b4-9abc-777777777777';
 assert.equal((await vote(a,false,0)).status,204);
 assert.equal((await vote(a,true,0)).body.voteAccepted,true);
 assert.equal((await vote(a,true,1)).body.voteAccepted,false);
 assert.equal((await vote(a,true,0)).body.voteAccepted,true);
 assert.equal((await vote(b,true,9)).body.voteAccepted,false);
 assert.equal((await vote(b,true,1)).body.voteAccepted,true);
 assert.deepEqual(funStatus(now).votes,[{label:'A',count:1},{label:'B',count:1}]);
 assert.equal(funStatus(now).delivered,2);
 assert.equal(funStatus(now+120000).active,false);
 assert.equal(publishFunEvent({kind:'stop'},now).ok,true);
});
