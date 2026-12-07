import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {spawn} from 'node:child_process';
const port=26974,base='http://127.0.0.1:'+port;
async function assertGameTouchGuard(locator){
 const result=await locator.evaluate(element=>{
  const style=getComputedStyle(element);
  return {
   selection:style.getPropertyValue('user-select')||style.getPropertyValue('-webkit-user-select'),
   callout:CSS.supports('-webkit-touch-callout','none')?style.getPropertyValue('-webkit-touch-callout'):'none',
   canceled:['contextmenu','selectstart','dragstart'].every(type=>!element.dispatchEvent(new Event(type,{bubbles:true,cancelable:true})))
  };
 });
 assert.deepEqual(result,{selection:'none',callout:'none',canceled:true});
}
const valid='<!doctype html><html><head><meta charset="utf-8"><title>Game</title></head><body><canvas width="720" height="420"></canvas><script>const c=document.querySelector("canvas"),x=c.getContext("2d");let n=0;document.addEventListener("keydown",e=>n++);function frame(){x.fillStyle="#284561";x.fillRect(0,0,720,420);x.fillStyle="#ffd34a";x.fillRect(n++%600,60,100,80);x.fillStyle="#63bd7b";x.fillRect(0,300,720,120);requestAnimationFrame(frame)}frame();</script></body></html>';
test.skip('mobile game QA runs in an isolated browser; click opens, cross closes and broken code stays blocked',{timeout:90000},async()=>{
 const child=spawn(process.execPath,['nexora/server.js'],{env:{...process.env,PORT:String(port),NODE_ENV:'test'},stdio:'ignore'});
 let browser;
 try{
  let ready=false;for(let i=0;i<60;i++){try{if((await fetch(base+'/health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,100));}
  assert.equal(ready,true);
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  let code=valid;
  await page.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
  await page.route('**/api/game/code',route=>route.fulfill({json:{ok:true,source:'ai',html:code,title:'Тестовая игра',provider:'test',dimension:'2d',review:{status:'passed',reviewer:'mock',repaired:false,issues:[]}}}));
  await page.goto(base+'/game');
  await page.locator('#ai-idea').fill('Тестовая игра');
  await page.locator('#ai-build').click();
  await page.locator('#ai-open-game').waitFor({state:'visible',timeout:25000});
  assert.match(await page.locator('#ai-review-report').textContent(),/Пробный запуск пройден/i);
  await page.locator('#ai-open-game').click();
  await page.locator('#ai-close-game').waitFor({state:'visible'});
  const bounds=await page.locator('#ai-game-view').boundingBox();
  const viewport=await page.evaluate(()=>({w:innerWidth,h:innerHeight}));assert.ok(Math.abs(bounds.width-viewport.w)<=2&&Math.abs(bounds.height-viewport.h)<=2,JSON.stringify({bounds,viewport}));
  assert.equal(await page.locator('#ai-frame').getAttribute('sandbox'),'allow-scripts');
  await page.locator('#ai-close-game').click();
  await page.locator('#ai-open-game').waitFor({state:'visible'});
  assert.equal(await page.locator('#ai-frame').getAttribute('src'),'about:blank');
  await page.locator('#ai-open-game').click();
  await page.locator('#ai-close-game').click();
  await page.reload();await page.locator('.nx-library-open').first().click();await page.locator('#ai-close-game').waitFor({state:'visible',timeout:25000});await page.locator('#ai-close-game').click();
  await page.locator('#ai-idea').fill('Тестовая игра');
  await page.route('**/api/game/repair',route=>route.fulfill({status:503,json:{ok:false}}));
  code=valid.replace('let n=0;','let n=0;throw new Error("test runtime bug");');
  await page.locator('#ai-build').click();
  await page.locator('#ai-error').waitFor({state:'visible',timeout:25000});
  assert.match(await page.locator('#ai-error').textContent(),/пробного запуска/i);
  assert.equal(await page.locator('#ai-open-game').isVisible(),false);
  code=valid.replace('let n=0;','let n=0;let started=0;').replace('function frame(){','function frame(){if(!started)started=performance.now();if(performance.now()-started>1800){x.clearRect(0,0,720,420);requestAnimationFrame(frame);return;}');
  await page.locator('#ai-build').click();await page.locator('#ai-error').waitFor({state:'visible',timeout:25000});assert.match(await page.locator('#ai-error').textContent(),/сцена исчезает|остаётся пустой/i);assert.equal(await page.locator('#ai-open-game').isVisible(),false);
 }finally{await browser?.close();child.kill();}
});

test('Argosha composer stays inside 390px viewport and uses 16px input',{timeout:60000},async()=>{const child=spawn(process.execPath,['nexora/server.js'],{env:{...process.env,PORT:String(port),NODE_ENV:'test'},stdio:'ignore'});let browser;try{for(let i=0;i<60;i++){try{if((await fetch(base+'/health')).ok)break}catch{}await new Promise(r=>setTimeout(r,100));}browser=await chromium.launch();const page=await browser.newPage({viewport:{width:390,height:340},isMobile:true,hasTouch:true});await page.goto(base+'/argosha/embed?studio=game');await page.locator('#input').fill('Как дела?');const sizes=await page.evaluate(()=>({font:parseFloat(getComputedStyle(document.querySelector('#input')).fontSize),send:document.querySelector('#send').getBoundingClientRect().right,width:innerWidth,scroll:document.documentElement.scrollWidth}));assert.ok(sizes.font>=16);assert.ok(sizes.send<=sizes.width);assert.ok(sizes.scroll<=sizes.width);}finally{await browser?.close();child.kill();}});

// WebGL regression: a render loop that continues but clears the scene is not
// a pass, even when there is no JS exception and the HUD remains visible.
test.skip('3D QA detects a scene that disappears during gameplay',{timeout:60000},async()=>{
 const port3=26975,base3='http://127.0.0.1:'+port3;
 const child=spawn(process.execPath,['nexora/server.js'],{env:{...process.env,PORT:String(port3),NODE_ENV:'test'},stdio:'ignore'});
 let browser;
 try{
  let live=false;for(let i=0;i<60;i++){try{if((await fetch(base3+'/health')).ok){live=true;break}}catch{}await new Promise(r=>setTimeout(r,100));}assert.equal(live,true);
  browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const source='<!doctype html><html><head><title>3D scene</title><style>canvas{width:100%;height:360px}</style></head><body><button id="start">Играть</button><canvas width="320" height="240"></canvas><div>Счёт: 42</div><script>const c=document.querySelector("canvas"),gl=c.getContext("webgl");let started=0;document.querySelector("#start").onclick=()=>{started=performance.now()};document.addEventListener("keydown",()=>{});function draw(){gl.disable(gl.SCISSOR_TEST);gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);if(!started||performance.now()-started<1800){gl.enable(gl.SCISSOR_TEST);gl.scissor(0,0,160,240);gl.clearColor(0,1,0,1);gl.clear(gl.COLOR_BUFFER_BIT);gl.scissor(160,0,160,120);gl.clearColor(1,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);}requestAnimationFrame(draw)}draw();</script></body></html>';
  await page.route('**/*',route=>route.request().url().startsWith(base3)?route.continue():route.abort());
  await page.route('**/api/game/code',route=>route.fulfill({json:{ok:true,source:'ai',html:source,title:'3D test',provider:'mock',dimension:'3d',review:{status:'passed',issues:[]}}}));
  await page.route('**/api/game/repair',route=>route.fulfill({status:503,json:{ok:false}}));
  await page.goto(base3+'/game');await page.locator('#ai-idea').fill('3D тест');await page.locator('[data-game-dimension="3d"]').click();await page.locator('#ai-build').click();
  await page.locator('#ai-error').waitFor({state:'visible',timeout:30000});
  assert.match(await page.locator('#ai-error').textContent(),/сцена исчезает|остаётся пустой/i);
  assert.equal(await page.locator('#ai-open-game').isVisible(),false);
 }finally{await browser?.close();child.kill();}
});

// Desktop regression: the sandbox probe must render enough frames, then the
// fullscreen player must remain inside a laptop viewport and close with Escape.
test.skip('desktop laptop game launch, rendering and Escape',{timeout:60000},async()=>{
 const p=26976,origin='http://127.0.0.1:'+p;
 const child=spawn(process.execPath,['nexora/server.js'],{env:{...process.env,PORT:String(p),NODE_ENV:'test'},stdio:'ignore'});
 let browser;
 try{
  let ready=false;for(let i=0;i<60;i++){try{if((await fetch(origin+'/health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,100));}assert.ok(ready);
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  await page.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  await page.route('**/api/game/code',route=>route.fulfill({json:{ok:true,source:'ai',html:valid,title:'Desktop test',provider:'test',dimension:'2d',review:{status:'passed',issues:[]}}}));
  await page.goto(origin+'/game');await page.locator('#ai-idea').fill('Desktop test');await page.locator('#ai-build').click();
  await page.locator('#ai-open-game').waitFor({state:'visible',timeout:25000});
  await page.locator('#ai-open-game').click();await page.locator('#ai-close-game').waitFor({state:'visible'});
  const b=await page.locator('#ai-game-view').boundingBox();assert.ok(Math.abs(b.width-1280)<=2&&Math.abs(b.height-800)<=2,JSON.stringify(b));
  await page.locator('#ai-close-game').focus();await page.keyboard.press('Escape');await page.locator('#ai-open-game').waitFor({state:'visible'});
 }finally{await browser?.close();child.kill();}
});

test.skip('generated player checks onboarding and shows controls for the declared actions',{timeout:90000},async()=>{
 const origin='http://127.0.0.1:26977';
 const child=spawn(process.execPath,['nexora/server.js'],{env:{...process.env,PORT:'26977',NODE_ENV:'test'},stdio:'ignore'});
 let browser;
 try{
  let live=false;
  for(let i=0;i<60;i++){
   try{if((await fetch(origin+'/health')).ok){live=true;break}}catch{}
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(live);
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:375,height:667},isMobile:true,hasTouch:true});
  const source=valid
   .replace('<title>','<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="nexora-controls" content="horizontal jump look"><title>')
   .replace('<body>','<body><p data-nx-game-help>Доберитесь до финиша. Влево и вправо — движение, пробел — прыжок.</p><button data-nx-game-start onclick="this.hidden=true">Играть</button><button data-nx-game-restart onclick="n=0">Заново</button>')
   .replace('<canvas','<canvas style="width:100%;height:auto"')
   .replace('e=>n++','e=>document.body.dataset.key=e.code')
   .replace('function frame(){','document.addEventListener("nexora-game-look",()=>document.body.dataset.look="yes");function frame(){');
  let html=source.replace(' data-nx-game-help','');
  await page.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  await page.route('**/api/game/code',route=>route.fulfill({json:{ok:true,source:'ai',html,dimension:'2d',checkControls:true,review:{status:'passed',issues:[]}}}));
  await page.route('**/api/game/repair',route=>route.fulfill({status:503,json:{ok:false}}));
  await page.goto(origin+'/game');
  await page.locator('#ai-idea').fill('Тестовый платформер');
  await page.locator('#ai-build').click();
  await page.locator('#ai-error').waitFor({state:'visible'});
  assert.match(await page.locator('#ai-error').textContent(),/не видны цель и описание управления/);
  html=source;
  await page.locator('#ai-build').click();
  await page.locator('#ai-open-game').click({timeout:20000});
  const game=page.frameLocator('#ai-frame');
  await game.locator('[data-nx-game-start]').tap();
  assert.equal(await page.locator('[data-game-arrow=space]').textContent(),'Прыжок');
  assert.equal(await page.locator('[data-game-arrow=up]').isVisible(),false);
  assert.match(await page.locator('#ai-control-hint').textContent(),/свайп по сцене/);
  await page.locator('[data-game-arrow=space]').tap();
  await game.locator('body[data-key=Space]').waitFor();
  const cdp=await page.context().newCDPSession(page);
  const canvas=await game.locator('canvas').boundingBox();
  const point={x:canvas.x+30,y:canvas.y+30};
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x+75,y:point.y}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await game.locator('body[data-look=yes]').waitFor();
  assert.equal(await game.locator('body').getAttribute('data-key'),'Space','Camera swipe must not move the character');
  await page.locator('#ai-restart-playing').tap();
  await game.locator('[data-nx-game-start]').waitFor({state:'visible'});
 }finally{await browser?.close();child.kill();}
});

for(const [name,engine] of [['Chromium',chromium],['WebKit',webkit]]){
 test.skip(name+' contract rejects stationary movement and broken restart; valid game responds and resets',{timeout:120000},async()=>{
  const origin='http://127.0.0.1:26978';
  const child=spawn(process.execPath,['nexora/server.js'],{env:{...process.env,PORT:'26978',NODE_ENV:'test'},stdio:'ignore'});
  let browser;
  try{
   let live=false;for(let i=0;i<80;i++){try{if((await fetch(origin+'/health')).ok){live=true;break}}catch{}await new Promise(r=>setTimeout(r,100));}
   assert.ok(live);
   browser=await engine.launch();
   const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
   const fixture='<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="nexora-controls" content="horizontal"><title>QA</title><style>canvas{display:block;width:100%;height:auto}</style></head><body><p data-nx-game-help>Стрелки — доведите машину до финиша.</p><button data-nx-game-start onclick="running=true;this.hidden=true">Играть</button><button data-nx-game-restart onclick="n=20;running=false;document.querySelector(\'[data-nx-game-start]\').hidden=false">Заново</button><canvas width="320" height="180"></canvas><output id="position">20</output><script>const canvas=document.querySelector("canvas"),ctx=canvas.getContext("2d");let n=20,running=false,broken=false;document.addEventListener("keydown",e=>{if(running&&e.code==="ArrowRight")n=Math.min(260,n+60);if(running&&e.code==="ArrowLeft")n=Math.max(0,n-40)});function frame(){ctx.fillStyle="#224466";ctx.fillRect(0,0,320,180);if(!broken){ctx.fillStyle="#efb741";ctx.fillRect(n,60,44,32);ctx.fillStyle="#52bb88";ctx.fillRect(0,120,320,60)}document.querySelector("#position").value=n;requestAnimationFrame(frame)}frame();</script></body></html>';
   let html=fixture.replace('if(running&&e.code===','if(false&&e.code===').replace('if(running&&e.code===','if(false&&e.code===');
   await page.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
   await page.route('**/api/game/code',route=>route.fulfill({json:{ok:true,source:'ai',html,dimension:'2d',checkControls:true,review:{status:'passed',issues:[]}}}));
   await page.route('**/api/game/repair',route=>route.fulfill({status:503,json:{ok:false}}));
   await page.goto(origin+'/game');
   await page.locator('#ai-idea').fill('Тест движения');
   await page.locator('#ai-build').click();
   await page.locator('#ai-error').waitFor({state:'visible',timeout:30000});
   assert.match(await page.locator('#ai-error').textContent(),/сцена не меняется/);
   html=fixture.replace('n=20;running=false;document','broken=true;n=20;running=false;document');
   await page.locator('#ai-build').click();
   await page.locator('#ai-error').waitFor({state:'visible',timeout:30000});
   assert.match(await page.locator('#ai-error').textContent(),/После перезапуска/);
   html=fixture;
   await page.locator('#ai-build').click();
   await page.locator('#ai-open-game').click({timeout:30000});
   const game=page.frameLocator('#ai-frame');
   await game.locator('[data-nx-game-start]').click();
   await assertGameTouchGuard(game.locator('[data-nx-game-restart]'));
   await assertGameTouchGuard(page.locator('[data-game-arrow=right]'));
   await page.locator('[data-game-arrow=right]').tap();
   await game.locator('#position').filter({hasText:'80'}).waitFor();
   await game.locator('[data-nx-game-restart]').click();
   await game.locator('#position').filter({hasText:'20'}).waitFor();
   await game.locator('[data-nx-game-start]').waitFor({state:'visible'});
  }finally{await browser?.close();child.kill();}
 });
}

test.skip('mobile racing controls keep one button row and map acceleration to Space',{timeout:60000},async()=>{
 const origin='http://127.0.0.1:26979';
 const child=spawn(process.execPath,['nexora/server.js'],{env:{...process.env,PORT:'26979',NODE_ENV:'test'},stdio:'ignore'});
 let browser;
 try{
  let live=false;
  for(let i=0;i<60;i++){
   try{if((await fetch(origin+'/health')).ok){live=true;break}}catch{}
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(live);
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:320,height:560},isMobile:true,hasTouch:true});
  const race=valid
   .replace('<title>','<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="nexora-controls" content="horizontal boost"><title>')
   .replace('<body>','<body><p data-nx-game-help>Объедьте трафик. Пробел — ускорение.</p><button data-nx-game-start onclick="this.hidden=true">Играть</button><button data-nx-game-restart onclick="n=0">Заново</button><div data-nx-game-touch><button>◀️</button><button>▶️</button></div>')
   .replace('<canvas','<canvas style="width:100%;height:auto"')
   .replace('e=>n++','e=>document.body.dataset.key=e.code');
  let source=race;
  await page.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  await page.route('**/api/game/code',route=>route.fulfill({json:{ok:true,source:'ai',html:source,dimension:'2d',checkControls:true,review:{status:'passed',issues:[]}}}));
  await page.goto(origin+'/game');
  await page.locator('#ai-idea').fill('Горная гонка');
  await page.locator('#ai-build').click();
  await page.locator('#ai-open-game').click({timeout:20000});
  const game=page.frameLocator('#ai-frame');
  await game.locator('[data-nx-game-start]').tap();
  assert.equal(await game.locator('[data-nx-game-touch]').isVisible(),false);
  assert.equal(await page.locator('[data-game-arrow=space]').textContent(),'Ускорение');
  await page.locator('[data-game-arrow=space]').tap();
  await game.locator('body[data-key=Space]').waitFor();
  const {bottom,viewport}=await page.locator('[data-game-arrow=space]').evaluate(button=>({bottom:button.getBoundingClientRect().bottom,viewport:visualViewport.height}));
  assert.ok(bottom<=viewport);
  await page.locator('#ai-close-game').tap();
  // The earlier generator added an unmarked steering row even when declaring a jump.
  source=race.replace(' data-nx-game-touch','').replace('horizontal boost','horizontal jump');
  await page.locator('#ai-build').click();
  await page.locator('#ai-open-game').click({timeout:20000});
  await game.locator('[data-nx-game-start]').tap();
  assert.equal(await page.locator('.ai-dpad').isVisible(),false);
  assert.match(await page.locator('#ai-control-hint').textContent(),/Управление в игре/);
  await game.getByRole('button',{name:'◀️'}).waitFor();
 }finally{await browser?.close();child.kill();}
});

test.skip('Mountain Sprint renders WebGL and supports mobile steering, nitro and restart',{timeout:60000},async()=>{
 const origin='http://127.0.0.1:26980';
 const child=spawn(process.execPath,['nexora/server.js'],{env:{...process.env,PORT:'26980',NODE_ENV:'test'},stdio:'ignore'});
 let browser;
 try{
  let live=false;
  for(let i=0;i<60;i++){
   try{if((await fetch(origin+'/health')).ok){live=true;break}}catch{}
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(live);
  browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:320,height:560},isMobile:true,hasTouch:true});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/game');
  await page.getByRole('link',{name:'Играть в «Горный спринт»'}).tap();
  await page.locator('#start').tap();
  await page.waitForFunction(()=>state.position>4&&gl.drawingBufferWidth>0);
  const client=await page.context().newCDPSession(page);
  async function hold(selector,condition,checkGuard=false){
   const button=page.locator(selector);
   const box=await button.boundingBox();
   assert.ok(box);
   await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]});
   await page.waitForFunction(condition);
   if(checkGuard){
    const charge=await page.evaluate(()=>state.charge);
    await assertGameTouchGuard(button);
    await page.waitForFunction(charge=>state.boosting&&state.charge<charge-2,charge);
   }
   await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }
  await hold('[data-key=ArrowRight]',()=>state.x>1);
  await hold('[data-key=Space]',()=>state.charge<36&&state.speed>35,true);
  await page.waitForFunction(()=>!state.boosting);
  await page.locator('#again').tap();
  await page.waitForFunction(()=>state.x===0&&state.charge===45&&state.integrity===3&&state.position<10);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
  const result=await page.evaluate(()=>{
   // Advance the actual simulation at 60 Hz to exercise a complete route.
   for(let i=0;i<2000&&state.active;i++)update(1/60);
   const collision=state.integrity<3;
   restart();
   const completed=[];
   for(let level=1;level<=10;level++){
    for(let i=0;i<3900&&state.active;i++){
     const player=state.position+playerZ;
     const nearby=state.traffic.filter(car=>car.z-player>-4&&car.z-player<72);
     const safe=[-laneWidth,0,laneWidth].filter(lane=>!nearby.some(car=>Math.abs(lane-car.x)<1.9));
     const target=safe.sort((a,b)=>Math.abs(a-state.x)-Math.abs(b-state.x))[0]??state.x;
     keys.clear();
     if(Math.abs(target-state.x)>.15)keys.add(target>state.x?'ArrowRight':'ArrowLeft');
     if(!nearby.length)keys.add('Space');
     update(1/60);
    }
    if(state.position<finish)break;
    completed.push({level:state.level,passes:state.passes,length:finish});
    if(level<10)document.getElementById('start').click();
   }
   return {collision,completed};
  });
  assert.ok(result.collision&&result.completed.every(level=>level.passes>0));
  assert.deepEqual(result.completed.map(level=>level.level),[1,2,3,4,5,6,7,8,9,10]);
  assert.equal(new Set(result.completed.map(level=>level.length)).size,10);
  assert.match(await page.locator('#result').textContent(),/Все 10 трасс пройдены/);
  await page.locator('#start').tap();
  await page.locator('#race-level[data-nx-level="1"]').waitFor();
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();child.kill();}
});

