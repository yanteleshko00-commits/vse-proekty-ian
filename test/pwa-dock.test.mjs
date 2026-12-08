import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {chromium,webkit} from 'playwright';
import {serveBrand} from '../nexora/brand.js';
const pages=[['lobby','nexora/public/index.html'],['chat','nexora/public/chat.html'],['game','nexora/public/game.html'],['image','nexora-image-studio/public/index.html'],['math','nexora-math-studio/index.html'],['text','nexora-text-studio/index.html'],['project','public/index.html']];
test('dock only in standalone, seven links, center lobby, viewport fit', {timeout:180000},async()=>{
 const server=createServer(async(req,res)=>{const path=new URL(req.url,'http://localhost').pathname;if(serveBrand(req,res,path))return;const file=pages.find(([id])=>path==='/'+id)?.[1];if(!file){if(path.startsWith('/assets/')){const root=resolve('public/assets'),asset=resolve('public','.'+path);if(asset.startsWith(root+sep)){try{const data=await readFile(asset);res.writeHead(200,{'Content-Type':extname(asset)==='.css'?'text/css':extname(asset)==='.js'?'text/javascript':'application/octet-stream'});return res.end(data);}catch{}}}res.writeHead(404);return res.end();}res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(await readFile(file));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{for(const engine of [chromium,webkit]){const browser=await engine.launch();try{for(const installed of [false,true]){const ctx=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 if(installed)await ctx.addInitScript(()=>Object.defineProperty(navigator,'standalone',{configurable:true,get:()=>true}));
 await ctx.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort());
 for(const [id] of pages){const page=await ctx.newPage();await page.goto(base+'/'+id,{waitUntil:'domcontentloaded'});const dock=page.locator('.nx-pwa-dock');assert.equal(await dock.count(),1,id);assert.equal(await dock.locator('.nx-dock-webgl').count(),0,'CSS glass must not allocate a WebGL canvas');
 if(!installed)assert.equal(await dock.isVisible(),false,id+' ordinary browser');
 else{await dock.waitFor({state:'visible'});await page.locator('.nx-pwa-dock[data-ready]').waitFor();assert.equal(await dock.locator('[data-preview]').getAttribute('data-tool'),id);assert.ok(await dock.evaluate(el=>parseFloat(el.style.getPropertyValue('--nx-pill-w'))>0));assert.equal(await dock.locator('a').count(),7);assert.equal(await dock.locator('a').nth(3).getAttribute('data-tool'),'lobby');assert.equal(await dock.locator('[aria-current=page]').getAttribute('data-tool'),id);
 const material=await dock.evaluate(el=>{const s=getComputedStyle(el,'::before');return s.backdropFilter||s.webkitBackdropFilter;});assert.ok(material&&material.includes('blur('),'CSS material '+id+' '+material);const bounds=await dock.boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=391&&bounds.y+bounds.height<=845,JSON.stringify(bounds));
 const a=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert.ok(a.scroll<=a.width+2,id+' overflow');
 if(id==='chat'){const composer=await page.locator('.composer').boundingBox();assert.ok(composer.y+composer.height<=bounds.y+1,'composer overlaps dock');}}
 if(id==='lobby'){const bell=page.locator('#notification-toggle'),notice=page.locator('#notification-panel');await bell.click();assert.equal(await bell.getAttribute('aria-expanded'),'true');await notice.waitFor({state:'visible'});assert.equal(await notice.locator('.notification-entry').count(),3);const bounds=await notice.boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=391);await notice.locator('#notification-read-all').click();assert.equal(await page.locator('#notification-count').isVisible(),false);await page.keyboard.press('Escape');assert.equal(await bell.getAttribute('aria-expanded'),'false');assert.equal(await page.locator('.nx-orbit-stars i').count(),14);const orbit=page.locator('.nx-ecosystem[data-orbit]');assert.equal(await orbit.locator('a.nx-eco-node').count(),6);const staticPositions=await orbit.locator('a').evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return Math.round(r.x)+':'+Math.round(r.y);}));
 assert.equal(new Set(staticPositions).size,6,'all six links remain separate with reduced motion');
 assert.equal(await orbit.locator('a').first().evaluate(el=>el.getAnimations().length),0,'reduce motion disables the orbit animation');
 await page.emulateMedia({reducedMotion:'no-preference'});
 const state=await orbit.locator('a').first().evaluate(el=>{const supported=CSS.supports('offset-path','ellipse(34% 35% at 50% 50%)');const animation=el.getAnimations().find(a=>['nx-solar-revolution','nx-orbit-reliable'].includes(a.animationName));if(!animation)return {supported,distance:0};animation.pause();animation.currentTime=0;const start=el.getBoundingClientRect();animation.currentTime=9000;const next=el.getBoundingClientRect();return {supported,distance:Math.hypot(next.x-start.x,next.y-start.y)};});
 if(state.supported)assert.ok(state.distance>10,'orbit moves when motion is enabled');
 await page.emulateMedia({reducedMotion:'reduce'});
 }

 if(id==='project'){
  const footer=await page.locator('.nx-project-footer .nx-footer-links').evaluate(el=>{const s=getComputedStyle(el);return {background:s.backgroundColor,filter:s.backdropFilter||s.webkitBackdropFilter};});assert.equal(footer.background,'rgba(0, 0, 0, 0)','footer must not inherit header glass');assert.ok(!footer.filter||footer.filter==='none');
  assert.equal(await page.locator('#nx-product-glass').count(),0,'no product picker in either mode');
  assert.equal(await page.locator('#slides').inputValue(),'12');
  assert.equal(await page.locator('#productType').inputValue(),'');
  assert.equal(await page.locator('#slides').isVisible(),false);
  assert.equal(await page.locator('#productType').isVisible(),false);
  await page.locator('#topic').fill('Солнечная энергия');
  await page.evaluate(()=>window.startProjectQuiz());
  const quiz=page.locator('#nxq-project');await quiz.waitFor({state:'visible'});
  for(const question of ['В каком ты классе?','Как тебя зовут?','В какой школе ты учишься?','Какие дополнительные требования?']){
   assert.equal(await page.locator('#nxqp-question').textContent(),question);
   if(question!=='Какие дополнительные требования?')await page.locator('#nxqp-skip').click();
  }
  assert.match(await page.locator('#nxqp-next').textContent(),/Создать проект/);
  // Do not submit a generation during browser QA.

 }
 console.log('PASS',engine.name(),id,installed?'installed':'browser');await page.close();}
 if(installed){
 const page=await ctx.newPage();await page.goto(base+'/lobby',{waitUntil:'domcontentloaded'});const dock=page.locator('.nx-pwa-dock[data-ready]');await dock.waitFor();const start=await dock.locator('[data-tool=lobby]').boundingBox(),end=await dock.locator('[data-tool=chat]').boundingBox();await page.mouse.move(start.x+start.width/2,start.y+start.height/2);await page.mouse.down();await page.mouse.move(end.x+end.width/2,end.y+end.height/2,{steps:5});await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await page.mouse.up();assert.equal(page.url(),base+'/lobby','system interruption must not navigate');assert.equal(await dock.getAttribute('data-dragging'),null);await page.mouse.move(start.x+start.width/2,start.y+start.height/2);await page.mouse.down();await page.mouse.move(end.x+end.width/2,end.y-50,{steps:5});await page.mouse.up();assert.equal(page.url(),base+'/lobby','outside release must not navigate');await page.mouse.move(start.x+start.width/2,start.y+start.height/2);await page.mouse.down();await page.mouse.move(end.x+end.width/2,end.y+end.height/2,{steps:7});await dock.locator('[data-tool=chat][data-preview]').waitFor();assert.equal(await dock.getAttribute('data-dragging'),'');await Promise.all([page.waitForURL(base+'/chat'),page.mouse.up()]);await page.locator('.nx-pwa-dock[data-ready]').waitFor();assert.equal(await page.locator('.nx-pwa-dock [data-preview]').getAttribute('data-tool'),'chat');await page.close();
 }
 await ctx.close();}}finally{await browser.close();}}}finally{await new Promise(r=>server.close(r));}
});
test('dock scripts identical for standalone deployments',async()=>{const reference=await readFile('nexora/app-dock.js','utf8');for(const dir of ['nexora-image-studio','nexora-math-studio','nexora-text-studio'])assert.equal(await readFile(dir+'/app-dock.js','utf8'),reference);});

