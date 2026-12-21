import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {publicAccountsEnabled,renderAccountControls} from '../public-account-controls.js';
const original=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
test('customer accounts only enabled on explicitly configured Render deployment',()=>{
 assert.equal(publicAccountsEnabled({RENDER:'true',NEXORA_PUBLIC_ACCOUNTS:'1'}),true);
 assert.equal(publicAccountsEnabled({RENDER:'true'}),false);
 assert.equal(publicAccountsEnabled({NEXORA_PUBLIC_ACCOUNTS:'1'}),false);
 assert.equal(renderAccountControls(original,false),original);
});
test('lobby renders customer OAuth navigation without old admin-only modal',()=>{
 const html=renderAccountControls(original,true);
 assert.match(html,/id="public-login-link" href="\/auth\/start"/);
 assert.match(html,/id="register-link" href="\/auth\/start\?mode=register"/);
 assert.doesNotMatch(html,/id="auth-backdrop"|id="registration-closed"|Вход для администратора|\/api\/admin-ticket|Подтвердить код/);
 assert.match(html,/id="logout-form"/);
 assert.match(html,/id="argosha-launcher"/);
 assert.match(html,/id="modal-close"/);
 assert.match(html,/nx-account-signed-in/);
});

import {injectGenerationBalance} from '../generation-balance.js';
import vm from 'node:vm';
test('balance is beside auth controls and never embeds a personal count in shared HTML',()=>{
 const html=injectGenerationBalance(renderAccountControls(original,true));
 assert.match(html,/data-nx-balance="1"[^>]*>[\s\S]*?data-nx-balance-value>—<\/b><\/a><a class="login-button" id="public-login-link"/);
 assert.match(html,/src="\/nx-balance\.js\?v=3"/);
 assert.equal(injectGenerationBalance(html),html);
 const studio=injectGenerationBalance('<html><head></head><body><header><a class="nx-signin" href="/">Аккаунт</a></header></body></html>');
 assert.match(studio,/data-nx-balance-value>—<\/b><\/a><a class="nx-signin"/);
 const billing=injectGenerationBalance('<html><head></head><body><header><span class="secure">ЮKасса</span></header></body></html>',{billing:true});
 assert.match(billing,/data-nx-balance-value>—<\/b><\/a><span class="secure">/);
});
test('balance sums only valid server data, distinguishes zero from unavailable and refreshes after payment',async()=>{
 const script=readFileSync(new URL('../public/nx-balance.js',import.meta.url),'utf8');
 const value={textContent:''},item={href:'',title:'',setAttribute(){},querySelector:()=>value},events={};
 let status=200,data={user:{id:'test'},usage:{freeRequestsRemaining:2,paidCredits:20}};
 let calls=0;
 vm.runInNewContext(script,{document:{querySelectorAll:()=>[item],visibilityState:'visible',addEventListener(){}},location:{pathname:'/studio/math/'},fetch:async(url,options)=>{calls++;assert.equal(url,'/api/me');assert.equal(options.cache,'no-store');return {status,ok:status===200,json:async()=>data};},AbortSignal,addEventListener:(name,fn)=>{events[name]=fn;},setInterval:()=>{}});
 const tick=()=>new Promise(r=>setImmediate(r));
 await tick();assert.equal(value.textContent,'22');assert.equal(item.href,'/billing.html');
 data={user:{id:'test'},usage:{freeRequestsRemaining:0,paidCredits:0}};
 events['nexora:balance-changed']();await tick();assert.equal(value.textContent,'0');
 data.usage.paidCredits='90071992547409910001';data.usage.freeRequestsRemaining=2;
 events['nexora:balance-changed']();await tick();assert.match(item.title,/90071992547409910003$/);
 data.usage.unlimitedGenerations=true;
 events['nexora:balance-changed']();await tick();assert.equal(value.textContent,'∞');
 data.usage.unlimitedGenerations=false;
 data.usage.paidCredits=null;events['nexora:balance-changed']();await tick();assert.equal(value.textContent,'—');
 status=401;events['nexora:balance-changed']();await tick();assert.equal(value.textContent,'—');assert.equal(item.href,'/auth/start?next=%2Fstudio%2Fmath%2F');
 assert.equal(calls,6);
});