test.skip('AI game launch requires ten distinct playable levels and a campaign reset',{timeout:60000},async()=>{
 const origin='http://127.0.0.1:26981';
 const child=spawn(process.execPath,['nexora/server.js'],{env:{...process.env,PORT:'26981',NODE_ENV:'test'},stdio:'ignore'});
 let browser;
 try{
  let live=false;
  for(let i=0;i<60;i++){
   try{if((await fetch(origin+'/health')).ok){live=true;break}}catch{}
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(live);
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:390,height:700},isMobile:true,hasTouch:true});
  const levels=Array.from({length:10},(_,i)=>({title:'Поле '+(i+1),goal:'Коснитесь маяка',rule:'У маяка скорость '+(i+1)}));
  const fixture=stages=>valid.replace('<title>','<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="nexora-controls" content="pointer"><title>')
   .replace('<body>','<body><p data-nx-game-help>Запустите каждый маяк.</p><button id="begin" data-nx-game-start>Играть</button><button id="restart" data-nx-game-restart>Заново</button><output id="level" data-nx-level="1"></output><script type="application/json" id="nx-levels">'+JSON.stringify(stages)+'</script>')
   .replace('<canvas','<canvas style="width:100%;height:auto"')
   .replace('let n=0;','let n=0,level=1;const output=document.querySelector("#level");function loadLevel(i){level=i;output.dataset.nxLevel=i;output.textContent=i+" / 10 · Коснитесь маяка";n=0}document.querySelector("#begin").onclick=e=>{e.target.hidden=true;loadLevel(1)};document.querySelector("#restart").onclick=()=>loadLevel(1);document.addEventListener("nexora-game-check-level",e=>loadLevel(e.detail.level));c.onclick=()=>loadLevel(Math.min(level+1,10));')
   .replace('n++%600','(n+=level)%600');
  let html=fixture(levels.slice(0,9));
  await page.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  await page.route('**/api/game/code',route=>route.fulfill({json:{ok:true,source:'ai',html,levelCount:10,dimension:'2d',checkControls:true,review:{status:'passed',issues:[]}}}));
  await page.route('**/api/game/repair',route=>route.fulfill({status:503,json:{ok:false}}));
  await page.goto(origin+'/game');
  await page.locator('#ai-idea').fill('Десять маяков');
  await page.locator('#ai-build').click();
  await page.locator('#ai-error').waitFor({state:'visible'});
  assert.match(await page.locator('#ai-error').textContent(),/Нужны 10 уровней/);
  html=fixture(levels);
  await page.locator('#ai-build').click();
  await page.locator('#ai-open-game').click({timeout:24000});
  const game=page.frameLocator('#ai-frame');
  await game.locator('#begin').tap();
  for(let i=2;i<=10;i++){await game.locator('canvas').tap();await game.locator('#level[data-nx-level="'+i+'"]').waitFor();}
  await game.locator('#restart').tap();
  await game.locator('#level[data-nx-level="1"]').waitFor();
 }finally{await browser?.close();child.kill();}
});