test('v10 startup warming and light glass remain scoped to installed dock',async()=>{const js=await readFile('nexora/app-dock.js','utf8');assert.match(js,/const mayWarm=\(\)=>installed\(\)/);assert.match(js,/warmActive<1/);assert.match(js,/credentials:'omit'/);assert.match(js,/method:'GET'/);for(const [,path] of pages){const html=await readFile(path,'utf8');assert.match(html,/Liquid Glass v10/);assert.match(html,/nexora-app-dock\.js\?v=12/);}});

test('drag lens follows the pointer continuously',async()=>{const js=await readFile('nexora/app-dock.js','utf8');assert.match(js,/dragX:p\.x/);assert.match(js,/--nx-light-x/);assert.match(js,/location\.assign\(target\.href\)/);assert.doesNotMatch(js,/setTimeout\(finish,100\)/);});


test('static PNG displacement and CSS fallbacks, without runtime graphics',async()=>{
 const js=await readFile('nexora/app-dock.js','utf8');
 assert.doesNotMatch(js,/webgl|createImageData|feDisplacementMap|setupRefraction/i);
 assert.match(js,/gesture\.velocity/);
 for(const [,path] of pages){
  const html=await readFile(path,'utf8');
  assert.match(html,/id="nx-static-glass"/);assert.match(html,/feDisplacementMap in="SourceGraphic" in2="nxNoise"/);
  const base64=html.match(/<feImage href="data:image\/png;base64,([^"]+)"/)[1];
  const png=Buffer.from(base64,'base64');assert.equal(png.readUInt32BE(0),0x89504e47);
  assert.equal(png.readUInt32BE(16),24);assert.equal(png.readUInt32BE(20),24);
  assert.match(html,/hanging-punctuation:first/);assert.match(html,/prefers-reduced-transparency:reduce/);
  assert.match(html,/prefers-color-scheme:dark/);assert.doesNotMatch(html,/nx-dock-webgl/);
 }
});