test('generation responses refresh the actual server balance, including refunded failures',async()=>{
 const script=readFileSync(new URL('../public/nx-balance.js',import.meta.url),'utf8');
 const value={textContent:''},item={href:'',title:'',setAttribute(){},querySelector:()=>value};
 const timers=new Map();let seq=0,credits=3,reads=0,requests=0;
 const ctx=vm.createContext({document:{querySelectorAll:()=>[item],visibilityState:'visible',addEventListener(){}},location:{pathname:'/studio/math/',href:'https://lobby.test/studio/math/',origin:'https://lobby.test'},URL,AbortSignal,addEventListener(){},setInterval(){},setTimeout(fn){const id=++seq;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id),fetch:async(url)=>{
  if(url==='/api/me'){reads++;return {status:200,ok:true,json:async()=>({user:{id:'test'},usage:{freeRequestsRemaining:credits,paidCredits:0}})};}
  requests++;return {status:200,ok:true};
 }});
 vm.runInContext(script,ctx);
 const tick=()=>new Promise(r=>setImmediate(r));
 const flush=async()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn();}await tick();};
 await tick();assert.equal(value.textContent,'3');
 credits=2;await vm.runInContext("fetch('/studio/math/api/solve',{method:'POST'})",ctx);
 await flush();assert.equal(value.textContent,'2');
 credits=3;await vm.runInContext("fetch('/studio/math/api/solve',{method:'POST'})",ctx);
 await flush();assert.equal(value.textContent,'3');
 await vm.runInContext("fetch('https://outside.test/api/solve',{method:'POST'})",ctx);await flush();
 assert.equal(reads,3);assert.equal(requests,3);
});

test('paid lobby cards expose checkout to guests and signed-in customers only when billing is enabled',()=>{
 const html=renderAccountControls(original,true,true);
 for(const [name,id] of [['Mini','mini'],['Pro','pro'],['Max','max']]){
  assert.ok(html.includes('href="/billing.html?plan='+id+'" aria-label="Купить тариф '+name+'">Купить</a>'));
 }
 assert.doesNotMatch(html,/Скоро доступно|Покупка пока недоступна —/);
 assert.match(html,/<span class="plan-action">При регистрации<\/span>/);
 assert.doesNotMatch(renderAccountControls(original,true,false),/class="plan-action nx-plan-buy"/);
 assert.equal(renderAccountControls(original,false,true),original);
});

test('Lobby OAuth callback completes separate browser flows and preserves QR login lifetime',async()=>{
 const {readFile}=await import('node:fs/promises');
 const {default:crypto}=await import('node:crypto');
 const {default:vm}=await import('node:vm');
 const server=await readFile(new URL('../server.js',import.meta.url),'utf8');
 const source=server.slice(server.indexOf('function appUrl(req)'),server.indexOf('const ARGOSHA_TOOLS'));
 const exchanges=[];
 const context={crypto,Buffer,URL,URLSearchParams,AbortSignal,console:{warn(){},error(){}},process:{env:{APP_URL:'https://lobby.test',RENDER:'true'}},production:true,clientId:'nexora',clientSecret:'c'.repeat(40),sessionSecret:'s'.repeat(40),sessionSeconds:604800,lobbyBilling:false,questUUID:/^never$/,authBase:'https://auth.test',fetch:async(url,options)=>{
  exchanges.push({url,params:options.body});
  return {ok:true,json:async()=>({user:{id:'user-1',name:'Test',email:'test@example.test'},sessionId:'session-1'})};
 }};
 vm.createContext(context);
 vm.runInContext(source+';globalThis.testFlow={startLogin,finishLogin,readSession};',context);
 function response(){return {writeHead(status,headers){this.status=status;this.headers=headers;},end(){}};}
 function stateOf(res){return new URL(res.headers.Location).searchParams.get('state');}
 function cookieOf(res){return res.headers['Set-Cookie'][0].split(';')[0];}
 const a=response(),b=response();
 await context.testFlow.startLogin({url:'/auth/start?next=%2Fchat',headers:{}},a);
 await context.testFlow.startLogin({url:'/auth/start?next=%2Fstudio%2Fmath%2F',headers:{cookie:cookieOf(a)}},b);
 assert.match(a.headers['Set-Cookie'][0],/Max-Age=900/);
 assert.notEqual(stateOf(a),stateOf(b));
 assert.notEqual(cookieOf(a).split('=')[0],cookieOf(b).split('=')[0]);
 const browser={headers:{cookie:cookieOf(a)+'; '+cookieOf(b)}};
 const aCallback=response(),bCallback=response();
 await context.testFlow.finishLogin(browser,aCallback,new URL('https://lobby.test/auth/callback?code=one&state='+stateOf(a)));
 await context.testFlow.finishLogin(browser,bCallback,new URL('https://lobby.test/auth/callback?code=two&state='+stateOf(b)));
 assert.equal(aCallback.headers.Location,'/chat');
 assert.equal(bCallback.headers.Location,'/studio/math/');
 assert.equal(exchanges.length,2);
 for(const [index,flow] of [a,b].entries())assert.equal(crypto.createHash('sha256').update(exchanges[index].params.get('code_verifier')).digest('base64url'),new URL(flow.headers.Location).searchParams.get('code_challenge'));
 assert.equal(context.testFlow.readSession({headers:{cookie:cookieOf(aCallback)}}).id,'user-1');
 const rejected=response();
 await context.testFlow.finishLogin({headers:{cookie:cookieOf(b)}},rejected,new URL('https://lobby.test/auth/callback?code=one&state='+stateOf(a)));
 assert.equal(rejected.headers.Location,'/?login=failed');
 assert.equal(exchanges.length,2);
});
