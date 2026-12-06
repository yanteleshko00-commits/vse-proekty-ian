import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import vm from 'node:vm';
import {GAME_TYPES,gameType,basicGamePlan} from '../game-studio.js';

// Provider tests must never inherit live credentials or call paid services.
for(const name of ['GEMINI_API_KEY','DEEPSEEK_API_KEY','GROQ_API_KEY','OPENROUTER_API_KEY','NEXORA_CHAT_INTERNAL_TOKEN','GAME_DEEPSEEK_MODEL','GAME_GEMINI_MODEL','GAME_GEMINI_FALLBACK_MODEL','GAME_GROQ_MODEL','ARGOSHA_GROQ_MODEL','GAME_OPENROUTER_MODEL','GAME_OPENROUTER_FALLBACK_MODEL'])delete process.env[name];
const root=fileURLToPath(new URL('..',import.meta.url));
// Simulate the configured reverse proxy in local HTTP fixtures. Production
// still trusts forwarded addresses only when deployed behind a trusted proxy.
process.env.TRUST_PROXY='true';
// Existing generator-specific fixtures return a separate mock QA verdict.
// Real reviewer/repair behavior is tested below, not bypassed in production.
const designFixture=JSON.stringify({title:'Игровой мир',visual:'Контрастный фон и выразительные объекты',mechanics:'Управлять героем и собирать цели',controls:'Стрелки и сенсорное управление',progression:'Очки и повторный запуск после победы',technical:'Canvas и один игровой цикл с состоянием',checks:'Проверка управления и перезапуска'});
const reviewAware=mock=>async(url,options)=>{
 if(String(options?.body||'').includes('NEXORA_GAME_DESIGN'))return new Response(JSON.stringify(url.includes('googleapis.com')?{candidates:[{content:{parts:[{text:designFixture}]}}]}:{choices:[{message:{content:designFixture}}]}),{status:200});
 if(String(options?.body||'').includes('NEXORA_GAME_REVIEW')){
  const verdict=JSON.stringify({ok:true,issues:[]});
  return new Response(JSON.stringify(url.includes('googleapis.com')?{candidates:[{content:{parts:[{text:verdict}]}}]}:{choices:[{message:{content:verdict}}]}),{status:200});
 }
 return mock(url,options);
};
test('game routing and safe presets',()=>{
 assert.deepEqual(GAME_TYPES,['auto','catch','snake','target']);
 assert.equal(gameType('Космическая змейка собирает еду'),'snake');
 assert.equal(gameType('Нажимай на мишени'),'target');
 assert.equal(gameType('Лови звезды'),'catch');
 assert.equal(gameType('произвольная игра','snake'),'snake');
 assert.equal(basicGamePlan({idea:'Космос',color:'mint'}).color,'mint');
 assert.equal(basicGamePlan({idea:'Игра',level:'invalid'}).difficulty,'normal');
});
test('Game Studio UI has bold text, playable mobile controls and standalone export',async()=>{
 const html=await readFile(join(root,'public/game.html'),'utf8'),js=await readFile(join(root,'public/game.js'),'utf8');
 for(const id of ['idea','generate','difficulty','color','game','score','start','pause','reset','download','play-area'])
  assert.ok(html.includes('id="'+id+'"'),'Missing '+id);
 for(const type of ['snake','catch','target'])assert.ok(html.includes('data-type="'+type+'"'));
 assert.match(html,/font-weight:680/);
 assert.match(html,/class="nx-argosha-host"/);
 assert.match(html,/class="nx-argosha-greeting"/);
 assert.match(html,/nx-argosha-orb::before/);
 assert.match(html,/\.standalone \.nx-argosha-greeting\{display:none!important\}/);
 assert.match(html,/argosha\/embed\?studio=game/);
 assert.match(html,/\.standalone \.nx-argosha-host\{display:none!important\}/);
 for(const id of ['nxquiz','nxq-question','nxq-next','nxq-skip','nxq-back','nxq-options'])
  assert.match(html,new RegExp('id="'+id+'"'));
 assert.match(html,/role="dialog" aria-modal="true"/);
 assert.match(js,/generate"\)\.addEventListener\("click",nxqOpenGame\)/);
 assert.match(js,/void create\(\)\.then/);
 assert.match(js,/if\(plan&&status==="ready"\)start\(\)/);
 assert.match(html,/script src="\/game\.js(?:\?v=[^"]+)?"/);
 assert.match(js,/requestAnimationFrame/);
 assert.match(js,/window\.__GAME_PRESET__/);
 assert.match(js,/nexora-game-/);
 new vm.Script(js);
 const css=html.match(/<style>([\s\S]*?)<\/style>/)?.[1];
 assert.ok(css);
 assert.equal((css.match(/{/g)||[]).length,(css.match(/}/g)||[]).length);
});
test('Lobby serves Game Studio and handles generation with built-in fallback',async()=>{
 const port=22000+process.pid%20000;
 const child=spawn(process.execPath,[join(root,'server.js')],{
  env:{...process.env,NEXORA_REQUIRE_ACCOUNT:'0',PORT:String(port),OPENROUTER_API_KEY:'',GROQ_API_KEY:''},stdio:'ignore'
 });
 try{
  let live=false;
  for(let i=0;i<40;i++){
   try{const r=await fetch('http://127.0.0.1:'+port+'/health');if(r.ok){live=true;break}}catch{}
   await new Promise(resolve=>setTimeout(resolve,140));
  }
  assert.ok(live,'Lobby server did not start');
  const page=await fetch('http://127.0.0.1:'+port+'/game');
  assert.equal(page.status,200);
  assert.match(await page.text(),/GAME STUDIO/);
  assert.match(page.headers.get('content-security-policy')||'',/script-src 'self'/);
  const js=await fetch('http://127.0.0.1:'+port+'/game.js');
  assert.equal(js.status,200);
  assert.match(js.headers.get('content-type')||'',/javascript/);
  const tools=await fetch('http://127.0.0.1:'+port+'/api/argosha/tools').then(x=>x.json());
  assert.ok(!tools.tools.some(t=>t.id==='game')); assert.ok(tools.tools.some(t=>t.id==='earn'&&t.status==='available')); const lobby=await fetch('http://127.0.0.1:'+port+'/'); assert.equal(lobby.status,200); const lobbyHtml=await lobby.text(); assert.match(lobbyHtml,/<h3>Начать зарабатывать<\/h3>/); assert.doesNotMatch(lobbyHtml,/<h3>Сделать игру<\/h3>/); const earn=await fetch('http://127.0.0.1:'+port+'/earn'); assert.equal(earn.status,200); assert.match(await earn.text(),/Ваши квесты/);
  const guest=await fetch('http://127.0.0.1:'+port+'/api/quests'); assert.equal(guest.status,401);
  const claim=await fetch('http://127.0.0.1:'+port+'/api/quests/install',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}); assert.equal(claim.status,401);
  const ref='c901b274-7210-44bc-8297-948efcf09c13';
  const invitation=await fetch('http://127.0.0.1:'+port+'/r/'+ref,{redirect:'manual'}); assert.equal(invitation.status,200); assert.match(await invitation.text(),/Приглашение в NEXORA/); const inviteScript=await fetch('http://127.0.0.1:'+port+'/quests-invite.js'); assert.equal(inviteScript.status,200); assert.match(await inviteScript.text(),/Вас пригласил/);
  const invalidRef=await fetch('http://127.0.0.1:'+port+'/r/not-a-code',{redirect:'manual'}); assert.equal(invalidRef.status,404);
  const telegramGet=await fetch('http://127.0.0.1:'+port+'/api/quests/telegram'); assert.equal(telegramGet.status,405);

  const result=await fetch('http://127.0.0.1:'+port+'/api/game/generate',{
   method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({idea:'Космическая змейка с фруктами',type:'snake',level:'easy',color:'blue'})
  });
  assert.equal(result.status,200);
  const answer=await result.json();
  assert.equal(answer.ok,true);
  assert.equal(answer.game.type,'snake');
  assert.equal(answer.game.color,'blue');
  assert.equal(answer.game.difficulty,'easy');
  assert.equal(answer.game.aiUsed,false);
  const invalid=await fetch('http://127.0.0.1:'+port+'/api/game/generate',{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idea:'x'})
  });
  assert.equal(invalid.status,400);
 }finally{child.kill()}
});