test('navigation feedback and touch updates are bounded',async()=>{const js=await readFile('nexora/app-dock.js','utf8');assert.match(js,/requestAnimationFrame\(flushDrag\)/);assert.match(js,/cancelDragFrame\(\)/);assert.match(js,/status\.textContent/);assert.match(js,/syncTheme\(\)/);for(const [,path] of pages){const html=await readFile(path,'utf8');assert.match(html,/nx-dock-status/);assert.match(html,/pointer:coarse/);}});

test('orbit stays upright, suspends offscreen and gesture cancellation is explicit',async()=>{const html=await readFile('nexora/public/index.html','utf8'),js=await readFile('nexora/app-dock.js','utf8');assert.match(html,/nx-solar-revolution 54s linear infinite/);assert.match(html,/offset-rotate:0deg/);assert.match(js,/IntersectionObserver/);assert.match(js,/addEventListener\('blur',cancelGesture\)/);assert.match(js,/withinDock\(e.clientX,e.clientY\)/);assert.match(js,/tapTarget!==target/);});

test('short entry motion, decorative surfaces removed, notification portal and stars',async()=>{for(const [,path] of pages){const html=await readFile(path,'utf8');assert.match(html,/id="nx-page-motion-v12"/);assert.match(html,/prefers-reduced-motion:no-preference/);}const html=await readFile('nexora/public/index.html','utf8');assert.match(html,/document\.body\.appendChild\(panel\)/);assert.match(html,/nx-star-twinkle/);assert.match(html,/if\(!item\)return/);});