test.skip('classic games show a ten-level campaign and keep stage goals on mobile',{timeout:60000},async()=>{
 const origin='http://127.0.0.1:26982';
 const child=spawn(process.execPath,['nexora/server.js'],{env:{...process.env,PORT:'26982',NODE_ENV:'test'},stdio:'ignore'});
 let browser;
 try{
  let live=false;
  for(let i=0;i<60;i++){
   try{if((await fetch(origin+'/health')).ok){live=true;break}}catch{}
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(live);
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:390,height:700},isMobile:true,hasTouch:true});
  await page.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  await page.goto(origin+'/game');
  await page.locator('#ai-classic-toggle').tap();
  for(const type of ['catch','snake','target']){
   await page.evaluate(type=>install({type,title:'Кампания',difficulty:'normal',color:'mint'}),type);
   assert.match(await page.locator('#classic-level').textContent(),/1 \/ 10/);
   assert.ok((await page.locator('#classic-goal').textContent()).trim());
   assert.ok(Number(await page.locator('#classic-progress').getAttribute('max'))>=3);
  }
  await assertGameTouchGuard(page.locator('[data-dir=left]'));
  assert.equal(await page.locator('#ai-source').evaluate(editor=>editor.dispatchEvent(new Event('contextmenu',{bubbles:true,cancelable:true}))),true);
  await page.locator('#start').tap();
  for(let stage=1;stage<=10;stage++){
   await page.locator('#classic-level[data-nx-level="'+stage+'"]').waitFor();
   await page.evaluate(()=>{
    const bounds=canvas.getBoundingClientRect();
    for(let i=0;i<session.goal;i++){
     canvas.dispatchEvent(new PointerEvent('pointerdown',{
      clientX:bounds.left+session.target.x*bounds.width/W,
      clientY:bounds.top+session.target.y*bounds.height/H
     }));
    }
   });
   if(stage<10)await page.getByRole('button',{name:'Следующий уровень'}).tap();
  }
  await page.getByText('Все 10 уровней пройдены',{exact:true}).waitFor();
  await page.locator('#reset').tap();
  await page.locator('#classic-level[data-nx-level="1"]').waitFor();
  const {fallbackGameHTML}=await import('../nexora/game-code.js');
  const offline=await browser.newPage({viewport:{width:390,height:700},isMobile:true,hasTouch:true});
  for(const idea of ['Гонки','Платформер','Пинг-понг','Шутер','Лабиринт','Арканоид','Птица полёт','Змейка','Лови звёзды','Мишени','Блочная песочница строить блоки']){
   await offline.setContent(await fallbackGameHTML(idea));
   assert.match(await offline.locator('#level').textContent(),/1 \/ 10/,idea);
   assert.ok((await offline.locator('#objective').textContent()).trim(),idea);
  }
 }finally{await browser?.close();child.kill();}
});

// Game Studio is intentionally retired; test its public routes instead of the removed player UI.
test('retired game UI redirects to lobby and generation is disabled',async()=>{const child=spawn(process.execPath,['nexora/server.js'],{env:{...process.env,PORT:'26983',NODE_ENV:'test'},stdio:'ignore'});try{const base='http://127.0.0.1:26983';for(let i=0;i<60;i++){try{if((await fetch(base+'/health')).ok)break}catch{}await new Promise(r=>setTimeout(r,150));}const r=await fetch(base+'/game',{redirect:'manual'});assert.equal(r.status,302);assert.equal(r.headers.get('location'),'/');const p=await fetch(base+'/api/game/code',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(p.status,410);}finally{child.kill();}});