test('Game Studio supports genuine editable HTML code and swipe-to-arrow controls in an isolated frame',async()=>{
 const {gameFamily,normalizeGameHTML,sandboxGameHTML,fallbackGameHTML}=await import('../game-code.js');
 const html=await readFile(join(root,'public/game.html'),'utf8');
 const client=await readFile(join(root,'public/game-builder.js'),'utf8');
 const gameEngine=await readFile(join(root,'game-code.js'),'utf8');
 for(const id of ['ai-workspace','ai-build','ai-idea','ai-source','ai-frame','ai-play-tab','ai-code-tab','ai-run-code','ai-download','ai-game-view','classic-workspace']){
  assert.ok(html.includes('id="'+id+'"'),'Missing AI game UI: '+id);
 }
 assert.match(html,/id="ai-frame"[^>]*sandbox="allow-scripts"/);
 assert.doesNotMatch(html,/id="ai-frame"[^>]*allow-same-origin/);
 assert.match(html,/data-game-arrow="left"/);
 assert.match(html,/data-game-arrow="right"/);
 assert.match(html,/data-game-arrow="up"/);
 assert.match(html,/data-game-arrow="down"/);
 assert.match(html,/data-game-arrow="space"/);
 assert.match(client,/\/api\/game\/code/);
 assert.match(client,/\/api\/game\/preview/);
 assert.match(client,/probe\.src=data\.url/);
 assert.match(client,/nexora-game-control/);
 assert.match(client,/function runEdited/);
 assert.match(client,/function saveGame/);
 new vm.Script(client);
 assert.equal(gameFamily('Платформер как Марио'),'platform');
 assert.equal(gameFamily('Гонки на машине'),'racing');
 assert.equal(gameFamily('Змейка'),'snake');
 assert.equal(gameFamily('Сделай Flappy Bird'),'flappy');
 assert.equal(gameFamily('Пинг-понг'),'pong');
 const standalone='<html><head><title>Test</title></head><body><canvas width="720" height="420"></canvas><script>document.body.dataset.ok="yes";</script></body></html>';
 assert.ok(normalizeGameHTML(standalone)===null,'Tiny or static games should not pass AI validation');
 const valid='<html><head><title>Game</title></head><body><canvas width="720" height="420"></canvas><script>'+ 'const game=()=>{const c=document.querySelector("canvas");const x=c.getContext("2d");requestAnimationFrame(function loop(){x.fillRect(0,0,10,10);requestAnimationFrame(loop)});};game();'+'</script></body></html>';
 assert.ok(normalizeGameHTML(valid));
 const sandbox=sandboxGameHTML(valid);
 assert.match(sandbox,/touchend/);
 assert.match(sandbox,/nexora-game-control/);
 assert.match(sandbox,/connect-src 'none'/);
 assert.equal(normalizeGameHTML(valid.replace('<canvas','<script src="https://evil.example/x.js"></script><canvas')),null);
 assert.equal(normalizeGameHTML(valid.replace('<canvas','<iframe src="/"></iframe><canvas')),null);
 const fallback=await fallbackGameHTML('Космическая змейка собирает фрукты');
 assert.ok(fallback.length>4000);
 assert.match(fallback,/const cfg=/);
 assert.doesNotMatch(fallback,/id="ai-workspace"/);
 assert.doesNotMatch(fallback,/<script src="\/game\.js"/);
 assert.ok(normalizeGameHTML(fallback),'Fallback must be valid standalone HTML');
 const {arcadeGameHTML}=await import('../game-arcade.js');
 for(const [idea,family] of [['Гонки на трассе','racing'],['Марио платформер','platform'],['Flappy Bird','flappy'],['Космический шутер','shooter'],['Пинг-понг','pong'],['Арканоид разбей кирпичи','breakout'],['Лабиринт с выходом','maze']]){
   const generated=await fallbackGameHTML(idea);
   assert.equal(gameFamily(idea),family);
   assert.equal(generated,arcadeGameHTML(idea,family));
   assert.match(generated,new RegExp('mode":"'+family+'"'));
   assert.ok(normalizeGameHTML(generated),'Invalid offline '+family+' game');
   const gameplay=generated.split('<script>')[1]?.split('</script>')[0];
   assert.ok(gameplay,'Missing active gameplay script '+family);
   new vm.Script(gameplay);
 }

 const {miniGameHTML}=await import('../game-mini.js');
 const {blockSandboxHTML}=await import('../game-block-world.js');
 const world=await fallbackGameHTML('Майнкрафт');
 assert.equal(gameFamily('Майнкрафт'),'blocks');
 assert.equal(gameFamily('Minecraft строительство блоков'),'blocks');
 assert.equal(world,blockSandboxHTML('Майнкрафт'));
 assert.ok(normalizeGameHTML(world));
 assert.match(world,/id="world"/);
 assert.match(world,/id="mine"/);
 assert.match(world,/id="place"/);
 assert.match(world,/function interact/);
 assert.match(world,/function render/);
 new vm.Script(world.split('<script>')[1].split('</script>')[0]);
 for(const family of ['snake','target','catch']){
   const game=await fallbackGameHTML(family==='snake'?'Змейка':family==='target'?'Мишени на реакцию':'Лови звезды');
   assert.ok(normalizeGameHTML(game),'Invalid mini game: '+family);
   assert.equal(game,miniGameHTML(family==='snake'?'Змейка':family==='target'?'Мишени на реакцию':'Лови звезды',family));
   assert.match(game,/id="board"/);
   assert.doesNotMatch(game,/id="ai-workspace"|GAME STUDIO|id="nxquiz"/);
   new vm.Script(game.split('<script>')[1].split('</script>')[0]);
 }
 for(const game of [world,fallback,arcadeGameHTML('Гонки','racing')]){
   assert.doesNotMatch(game,/id="ai-workspace"|id="classic-workspace"|(?:NEXORA|NEXORA) GAME STUDIO|id="nxquiz"/,
     'An actual game must never embed the Game Studio inside its own preview');
 }
 assert.match(gameEngine,/activeGameGenerations/);
 assert.doesNotMatch(gameEngine,/if\(!authenticated\)return send\(res,401/);
});
test('Public game maker returns a clear provider error without silently substituting a template',async()=>{
 const port=24000+process.pid%15000;
 const child=spawn(process.execPath,[join(root,'server.js')],{
  env:{...process.env,NEXORA_REQUIRE_ACCOUNT:'0',PORT:String(port),NEXORA_CHAT_INTERNAL_TOKEN:'',SESSION_SECRET:'',OPENROUTER_API_KEY:'',GROQ_API_KEY:'',NODE_ENV:'test'},stdio:'ignore'
 });
 try{
  let ready=false;
  for(let i=0;i<40;i++){
   try{const r=await fetch('http://127.0.0.1:'+port+'/health');if(r.ok){ready=true;break;}}catch{}
   await new Promise(resolve=>setTimeout(resolve,130));
  }
  assert.ok(ready);
  const base='http://127.0.0.1:'+port;
  const page=await fetch(base+'/game');
  assert.equal(page.status,200);
  const client=await fetch(base+'/game-builder.js');
  assert.equal(client.status,200);
  const request=(path,data)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const generated=await request('/api/game/code',{idea:'Змейка космос'});
  assert.equal(generated.status,503);
  const body=await generated.json();
  assert.equal(body.ok,false);
  assert.equal(body.error,'generation_unavailable');
  assert.match(body.message,/ИИ|генераци/);
  assert.equal(body.html,undefined);
  const {fallbackGameHTML}=await import('../game-code.js');
  const separateClassic=await fallbackGameHTML('Змейка космос');
  const preview=await request('/api/game/preview',{html:separateClassic});
  assert.equal(preview.status,200);
  const p=await preview.json();
  assert.ok(p.url.startsWith('/game/preview/'));
  const frame=await fetch(base+p.url);
  assert.equal(frame.status,200);
  assert.match(frame.headers.get('content-security-policy')||'',/script-src 'unsafe-inline'/);
  assert.match(frame.headers.get('content-security-policy')||'',/sandbox allow-scripts/);
  assert.match(frame.headers.get('content-security-policy')||'',/connect-src 'none'/);
  const iframeHtml=await frame.text();
  assert.match(iframeHtml,/nexora-game-control/);
  assert.match(iframeHtml,/const cfg=/);
  const blocked=await request('/api/game/preview',{html:'<html>not a game</html>'});
  assert.equal(blocked.status,400);
  const invalid=await request('/api/game/code',{idea:'A'});
  assert.equal(invalid.status,400);
 }finally{child.kill();}
});


test('Unauthenticated players can create an original game through the protected AI gateway',async()=>{
 const {createServer}=await import('node:http');
 const secret='m'.repeat(48);
 const resultHtml='<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>AI Game</title><style>canvas{display:block;width:100%;background:black}body{margin:0}</style></head><body><canvas width="720" height="420"></canvas><script>const canvas=document.querySelector("canvas");const context=canvas.getContext("2d");let t=0;document.addEventListener("keydown",event=>{t+=event.key==="ArrowLeft"?1:2});function loop(){t++;context.fillRect(t%720,0,10,10);requestAnimationFrame(loop)}loop();</script></body></html>';
 const longDesign={...JSON.parse(designFixture),visual:'Визуальный стиль '.repeat(30),mechanics:'Прыжки и сбор монет '.repeat(35),controls:'Клавиши и сенсорные жесты '.repeat(18),progression:'Раунды и препятствия '.repeat(20),technical:'Сцена и коллизии '.repeat(35),checks:'Проверить перезапуск после победы, SEEN_LAST_FIELD'};
 assert.ok(JSON.stringify(longDesign).length>2350);
 let calls=0;
 const mock=createServer(async(req,res)=>{
  calls++;
  assert.equal(req.url,'/api/nexora-game/internal');
  assert.equal(req.headers['x-nexora-chat-token'],secret);
  const parts=[];for await(const chunk of req)parts.push(chunk);
  const input=JSON.parse(Buffer.concat(parts).toString('utf8'));
  assert.equal(input.model,'auto');
  if(input.messages[0].content.includes('NEXORA_GAME_DESIGN')){res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({answer:JSON.stringify(longDesign),provider:'Alice AI LLM'}));}
  if(input.messages[0].content.includes('NEXORA_GAME_REVIEW')){res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({answer:'{"ok":true,"issues":[]}',provider:'Alice AI LLM'}));}
  assert.ok(input.messages.every(m=>m.content.length<=2400));
  const merged=input.messages.map(m=>m.content).join('');
  assert.match(merged,/ОПИСАНИЕ ИГРЫ: Платформер с монетами/);
  assert.match(merged,/SEEN_LAST_FIELD/);
  const design=JSON.parse(merged.slice(merged.indexOf('{"main":')));
  assert.equal(design.main.checks,longDesign.checks);
  assert.equal(design.main.technical,longDesign.technical.trim());
  assert.match(input.messages[0].content,/любому названию или описанию/i);
  assert.match(input.messages[0].content,/именно запрошенную механику/);
  assert.match(input.messages[0].content,/не готовый шаблон/i);
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({ok:true,answer:resultHtml,provider:'Alice AI LLM'}));
 });
 await new Promise(resolve=>mock.listen(0,'127.0.0.1',resolve));
 const port=22500+process.pid%17000;
 const child=spawn(process.execPath,[join(root,'server.js')],{
  env:{...process.env,NEXORA_REQUIRE_ACCOUNT:'0',PORT:String(port),NODE_ENV:'test',SESSION_SECRET:'',
   OPENROUTER_API_KEY:'',GROQ_API_KEY:'',NEXORA_CHAT_INTERNAL_TOKEN:secret,
   PROJECT_GENERATOR_URL:'http://127.0.0.1:'+mock.address().port},
  stdio:'ignore'
 });
 try{
  let ready=false;
  for(let i=0;i<40;i++){
   try{const r=await fetch('http://127.0.0.1:'+port+'/health');if(r.ok){ready=true;break;}}catch{}
   await new Promise(resolve=>setTimeout(resolve,130));
  }
  assert.ok(ready);
  const response=await fetch('http://127.0.0.1:'+port+'/api/game/code',{
   method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({idea:'Платформер с монетами'})
  });
  assert.equal(response.status,200);
  const game=await response.json();
  assert.equal(game.source,'ai');
  assert.equal(game.levelCount,10);
  assert.equal(game.provider,'Alice AI LLM');
  assert.equal(game.html,resultHtml);
  assert.equal(game.review.status,'passed');
  assert.equal(calls,3);
 }finally{child.kill();await new Promise(resolve=>mock.close(resolve));}
});


test('Game Studio requests AI for arbitrary names and custom mechanics, never secretly returning catch or Minecraft',async()=>{
 const {gameCodePrompt}=await import('../game-code.js');
 for(const idea of [
  'Космическая ферма, где выращивают инопланетные растения и торгуют ресурсами',
  'Ритм-игра, где надо попадать по разноцветным нотам под такт',
  'Шахматы с необычными правилами и победой через захват кристаллов',
  'Пазл с переворачиванием гравитации и лабиринтом',
  'Майнкрафт',
  'Выдуманная игра «Фруктовый лифт» — управляй лифтом и спасай пассажиров'
 ]){
  const prompt=gameCodePrompt(idea);
  assert.ok(prompt.includes(idea),'The actual prompt must include the entire arbitrary idea');
  assert.match(prompt,/не привязывайся к готовым категориям NEXORA/i);
  assert.match(prompt,/HTML|JavaScript/);
  assert.doesNotMatch(prompt,/Тип: (?:snake|catch|target)/i);
 }
 const page=await readFile(join(root,'public/game.html'),'utf8');
 const frontend=await readFile(join(root,'public/game-builder.js'),'utf8');
 const backend=await readFile(join(root,'game-code.js'),'utf8');
 assert.match(page,/что делает игрок, как реагирует мир и как победить/i);
 assert.match(page,/<button id="ai-build"[^>]*>Создать игру с ИИ<\/button>/);
 assert.doesNotMatch(page,/id="ai-login-required"/);
 assert.doesNotMatch(page,/href="\/auth\/start"/);
 assert.match(page,/Без входа в аккаунт/);
 assert.match(frontend,/data\.source!=="ai"/);
 assert.match(frontend,/nexora-game-idea-draft-v1/);
 assert.doesNotMatch(frontend,/login_required|response\.status===401/);
 assert.doesNotMatch(backend,/if\(!authenticated\)return send\(res,401/);
 assert.match(backend,/activeGameGenerations/);
 assert.match(backend,/used\.filter\(t=>now-t<60000\)\.length>=3/);
 assert.match(await readFile(join(root,'game-review.js'),'utf8'),/\/api\/nexora-game\/internal/);
 assert.doesNotMatch(backend,/Promise\.any\(alternatives\)/);
 const route=backend.split('export async function makeCodeGame(')[1].split('export async function prepareGamePreview(')[0];
 assert.doesNotMatch(route,/fallbackGameHTML|arcadeGameHTML|miniGameHTML|blockSandboxHTML/);
});


test('Anonymous Game Studio generates playable HTML directly with the existing Groq server key',async()=>{
 const {createServer}=await import('node:http');
 const {makeCodeGame}=await import('../game-code.js');
 const previousGroq=process.env.GROQ_API_KEY,previousRouter=process.env.OPENROUTER_API_KEY;
 process.env.GROQ_API_KEY='local-test-groq-key';
 delete process.env.OPENROUTER_API_KEY;
 let calls=0;
 const game='<!doctype html><html><head><meta charset="utf-8"><style>canvas{width:100%;background:black}body{margin:0;color:white}</style></head><body><h1>Симулятор фермы</h1><canvas width="720" height="420"></canvas><script>const c=document.querySelector("canvas"),x=c.getContext("2d");let n=0;document.addEventListener("keydown",event=>{n+=event.key==="ArrowLeft"?1:2});function animate(){n++;x.fillStyle="white";x.fillRect(n%700,30,20,20);requestAnimationFrame(animate)}animate();</script></body></html>';
 const mockFetch=async(url,options)=>{
  calls++;
  assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(options.headers.Authorization,'Bearer local-test-groq-key');
  assert.match(options.body,/ферма с роботами/);
  return new Response(JSON.stringify({choices:[{message:{content:game}}]}),{status:200,headers:{'Content-Type':'application/json'}});
 };
 const server=createServer((req,res)=>{void makeCodeGame(req,res,{fetchImpl:reviewAware(mockFetch)});});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const response=await fetch('http://127.0.0.1:'+server.address().port,{
   method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({idea:'Космическая ферма с роботами'})
  });
  assert.equal(response.status,200);
  const result=await response.json();
  assert.equal(result.source,'ai');
  assert.equal(result.provider,'Groq');
  assert.equal(result.html,game);
  assert.equal(calls,1);
 }finally{
  await new Promise(resolve=>server.close(resolve));
  if(previousGroq===undefined)delete process.env.GROQ_API_KEY;else process.env.GROQ_API_KEY=previousGroq;
  if(previousRouter===undefined)delete process.env.OPENROUTER_API_KEY;else process.env.OPENROUTER_API_KEY=previousRouter;
 }
});


test('creation screen animates HTML code into a 3D scene without fake progress and supports reduced motion',async()=>{
 const html=await readFile(join(root,'public/game.html'),'utf8');
 const frontend=await readFile(join(root,'public/game-builder.js'),'utf8');
 for(const token of ['id="ai-loading"','ai-code-editor','ai-voxel','ai-cube-front','ai-cube-back','ai-build-indicator','ai-code-text','@keyframes ai-spin','@keyframes ai-type','prefers-reduced-motion:reduce']){
  assert.ok(html.includes(token),'Missing creation animation: '+token);
 }
 for(const mode of ['auto','2d','3d'])assert.ok(html.includes('data-game-dimension="'+mode+'"'));
 assert.match(html,/data-ai-dimension="3d"/);
 assert.match(frontend,/function setLoader/);
 assert.match(frontend,/setLoader\(true\)/);
 assert.match(frontend,/setLoader\(false\)/);
 assert.match(frontend,/JSON\.stringify\(\{idea:description,dimension:pending\.dimension,requestId:pending\.id\}\)/);
 assert.match(frontend,/localStorage\.getItem\(MODE_KEY\)/);
 assert.match(frontend,/nexora-game-look|3D WebGL-игру/);
 assert.doesNotMatch(frontend,/progress\s*=\s*100|setInterval\(.*progress/i);
 new vm.Script(frontend);
});
test('3D prompts require actual WebGL and all generated games receive touch/keyboard controls',async()=>{
 const {gameCodePrompt,inferGameDimension,isWebGLGame,normalizeGameHTML,sandboxGameHTML}=await import('../game-code.js');
 assert.equal(inferGameDimension('Сделай 3D лабиринт'),'3d');
 assert.equal(inferGameDimension('Сделай 3Д лабиринт'),'3d');
 assert.equal(inferGameDimension('Вид от первого лица, поворот камеры'),'3d');
 assert.equal(inferGameDimension('Трёхмерный мир с кубами'),'3d');
 assert.equal(inferGameDimension('Ритм-игра'),'auto');
 assert.equal(inferGameDimension('Трёхмерный мир','2d'),'2d');
 const forced=gameCodePrompt('Трёхмерные гонки с камерой',{dimension:'3d'});
 const auto=gameCodePrompt('3D шутер на арене');
 const flat=gameCodePrompt('2D ритм-игра',{dimension:'2d'});
 assert.match(forced,/ОБЯЗАТЕЛЬНО.*WebGL/);
 assert.match(forced,/матриц|перспектив/);
 assert.match(forced,/nexora-game-look/);
 assert.match(auto,/настоящий 3D на WebGL/);
 assert.match(flat,/2D-игру/);
 assert.match(flat,/2D ритм-игра/);
 const webgl='<!doctype html><html><head><meta charset="utf-8"><title>3D</title></head><body><canvas width="720" height="420" style="width:100%"></canvas><script>const c=document.querySelector("canvas");const gl=c.getContext("webgl",{antialias:true});let x=0;document.addEventListener("keydown",e=>{if(e.key==="ArrowLeft")x-=1});document.addEventListener("nexora-game-look",e=>{x+=e.detail.dx});function loop(){if(gl){gl.clearColor(0,0,0.5,1);gl.clear(gl.COLOR_BUFFER_BIT)}requestAnimationFrame(loop)}loop();</script></body></html>';
 assert.equal(isWebGLGame(webgl),true);
 assert.equal(isWebGLGame(webgl.replace('"webgl"','"2d"')),false);
 assert.ok(normalizeGameHTML(webgl));
 const html=sandboxGameHTML(webgl);
 assert.match(html,/nexora-game-look/);
 assert.match(html,/touchstart/);
 assert.match(html,/touchmove/);
 assert.match(html,/touchend/);
 assert.match(html,/nexora-game-control/);
 assert.match(html,/nexora-game-error/);
 assert.match(html,/webglcontextcreationerror/);
 assert.match(html,/connect-src 'none'/);
 const adapter=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
 assert.ok(adapter);
 new vm.Script(adapter);
});
test('anonymous 3D game request forwards dimension and returns WebGL rather than a 2D fallback',async()=>{
 const {createServer}=await import('node:http');
 const {makeCodeGame}=await import('../game-code.js');
 const priorGroq=process.env.GROQ_API_KEY,priorRouter=process.env.OPENROUTER_API_KEY;
 process.env.GROQ_API_KEY='3d-test-token';delete process.env.OPENROUTER_API_KEY;
 const output='<!doctype html><html><head><meta charset="utf-8"><title>3D</title></head><body><canvas width="720" height="420" style="width:100%"></canvas><script>const c=document.querySelector("canvas");const gl=c.getContext("webgl",{antialias:true});const keys=new Set();document.addEventListener("keydown",e=>keys.add(e.key));document.addEventListener("keyup",e=>keys.delete(e.key));document.addEventListener("nexora-game-look",e=>{window.lookDX=e.detail.dx});function run(){if(gl){gl.clearColor(0.1,0.2,0.4,1);gl.clear(gl.COLOR_BUFFER_BIT)}requestAnimationFrame(run)}run();</script></body></html>';
 let prompt='';
 const mock=async(url,options)=>{
  assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
  const payload=JSON.parse(options.body);
  prompt=payload.messages[1].content;
  return new Response(JSON.stringify({choices:[{message:{content:output}}]}),{status:200});
 };
 const server=createServer((req,res)=>void makeCodeGame(req,res,{fetchImpl:reviewAware(mock)}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const response=await fetch('http://127.0.0.1:'+server.address().port,{
   method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({idea:'3D лабиринт с ловушками',dimension:'3d'})
  });
  assert.equal(response.status,200);
  const data=await response.json();
  assert.equal(data.dimension,'3d');
  assert.equal(data.source,'ai');
  assert.equal(data.provider,'Groq');
  assert.equal(data.html,output);
  assert.match(prompt,/ОБЯЗАТЕЛЬНО.*WebGL/);
  assert.match(prompt,/3D лабиринт с ловушками/);
 }finally{
  await new Promise(resolve=>server.close(resolve));
  if(priorGroq===undefined)delete process.env.GROQ_API_KEY;else process.env.GROQ_API_KEY=priorGroq;
  if(priorRouter===undefined)delete process.env.OPENROUTER_API_KEY;else process.env.OPENROUTER_API_KEY=priorRouter;
 }
});


test('public Game Studio prioritizes the dedicated free coding model over random OpenRouter routing',async()=>{
 const {createServer}=await import('node:http');
 const {makeCodeGame,gameTextProviders}=await import('../game-code.js');
 const priorRouter=process.env.OPENROUTER_API_KEY,priorGroq=process.env.GROQ_API_KEY;
 const priorGameModel=process.env.GAME_OPENROUTER_MODEL;
 process.env.OPENROUTER_API_KEY='testing-only-openrouter-key';delete process.env.GROQ_API_KEY;
 delete process.env.GAME_OPENROUTER_MODEL;
 let observed=null;
 const html='<!doctype html><html><head><meta charset="utf-8"><title>Mini game</title></head><body><canvas width="720" height="420"></canvas><script>const canvas=document.querySelector("canvas"),ctx=canvas.getContext("2d");let x=20;document.addEventListener("keydown",e=>{if(e.key==="ArrowRight")x+=10});function frame(){ctx.fillStyle="#fff";ctx.fillRect(x,20,20,20);requestAnimationFrame(frame)}frame();</script></body></html>';
 const mock=async(url,options)=>{
  observed=JSON.parse(options.body);
  assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(options.headers.Authorization,'Bearer testing-only-openrouter-key');
  return new Response(JSON.stringify({choices:[{message:{content:html}}]}),{status:200,headers:{'Content-Type':'application/json'}});
 };
 const server=createServer((req,res)=>void makeCodeGame(req,res,{fetchImpl:reviewAware(mock)}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const response=await fetch('http://127.0.0.1:'+server.address().port,{
   method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({idea:'Игра про мяч и лабиринт'})
  });
  assert.equal(response.status,200);
  const data=await response.json();
  assert.equal(data.ok,true);
  assert.equal(data.source,'ai');
  assert.equal(data.provider,'OpenRouter Code');
  assert.equal(data.html,html);
  assert.equal(observed.model,'recursive/flint-v1.1:free');
  assert.equal(observed.messages[0].role,'system');
  assert.match(observed.messages[1].content,/ЗАПРОС ПОЛЬЗОВАТЕЛЯ: Игра про мяч и лабиринт/);
  process.env.GAME_OPENROUTER_MODEL='recursive/flint-v1.0:free';
  assert.equal(gameTextProviders().find(p=>p.name==='OpenRouter Code').model,'recursive/flint-v1.1:free');
  process.env.GAME_OPENROUTER_MODEL='example/explicit-model';
  assert.equal(gameTextProviders().find(p=>p.name==='OpenRouter Code').model,'example/explicit-model');
 }finally{
  await new Promise(resolve=>server.close(resolve));
  if(priorRouter===undefined)delete process.env.OPENROUTER_API_KEY;else process.env.OPENROUTER_API_KEY=priorRouter;
  if(priorGroq===undefined)delete process.env.GROQ_API_KEY;else process.env.GROQ_API_KEY=priorGroq;
  if(priorGameModel===undefined)delete process.env.GAME_OPENROUTER_MODEL;else process.env.GAME_OPENROUTER_MODEL=priorGameModel;
 }
});


test('compact central chat fallback stays within message limit for arbitrary 2D and 3D games',async()=>{
 const {compactGatewayGamePrompt}=await import('../game-code.js');
 const idea='3D мир с кубами, прыжками, строительством и свайпами. '.repeat(11).slice(0,500);
 for(const dim of ['auto','2d','3d']){
  const prompt=compactGatewayGamePrompt(idea,dim);
  assert.ok(prompt.length>200&&prompt.length<=2400,'Chat gateway would reject prompt for '+dim+': '+prompt.length);
  assert.ok(prompt.includes(idea),'The full user description must survive the compact gateway fallback');
  assert.match(prompt,/keydown/);
  assert.match(prompt,/nexora-game-look/);
  if(dim==='3d')assert.match(prompt,/настоящий 3D WebGL/);
 }
});


test('AI document recovery accepts fenced JSON and complete fragments but rejects broken or external scripts',async()=>{
 const {playableGameHTML,isWebGLGame}=await import('../game-code.js');
 const code='const c=document.querySelector("canvas"),x=c.getContext("2d");let n=0;document.addEventListener("keydown",e=>{n++});function frame(){x.fillRect(n++,10,20,20);requestAnimationFrame(frame)}frame();';
 const fragment='<style>canvas{width:100%;background:#222}</style><canvas width="720" height="420"></canvas><script>'+code+'</script>';
 const wrapped=playableGameHTML('Here is the game:\n'+String.fromCharCode(96).repeat(3)+'html\n'+fragment+'\n'+String.fromCharCode(96).repeat(3));
 assert.ok(wrapped);
 assert.match(wrapped,/<html>/);
 assert.match(wrapped,/<\/html>/);
 assert.ok(playableGameHTML(JSON.stringify({html:fragment})));
 assert.ok(playableGameHTML('<!doctype html><html><body>'+fragment));
 assert.equal(playableGameHTML(fragment.replace('</script>','')),null);
 assert.equal(playableGameHTML(fragment.replace('frame();','frame(;')),null);
 assert.equal(playableGameHTML(fragment.replace('<script>','<script src="https://example.com/game.js">')),null);
 assert.equal(isWebGLGame(wrapped),false);
});

test('a rejected primary AI answer uses the other code provider and preserves the requested game',async()=>{
 const {createServer}=await import('node:http');
 const {makeCodeGame}=await import('../game-code.js');
 const names=['GROQ_API_KEY','OPENROUTER_API_KEY','GAME_OPENROUTER_MODEL','GAME_OPENROUTER_FALLBACK_MODEL','NEXORA_CHAT_INTERNAL_TOKEN'];
 const before=Object.fromEntries(names.map(name=>[name,process.env[name]]));
 delete process.env.GROQ_API_KEY;
 delete process.env.NEXORA_CHAT_INTERNAL_TOKEN;
 process.env.OPENROUTER_API_KEY='test-key-only';
 process.env.GAME_OPENROUTER_MODEL='test-primary';
 process.env.GAME_OPENROUTER_FALLBACK_MODEL='test-backup';
 const calls=[];
 const fragment='<style>canvas{width:100%;background:#222}</style><canvas width="720" height="420"></canvas><script>const c=document.querySelector("canvas"),x=c.getContext("2d");let n=0;document.addEventListener("keydown",e=>{n++});function frame(){x.fillRect(n++,10,20,20);requestAnimationFrame(frame)}frame();</script>';
 const mock=async(url,options)=>{
  const input=JSON.parse(options.body);
  calls.push(input.model);
  assert.match(input.messages[1].content,/гонки на Луне/);
  return new Response(JSON.stringify({choices:[{message:{content:input.model==='test-primary'?'not HTML':fragment},finish_reason:'stop'}]}),{status:200});
 };
 const server=createServer((req,res)=>void makeCodeGame(req,res,{fetchImpl:reviewAware(mock)}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const response=await fetch('http://127.0.0.1:'+server.address().port,{method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':'192.0.2.41'},body:JSON.stringify({idea:'гонки на Луне',dimension:'2d'})});
  assert.equal(response.status,200);
  const game=await response.json();
  assert.equal(game.source,'ai');
  assert.equal(game.provider,'OpenRouter backup');
  assert.match(game.html,/<\/html>/);
  assert.deepEqual(calls,['test-primary','test-backup']);
 }finally{
  await new Promise(resolve=>server.close(resolve));
  for(const name of names){if(before[name]===undefined)delete process.env[name];else process.env[name]=before[name];}
 }
});


test('Gemini is the primary provider and reads native content parts without exposing reasoning',async()=>{
 const {createServer}=await import('node:http');
 const {makeCodeGame}=await import('../game-code.js');
 const names=['GEMINI_API_KEY','GAME_GEMINI_MODEL','OPENROUTER_API_KEY'];
 const before=Object.fromEntries(names.map(name=>[name,process.env[name]]));
 process.env.GEMINI_API_KEY='test-gemini-key';
 process.env.GAME_GEMINI_MODEL='gemini-3.8-flash';
 process.env.OPENROUTER_API_KEY='test-reserve-key';
 const html='<!doctype html><html><head><meta charset="utf-8"><title>3D</title></head><body><canvas width="720" height="420"></canvas><script>const c=document.querySelector("canvas"),gl=c.getContext("webgl");let n=0;document.addEventListener("keydown",e=>{n++});function frame(){gl.clearColor(n%2,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);requestAnimationFrame(frame)}frame();</script></body></html>';
 let calls=0;
 const mock=async(url,options)=>{
  calls++;
  assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
  assert.equal(options.headers['x-goog-api-key'],'test-gemini-key');
  assert.equal(JSON.parse(options.body).generationConfig.thinkingConfig.thinkingLevel,'HIGH');
  assert.match(JSON.parse(options.body).contents[0].parts[0].text,/3D гонки/);
  return new Response(JSON.stringify({candidates:[{content:{parts:[{thought:true,text:'internal'},{text:html}]},finishReason:'STOP'}]}),{status:200});
 };
 const server=createServer((req,res)=>void makeCodeGame(req,res,{fetchImpl:reviewAware(mock)}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const response=await fetch('http://127.0.0.1:'+server.address().port,{method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':'192.0.2.42'},body:JSON.stringify({idea:'3D гонки',dimension:'3d'})});
  assert.equal(response.status,200);
  const game=await response.json();
  assert.equal(game.provider,'Gemini');
  assert.equal(game.dimension,'3d');
  assert.equal(game.html,html);
  assert.equal(calls,1);
 }finally{
  await new Promise(resolve=>server.close(resolve));
  for(const name of names){if(before[name]===undefined)delete process.env[name];else process.env[name]=before[name];}
 }
});


test('long game generation returns a job immediately and polling retrieves real AI code',async()=>{
 const {createServer}=await import('node:http');
 const {makeCodeGame}=await import('../game-code.js');
 const names=['GEMINI_API_KEY','GAME_GEMINI_MODEL','OPENROUTER_API_KEY'];
 const before=Object.fromEntries(names.map(name=>[name,process.env[name]]));
 process.env.GEMINI_API_KEY='test-job-key';
 process.env.GAME_GEMINI_MODEL='gemini-3.8-flash';
 const html='<!doctype html><html><head><meta charset="utf-8"><title>Game</title></head><body><canvas width="720" height="420"></canvas><script>const c=document.querySelector("canvas"),x=c.getContext("2d");let n=0;document.addEventListener("keydown",e=>{n++});function frame(){x.fillRect(n++,10,20,20);requestAnimationFrame(frame)}frame();</script></body></html>';
 let finish;
 const gate=new Promise(resolve=>{finish=resolve;});
 let calls=0;
 const mock=async(url,options)=>{
  calls++;
  await gate;
  return new Response(JSON.stringify({candidates:[{content:{parts:[{text:html}]},finishReason:'STOP'}]}),{status:200});
 };
 const server=createServer((req,res)=>void makeCodeGame(req,res,{fetchImpl:reviewAware(mock)}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const post=(body,asyncMode=false)=>fetch('http://127.0.0.1:'+server.address().port,{method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':'192.0.2.43',...(asyncMode?{'X-NEXORA-Async':'1'}:{})},body:JSON.stringify(body)});
 try{
  const requestId='abc12345-1234-4abc-8abc-123456789abc';
  const started=await post({idea:'Платформер на Луне',dimension:'2d',requestId},true);
  assert.equal(started.status,202);
  const job=await started.json();
  assert.equal(job.pending,true);
  assert.equal(job.jobId,requestId);
  const duplicate=await post({idea:'Платформер на Луне',dimension:'2d',requestId},true);
  assert.equal(duplicate.status,202);assert.equal((await duplicate.json()).jobId,requestId);
  assert.equal((await post({jobId:job.jobId})).status,202);
  const missing=await post({jobId:'00000000-0000-4000-8000-000000000000'});
  assert.equal(missing.status,404);
  assert.equal((await missing.json()).error,'job_missing');
  // Simulate leaving the site: no client polls while the model finishes.
  finish();
  await new Promise(resolve=>setTimeout(resolve,50));
  let result;
  for(let i=0;i<20;i++){
   result=await post({jobId:job.jobId});
   if(result.status!==202)break;
   await new Promise(resolve=>setTimeout(resolve,15));
  }
  assert.equal(result.status,200);
  const game=await result.json();
  assert.equal(game.provider,'Gemini');
  assert.equal(game.html,html);
  const recovered=await post({idea:'Платформер на Луне',dimension:'2d',requestId},true);
  assert.equal(recovered.status,200);assert.equal((await recovered.json()).html,html);
  assert.equal(calls,1);
 }finally{
  finish();
  await new Promise(resolve=>server.close(resolve));
  for(const name of names){if(before[name]===undefined)delete process.env[name];else process.env[name]=before[name];}
 }
});


test('DeepSeek Flash generates game HTML using the official endpoint and a server-only test credential',async()=>{
 const {createServer}=await import('node:http');
 const {makeCodeGame}=await import('../game-code.js');
 const names=['DEEPSEEK_API_KEY','GAME_DEEPSEEK_MODEL'];
 const before=Object.fromEntries(names.map(name=>[name,process.env[name]]));
 process.env.DEEPSEEK_API_KEY='test-deepseek-key';
 const html='<!doctype html><html><head><meta charset="utf-8"><title>Game</title></head><body><canvas width="720" height="420"></canvas><script>const c=document.querySelector("canvas"),x=c.getContext("2d");let n=0;document.addEventListener("keydown",e=>{n++});function frame(){x.fillRect(n++,10,20,20);requestAnimationFrame(frame)}frame();</script></body></html>';
 let calls=0;
 const mock=async(url,options)=>{
  calls++;
  assert.equal(url,'https://api.deepseek.com/chat/completions');
  assert.equal(options.headers.Authorization,'Bearer test-deepseek-key');
  const body=JSON.parse(options.body);
  assert.equal(body.model,'deepseek-flash');
  assert.deepEqual(body.thinking,{type:'enabled'});assert.equal(body.reasoning_effort,'high');assert.equal(body.max_tokens,32768);
  assert.match(body.messages[1].content,/Гонки с препятствиями/);
  return new Response(JSON.stringify({choices:[{message:{content:html},finish_reason:'stop'}]}),{status:200});
 };
 const server=createServer((req,res)=>void makeCodeGame(req,res,{fetchImpl:reviewAware(mock)}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const response=await fetch('http://127.0.0.1:'+server.address().port,{method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':'192.0.2.44'},body:JSON.stringify({idea:'Гонки с препятствиями',dimension:'2d'})});
  assert.equal(response.status,200);
  const result=await response.json();
  assert.equal(result.provider,'DeepSeek');
  assert.equal(result.source,'ai');
  assert.equal(result.html,html);
  assert.equal(calls,1);
 }finally{
  await new Promise(resolve=>server.close(resolve));
  for(const name of names){if(before[name]===undefined)delete process.env[name];else process.env[name]=before[name];}
 }
});

test('Gemini transient 503 is retried once with full 3D prompt',async()=>{
 const {createServer}=await import('node:http');
 const {makeCodeGame,gameProviderRetryable}=await import('../game-code.js');
 assert.equal(gameProviderRetryable(503),true);
 assert.equal(gameProviderRetryable(401),false);
 const keys=['DEEPSEEK_API_KEY','GEMINI_API_KEY','GAME_GEMINI_MODEL','GAME_GEMINI_FALLBACK_MODEL','GROQ_API_KEY','OPENROUTER_API_KEY','NEXORA_CHAT_INTERNAL_TOKEN'];
 const prior=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 for(const k of keys)delete process.env[k];
 process.env.GEMINI_API_KEY='test-gemini-only';
 process.env.GAME_GEMINI_MODEL='test-model';
 process.env.GAME_GEMINI_FALLBACK_MODEL='test-model';
 let calls=0;
 const html='<!doctype html><html><head><meta charset="utf-8"><title>3D</title></head><body><canvas width="720" height="420"></canvas><script>const c=document.querySelector("canvas"),gl=c.getContext("webgl");let n=0;document.addEventListener("keydown",e=>{n++});function frame(){gl.clearColor(n%2,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);requestAnimationFrame(frame)}frame();</script></body></html>';
 const mock=async(url,options)=>{calls++;assert.match(JSON.parse(options.body).contents[0].parts[0].text,/ОБЯЗАТЕЛЬНО.*WebGL/);return calls===1?new Response('{}',{status:503}):new Response(JSON.stringify({candidates:[{content:{parts:[{text:html}]}}]}),{status:200});};
 const server=createServer((req,res)=>void makeCodeGame(req,res,{fetchImpl:reviewAware(mock)}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
 const res=await fetch('http://127.0.0.1:'+server.address().port,{method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':'192.0.2.55'},body:JSON.stringify({idea:'3D гонки',dimension:'3d'})});
 assert.equal(res.status,200);assert.equal((await res.json()).provider,'Gemini');assert.equal(calls,2);
 }finally{await new Promise(resolve=>server.close(resolve));for(const k of keys){if(prior[k]===undefined)delete process.env[k];else process.env[k]=prior[k];}}
});

test('live game stream reports actual source and excludes model thoughts',async()=>{
 const {readGameStream}=await import('../game-code.js');
 const chunks=[
 {candidates:[{content:{parts:[{thought:true,text:'private reasoning'}]}}]},
 {candidates:[{content:{parts:[{text:'<!doctype html><html>'}]}}]},
 {candidates:[{content:{parts:[{text:'<body>Car</body></html>'}]},finishReason:'STOP'}]}
 ];
 const wire=chunks.map(x=>'data: '+JSON.stringify(x)+'\n\n').join('');
 const source=[];const encoder=new TextEncoder();
 const stream=new ReadableStream({start(c){c.enqueue(encoder.encode(wire.slice(0,47)));c.enqueue(encoder.encode(wire.slice(47)));c.close();}});
 const result=await readGameStream(new Response(stream),true,s=>source.push(s));
 assert.equal(source.length,2);
 assert.equal(source[0],'<!doctype html><html>');
 assert.equal(result.answer,'<!doctype html><html><body>Car</body></html>');
 assert.equal(result.finish,'STOP');
 assert.ok(!result.answer.includes('private reasoning'));
});
test('OpenAI style stream uses content deltas, not reasoning deltas',async()=>{
 const {readGameStream}=await import('../game-code.js');
 const rows=[{choices:[{delta:{reasoning_content:'ignore'}}]},{choices:[{delta:{content:'<html>'}}]},{choices:[{delta:{content:'</html>'},finish_reason:'stop'}]},{usage:{total_tokens:4},choices:[]}];
 const result=await readGameStream(new Response(rows.map(x=>'data: '+JSON.stringify(x)+'\n\n').join('')+'data: [DONE]\n\n'),false);
 assert.equal(result.answer,'<html></html>');assert.equal(result.finish,'stop');assert.equal(result.usage.total_tokens,4);
});

test('QA blocks failed verdicts and reviews repaired source again',async()=>{
 const {parseGameVerdict,reviewAndRepairGame}=await import('../game-review.js');
 assert.equal(parseGameVerdict('PASS'),null);
 assert.equal(parseGameVerdict('{"ok":true,"issues":["bug"]}'),null);
 assert.equal(parseGameVerdict('{"ok":true,"issues":[],"quality":8}').quality,8);
 assert.equal(parseGameVerdict('{"ok":true,"issues":[],"quality":100}').quality,undefined);
 let rounds=0,repairs=0;
 const opts={result:{html:'original',provider:'A'},idea:'game',dimension:'2d',providers:[],validate:html=>html==='fixed',repair:async()=>{repairs++;return {html:'fixed',provider:'A'}},verdictImpl:async({html})=>{rounds++;return html==='original'?{ok:false,issues:['missing restart'],reviewer:'B'}:{ok:true,issues:[],reviewer:'B'}}};
 const result=await reviewAndRepairGame(opts);
 assert.equal(result.html,'fixed');assert.equal(result.review.repaired,true);assert.equal(rounds,2);assert.equal(repairs,1);
 const draft=await reviewAndRepairGame({...opts,verdictImpl:async()=>({ok:false,issues:['bug'],reviewer:'B'})});assert.equal(draft.review.status,'needs_review');
 await assert.rejects(reviewAndRepairGame({...opts,verdictImpl:async()=>{throw Error('review offline')}}),/review offline/);
 const offline=await reviewAndRepairGame({...opts,validate:()=>true,verdictImpl:async()=>{throw Error('review offline')}});assert.equal(offline.review.status,'needs_review');
});
test('game launch and close controls stay outside sandbox; runtime errors block ready state',async()=>{
 const html=await readFile(join(root,'public/game.html'),'utf8'),js=await readFile(join(root,'public/game-builder.js'),'utf8');
 assert.match(html,/id="ai-open-game"/);assert.match(html,/id="ai-close-game"[^>]*aria-label="Закрыть игру/);
 assert.doesNotMatch(html,/id="ai-frame"[^>]*allow="fullscreen"/);
 assert.match(js,/\["passed","needs_review"\]\.includes\(data\.review\?\.status\)/);assert.match(html,/id="my-games-list"/);assert.match(js,/nexora-my-games-v1/);
 assert.match(js,/nexora-game-ready/);assert.match(js,/probe\.src=data\.url\+"#nx-check"/);
 assert.match(js,/frame\.src="about:blank"/);new vm.Script(js);
});

test('runtime repair is bound to a preview and sandbox retains opaque origin',async()=>{const {sandboxGameHTML}=await import('../game-code.js');const source='<!doctype html><html><head><title>Test</title></head><body><canvas></canvas><script>'+ 'let n=0;document.addEventListener("keydown",()=>n++);requestAnimationFrame(()=>document.body.dataset.n=n);'.repeat(2)+'</script></body></html>';const html=sandboxGameHTML(source);assert.match(html,/Object.defineProperty\(window,name/);assert.match(html,/connect-src 'none'/);const js=await readFile(join(root,'public/game-builder.js'),'utf8');assert.match(js,/\/api\/game\/repair/);new vm.Script(js);});

test('sandbox visual QA samples frames after gameplay starts',async()=>{const {sandboxGameHTML}=await import('../game-code.js');const html=await fallbackForVisual();const out=sandboxGameHTML(html);assert.match(out,/qaVisualVerdict/);assert.match(out,/readPixels/);assert.match(out,/start\.click\(\)/);assert.match(out,/5800/);});
async function fallbackForVisual(){const {fallbackGameHTML}=await import('../game-code.js');return fallbackGameHTML('Гонки');}


test('Game Studio always prioritizes DeepSeek and Gemini above Alice',async()=>{
 const {prioritizeGameProviders}=await import('../game-review.js');
 const {gameTextProviders}=await import('../game-code.js');
 const providers=[{name:'Alice AI LLM',type:'alice-proxy'},{name:'Groq'},{name:'Gemini',kind:'gemini'},{name:'DeepSeek',kind:'deepseek'}];
 assert.deepEqual(prioritizeGameProviders(providers).map(p=>p.name),['DeepSeek','Gemini','Groq','Alice AI LLM']);
 assert.deepEqual(prioritizeGameProviders(providers,'DeepSeek').map(p=>p.name),['Gemini','DeepSeek','Groq','Alice AI LLM']);
 const keys=['DEEPSEEK_API_KEY','GEMINI_API_KEY','GAME_GEMINI_MODEL','GAME_GEMINI_FALLBACK_MODEL'];
 const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 try{
  process.env.DEEPSEEK_API_KEY='test';process.env.GEMINI_API_KEY='test';
  process.env.GAME_GEMINI_MODEL='test-model';process.env.GAME_GEMINI_FALLBACK_MODEL='test-model';
  assert.deepEqual(gameTextProviders().filter(p=>p.kind).map(p=>p.name),['DeepSeek','Gemini']);
 }finally{for(const k of keys){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];}}
});


test('browser persists a job before starting and resumes it after reopening',async()=>{
 const source=await readFile(join(root,'public/game-builder.js'),'utf8');
 assert.match(source,/const PENDING_KEY=/);
 assert.match(source,/savePending\(pending\)[\s\S]*requestId:pending\.id/);
 assert.match(source,/keepalive:true/);
 assert.match(source,/if\(readPending\(\)\)void createGame\(\)/);
 assert.match(source,/body:JSON\.stringify\(\{jobId:pending\.id\}\)/);
 assert.match(source,/if\(terminal\)clearPending\(pending\.id\)/);
 new vm.Script(source);
});


test('AI QA cannot approve invalid source or repeatedly review unchanged repairs',async()=>{
 const {reviewAndRepairGame}=await import('../game-review.js');
 const common={result:{html:'original',provider:'A'},idea:'game',dimension:'2d',providers:[],repair:async()=>({html:'original',provider:'A'}),validate:()=>true};
 await assert.rejects(reviewAndRepairGame({...common,validate:()=>false,verdictImpl:async()=>({ok:true,issues:[],reviewer:'B'})}),/локальную проверку/);
 let reviews=0;
 const result=await reviewAndRepairGame({...common,verdictImpl:async()=>{reviews++;return {ok:false,issues:['missing controls'],reviewer:'B'}}});
 assert.equal(reviews,1);assert.equal(result.review.status,'needs_review');
});
test('AI generation rejects bundled games and repairs a missing mechanic against the original brief',async()=>{
 const {createServer}=await import('node:http');
 const {makeCodeGame,fallbackGameHTML}=await import('../game-code.js');
 const oldKey=process.env.GROQ_API_KEY;
 process.env.GROQ_API_KEY='local-test-groq-key';
 const brief='Остров маяков: поворачивай зеркала, чтобы луч открывал мост';
 const bundled=await fallbackGameHTML('Лови звёзды');
 const unrelated='<!doctype html><html><head><title>Остров маяков</title></head><body><canvas width="720" height="420"></canvas><script>const canvas=document.querySelector("canvas"),ctx=canvas.getContext("2d");let x=10;document.addEventListener("keydown",()=>x+=10);function draw(){ctx.fillRect(x,10,20,20);requestAnimationFrame(draw)}draw();</script></body></html>';
 const custom=unrelated.replace('let x=10;document.addEventListener("keydown",()=>x+=10);','let x=0,bridgeOpen=false;function rotateMirror(){x=(x+1)%4;bridgeOpen=x===2;}document.addEventListener("keydown",rotateMirror);').replace('ctx.fillRect(x,10,20,20)','ctx.fillRect(x*10,10,20,20);if(bridgeOpen)ctx.fillRect(50,50,100,20)');
 const mismatch='В описании луч открывает мост, а код только передвигает квадрат';
 let mode='bundled',repairs=0;
 const fetchImpl=async(url,options)=>{
  const prompt=JSON.parse(options.body).messages.map(message=>message.content).join('\n');
  let content;
  if(prompt.includes('NEXORA_GAME_DESIGN')){
   assert.match(prompt,/наблюдаемый признак реализации/);
   content=JSON.stringify({...JSON.parse(designFixture),requirements:[{action:'Повернуть зеркало',outcome:'Луч открывает мост'}]});
  }else if(prompt.includes('NEXORA_GAME_REVIEW')){
   assert.match(prompt,/через состояние игры до наблюдаемого результата/);
   content=JSON.stringify({ok:true,issues:[],mismatches:prompt.includes('rotateMirror')?[]:[mismatch]});
  }else if(prompt.includes('NEXORA_GAME_REPAIR')){
   repairs++;
   assert.ok(prompt.includes(brief));
   assert.ok(prompt.includes(mismatch));
   content=mode==='repair'?custom:unrelated;
  }else{
   assert.ok(prompt.includes(brief));
   assert.match(prompt,/Повернуть зеркало/);
   content=mode==='bundled'?bundled:unrelated;
  }
  return new Response(JSON.stringify({choices:[{message:{content}}]}),{status:200});
 };
 const server=createServer((req,res)=>void makeCodeGame(req,res,{fetchImpl}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const generate=()=>fetch('http://127.0.0.1:'+server.address().port,{
  method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':'192.0.2.178'},
  body:JSON.stringify({idea:brief,dimension:'2d'})
 });
 try{
  const rejected=await generate();
  assert.equal(rejected.status,503);
  assert.equal((await rejected.json()).html,undefined);
  mode='mismatch';
  const wrong=await generate();
  assert.equal(wrong.status,422);
  const error=await wrong.json();
  assert.equal(error.error,'idea_mismatch');assert.equal(error.html,undefined);
  mode='repair';
  const fixed=await generate();
  assert.equal(fixed.status,200);
  const result=await fixed.json();
  assert.equal(result.html,custom);assert.equal(result.source,'ai');
  assert.equal(result.review.repaired,true);assert.equal(result.review.status,'passed');
  assert.deepEqual(result.design.requirements,[{action:'Повернуть зеркало',outcome:'Луч открывает мост'}]);
  assert.equal(repairs,2);
 }finally{
  await new Promise(resolve=>server.close(resolve));
  if(oldKey===undefined)delete process.env.GROQ_API_KEY;else process.env.GROQ_API_KEY=oldKey;
 }
});
test('game instructions request complete gameplay, detailed visuals and stable restart',async()=>{
 const {gameCodePrompt,sandboxGameHTML,fallbackGameHTML}=await import('../game-code.js');
 const prompt=gameCodePrompt('3D гонки с соперниками',{dimension:'3d'});
 assert.match(prompt,/игровой цикл/);assert.match(prompt,/процедурно/);assert.match(prompt,/delta time/);assert.match(prompt,/соперниками/);
 const html=sandboxGameHTML(await fallbackGameHTML('Гонки'));
 assert.match(html,/source:'qa'/);assert.match(html,/nexora-game-look/);
});


test('Game Studio supports dedicated credentials and alternate Gemini environment names',async()=>{
 const {gameTextProviders}=await import('../game-code.js');
 const keys=['GAME_DEEPSEEK_API_KEY','DEEPSEEK_API_KEY','GAME_GEMINI_API_KEY','GEMINI_API_KEY','GOOGLE_API_KEY','GAME_GEMINI_MODEL','GEMINI_MODEL','GAME_GEMINI_FALLBACK_MODEL'];
 const before=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 try{for(const k of keys)delete process.env[k];process.env.DEEPSEEK_API_KEY='shared-test';process.env.GAME_DEEPSEEK_API_KEY='game-test';process.env.GOOGLE_API_KEY='google-test';const p=gameTextProviders();assert.equal(p[0].key,'game-test');assert.equal(p.find(x=>x.kind==='gemini').key,'google-test');assert.equal(p.find(x=>x.kind==='gemini').model,'gemini-3.8-flash');assert.equal(p.filter(x=>x.kind==='gemini').length,2);}finally{for(const k of keys){if(before[k]===undefined)delete process.env[k];else process.env[k]=before[k];}}
});
test('game review reaches healthy Gemini fallback after auth and overload errors',async()=>{
 const {requestGameVerdict}=await import('../game-review.js');
 const providers=[{name:'DeepSeek',kind:'deepseek',url:'https://example.invalid/deepseek',key:'test',model:'deepseek-flash'},{name:'Gemini',kind:'gemini',url:'https://example.invalid/gemini/',key:'test',model:'gemini-3.8-flash'},{name:'Gemini резервный',kind:'gemini',url:'https://example.invalid/gemini/',key:'test',model:'gemini-3.6-flash'}];
 let calls=0;const verdict=await requestGameVerdict({html:'game',idea:'test',dimension:'3d',providers,generator:'Gemini резервный',fetchImpl:async()=>{calls++;return calls<3?new Response('{}',{status:calls===1?401:503}):new Response(JSON.stringify({candidates:[{content:{parts:[{text:'{"ok":true,"issues":[]}'}]}}]}),{status:200});}});assert.equal(calls,3);assert.equal(verdict.reviewer,'Gemini резервный');assert.equal(verdict.ok,true);
});

test('DeepSeek and Gemini generate simultaneously and a successful reviewed alternative survives',async()=>{
 const {makeCodeGame}=await import('../game-code.js'),{createServer}=await import('node:http');
 const keys=['DEEPSEEK_API_KEY','GEMINI_API_KEY','GAME_DEEPSEEK_MODEL','GAME_GEMINI_MODEL','GAME_GEMINI_FALLBACK_MODEL'];
 const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));Object.assign(process.env,{DEEPSEEK_API_KEY:'test',GEMINI_API_KEY:'test',GAME_DEEPSEEK_MODEL:'deepseek-flash',GAME_GEMINI_MODEL:'gemini-3.8-flash',GAME_GEMINI_FALLBACK_MODEL:'gemini-3.8-flash'});
 const game=label=>'<!doctype html><html><head><title>'+label+'</title></head><body><canvas width="720" height="420"></canvas><script>const canvas=document.querySelector("canvas"),ctx=canvas.getContext("2d");let x=10;document.addEventListener("keydown",e=>{x+=10});function draw(){ctx.fillRect(x,10,20,20);requestAnimationFrame(draw)}draw();</script></body></html>';
 const first=game('DeepSeek'),second=game('Gemini');let started=0,planned=0,release;const barrier=new Promise(r=>release=r);
 const mock=async(url,options)=>{const gemini=url.includes('googleapis.com'),review=options.body.includes('NEXORA_GAME_REVIEW');let answer;
  if(options.body.includes('NEXORA_GAME_DESIGN')){planned++;answer=designFixture;}
  else if(review)answer=options.body.includes('DeepSeek')?'{"ok":false,"issues":[],"mismatches":["missing requested mechanic"]}':'{"ok":true,"issues":[]}';
  else{assert.equal(planned,2,'both designs must precede coding');assert.match(options.body,/NEXORA_APPROVED_DESIGN/);started++;if(started===2)release();await Promise.race([barrier,new Promise((_,reject)=>setTimeout(()=>reject(Error('not parallel')),500))]);answer=gemini?second:first;}
  return new Response(JSON.stringify(gemini?{candidates:[{content:{parts:[{text:answer}]}}]}:{choices:[{message:{content:answer}}]}),{status:200});};
 const server=createServer((req,res)=>void makeCodeGame(req,res,{fetchImpl:mock}));await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{const response=await fetch('http://127.0.0.1:'+server.address().port,{method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':'192.0.2.175'},body:JSON.stringify({idea:'Игра с перемещением героя'})});const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));assert.equal(started,2);assert.equal(data.parallel,true);assert.equal(data.designProviders.length,2);assert.equal(data.design.title,'Игровой мир');assert.equal(data.provider,'Gemini');assert.equal(data.html,second);assert.equal(data.review.status,'passed');assert.equal(data.alternative,null);}
 finally{await new Promise(r=>server.close(r));for(const k of keys){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}}
});
test('existing game job polling bypasses account generation reservations',async()=>{const server=await readFile(join(root,'server.js'),'utf8');assert.match(server,/if\(typeof input\.jobId==='string'\|\|existingGameJob\(input\)\)return handler\(req,res\)/);});

test('design JSON is bounded and malformed plans cannot be treated as completed designs',async()=>{const {parseGameDesign,attachGameDesign}=await import('../game-design.js');const design=parseGameDesign(designFixture);assert.ok(design);assert.equal(parseGameDesign('not JSON'),null);assert.equal(parseGameDesign('{"title":"only"}'),null);assert.equal(parseGameDesign(JSON.stringify({...design,visual:'x'.repeat(1000)})).visual.length,650);assert.match(attachGameDesign('base',[{provider:'A',design}],'B'),/NEXORA_APPROVED_DESIGN/);assert.doesNotMatch(attachGameDesign('base',[],'A'),/NEXORA_APPROVED_DESIGN/);});

test('failed design providers cool down and gateway accepts long protected QA input',async()=>{const src=await readFile(join(root,'game-code.js'),'utf8'),qa=await readFile(join(root,'game-review.js'),'utf8'),gateway=await readFile(join(root,'../server.js'),'utf8');assert.match(src,/\[game-design\] Provider unavailable/);assert.match(src,/availableGameProviders\(direct,fetchImpl\)\.find/);assert.match(qa,/prompt.length>65000/);assert.match(gateway,/messages.length>32/);assert.match(gateway,/available.filter\(providerAvailable\)/);assert.match(gateway,/invalid_game_html/);});

test('WebGL fragment reads the emissive varying when the uniform is vertex-only',async()=>{
 const {playableGameHTML}=await import('../game-code.js');
 const html=`<!doctype html><html><body><canvas></canvas><script>
 const gl=document.querySelector('canvas').getContext('webgl');
 const vertex="uniform vec3 uEmissive; varying vec3 vEmissive; void main(){vEmissive=uEmissive;}";
 const fragment="varying vec3 vEmissive; uniform float uEmissiveMix; void main(){vec3 col=mix(lit,uEmissive,uEmissiveMix);}";
 requestAnimationFrame(()=>gl.clear(gl.COLOR_BUFFER_BIT));
 </script></body></html>`;
 assert.equal(playableGameHTML(html),html.replace('mix(lit,uEmissive,','mix(lit,vEmissive,'));
 const declared=html.replace('const fragment="','const fragment="uniform vec3 uEmissive; ');
 assert.equal(playableGameHTML(declared),declared);
});


test('AI games with weak art or gameplay receive a bounded polish pass',async()=>{
 const {parseGameVerdict,gameQualityIssues,reviewAndRepairGame}=await import('../game-review.js');
 const weak=parseGameVerdict(JSON.stringify({ok:true,issues:[],quality:4,improvements:['Add visible collision feedback and meaningful steering']}));
 assert.equal(weak.ok,true);assert.equal(gameQualityIssues(weak).length,1);
 assert.equal(parseGameVerdict('{"ok":true,"issues":[],"improvements":[5]}'),null);
 const strong={ok:true,issues:[],quality:8,reviewer:'QA'};
 assert.deepEqual(gameQualityIssues(strong),[]);
 let repairs=0;
 const opts={result:{html:'original',provider:'A'},idea:'unique game',dimension:'2d',providers:[],validate:()=>true,repair:async(current,issues)=>{repairs++;assert.ok(issues.includes(weak.improvements[0]));return {html:'polished'+repairs,provider:'B'};},verdictImpl:async({html})=>html==='original'?weak:strong};
 const polished=await reviewAndRepairGame(opts);
 assert.equal(polished.review.status,'passed');assert.equal(polished.review.quality,8);assert.equal(polished.review.repaired,true);assert.equal(repairs,1);
 repairs=0;
 const draft=await reviewAndRepairGame({...opts,verdictImpl:async()=>weak});
 assert.equal(draft.review.status,'needs_review');assert.equal(draft.review.quality,4);assert.equal(repairs,2);
 const stuck=await reviewAndRepairGame({...opts,repair:async current=>current,verdictImpl:async()=>weak});
 assert.equal(stuck.review.status,'needs_review');
});
