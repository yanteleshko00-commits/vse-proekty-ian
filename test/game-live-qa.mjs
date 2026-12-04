// Opt-in: NEXORA_LIVE_QA=1 NEXORA_LIVE_QA_URL=http://127.0.0.1:10000 node test/game-live-qa.mjs
// Start this PR's server separately with provider credentials in its environment.
// No provider responses are mocked, no credentials are printed, no deployments
// are changed. Default: one paid generation (racing); replay source, not AI.
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

const cases=[
 ['racing','3d','Создай 3D-гонки на WebGL: автомобиль, трасса, соперники, столкновения, ускорение, камера от третьего лица, финиш, перезапуск, клавиатура и сенсорное управление.'],
 ['platform','2d','Создай 2D-платформер: прыжки, гравитация, платформы, монеты, противники, три жизни, финиш и перезапуск. Клавиатура и сенсорные кнопки.'],
 ['sandbox','3d','Создай 3D-воксельную песочницу на WebGL: ходьба, прыжки, независимая камера, установка и разрушение блоков, выбор материала, мобильное управление.'],
 ['shooter','2d','Создай 2D-космическую аркаду: корабль, выстрелы, волны противников, очки, жизни, попадания и перезапуск.'],
 ['maze','3d','Создай 3Д-лабиринт от первого лица с WebGL, коллизиями, ключом, закрытой дверью, выходом, таймером, мышью, клавиатурой и свайпами.'],
 ['puzzle','2d','Создай три в ряд: перестановка объектов, счёт, ограничение ходов, перезапуск, управление мышью и касаниями без стрелок.']
];
if(process.env.NEXORA_LIVE_QA!=='1')throw Error('Explicit opt-in NEXORA_LIVE_QA=1 required');
const origin=new URL(process.env.NEXORA_LIVE_QA_URL||'http://127.0.0.1:10000');
assert.ok(['http:','https:'].includes(origin.protocol)&&!origin.username&&!origin.password&&origin.pathname==='/'&&!origin.search&&!origin.hash,'Use a bare staging origin');
const local=['127.0.0.1','localhost','[::1]'].includes(origin.hostname);
if(!local){
 assert.equal(process.env.NEXORA_LIVE_QA_ALLOW_STAGING,'1','Remote staging requires explicit opt-in');
 assert.ok(origin.protocol==='https:'&&!/^(nexora-lobby(?:-yan12312)?\.(?:onrender\.com|msk1\.amvera\.tech))$/i.test(origin.hostname),'Do not run against known production');
}
const chosen=(process.env.NEXORA_LIVE_QA_CASES||'racing').split(',').map(s=>s.trim());
assert.ok(chosen.length>=1&&chosen.length<=6&&new Set(chosen).size===chosen.length&&chosen.every(k=>cases.some(c=>c[0]===k)),'Select unique known case IDs');
const output=await mkdtemp(join(tmpdir(),'nexora-live-qa-'));
console.log('Evidence directory:',output);
const base=origin.origin;
const report={origin:base,startedAt:new Date().toISOString(),results:[],note:'Browser evidence is not a manual verdict on game mechanics or quality. WebKit is an emulator, not a physical iPhone.'};
const save=()=>writeFile(join(output,'report.json'),JSON.stringify(report,null,2));
const hash=b=>createHash('sha256').update(b).digest('hex');
async function waitReady(page,timeout=480000){
 await page.waitForFunction(()=>['ai-open-game','ai-error'].some(id=>{const el=document.getElementById(id);return el&&!el.hidden&&el.getBoundingClientRect().width>0}),null,{timeout});
 if(await page.locator('#ai-error').isVisible())throw Error('Studio reported a generation or runtime error; inspect evidence');
 await page.locator('#ai-open-game').waitFor({state:'visible'});
}
async function inspect(page,folder,mobile=false){
 const game=page.frameLocator('#ai-frame');
 if(!await page.locator('#ai-close-game').isVisible())await page.locator('#ai-open-game').click();
 await game.locator('[data-nx-game-start]').waitFor({state:'visible',timeout:15000});
 assert.ok(await game.locator('[data-nx-game-help]').isVisible(),'Missing onboarding');
 await game.locator('[data-nx-game-start]').click();
 const field=game.locator('canvas:visible,[data-nx-game-field]:visible').first();
 await field.waitFor({state:'visible',timeout:15000});
 await game.locator('[data-nx-game-restart]').waitFor({state:'visible'});
 const before=await page.screenshot({path:join(folder,'before.png')});
 if(mobile){
  for(const dir of ['right','up','space','left']){
   const pad=page.locator('[data-game-arrow='+dir+']');
   if(await pad.isVisible())await pad.tap();
  }
  const pointer=await field.boundingBox();if(pointer&&await page.locator('[data-game-arrow]:visible').count()===0)await page.touchscreen.tap(pointer.x+pointer.width*.45,pointer.y+pointer.height*.45);
 }else{
  for(const key of ['ArrowRight','ArrowUp','Space','ArrowLeft']){
   await page.keyboard.down(key);await page.waitForTimeout(500);await page.keyboard.up(key);
  }
  const b=await field.boundingBox();if(b){await page.mouse.move(b.x+b.width*.5,b.y+b.height*.5);await page.mouse.down();await page.mouse.move(b.x+b.width*.6,b.y+b.height*.5,{steps:5});await page.mouse.up();}
 }
 await page.waitForTimeout(1000);
 const after=await page.screenshot({path:join(folder,'after.png')});
 assert.ok(await page.locator('#ai-close-game').isVisible(),'Runtime closed the game');
 const overflow=await game.locator('html').evaluate(el=>({scroll:el.scrollWidth,width:el.clientWidth}));
 assert.ok(overflow.scroll<=overflow.width+2,'Horizontal overflow');
 // These are actual clicks; semantic state reset still requires manual review.
 for(let i=0;i<3;i++){
  await game.locator('[data-nx-game-restart]').click();
  const start=game.locator('[data-nx-game-start]');
  if(await start.isVisible())await start.click();
  await field.waitFor({state:'visible',timeout:10000});
  await game.locator('[data-nx-game-restart]').waitFor({state:'visible'});
 }
 await page.screenshot({path:join(folder,'restart.png')});
 await page.waitForTimeout(120000);
 assert.ok(await page.locator('#ai-close-game').isVisible(),'Runtime failed during soak');
 assert.ok(await field.isVisible(),'Scene not visible after soak');
 await page.screenshot({path:join(folder,'soak.png')});
 return {sceneScreenshotChanged:hash(before)!==hash(after),threeRestartClicks:true,soakSeconds:120,overflow,manualMechanics:'not_verified'};
}
let desktop,phone;
try{
 desktop=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 phone=await webkit.launch();
 for(const [id,dimension,prompt] of cases.filter(c=>chosen.includes(c[0]))){
  const item={id,dimension,status:'running',startedAt:new Date().toISOString()};report.results.push(item);await save();
  const dir=join(output,id);await mkdir(dir);
  const dc=await desktop.newContext({viewport:{width:1280,height:800}});
  const mc=await phone.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try{
   const page=await dc.newPage();
   let data=null;
   page.on('response',async r=>{if(new URL(r.url()).pathname==='/api/game/code'&&r.status()===200){try{const v=await r.json();if(v?.ok&&v?.html)data={provider:v.provider,source:v.source,review:v.review?.status,dimension:v.dimension,designProviders:v.designProviders,parallel:v.parallel,checkControls:v.checkControls};}catch{}}});
   await page.goto(base+'/game');
   await page.locator('#ai-idea').fill(prompt);
   await page.locator('[data-game-dimension='+dimension+']').click();
   const started=Date.now();await page.locator('#ai-build').click();
   await waitReady(page);
   assert.ok(data?.source==='ai'&&data?.provider&&data?.checkControls===true,'Missing verified AI-generation response or PR contract');
   item.generation={...data,elapsedMs:Date.now()-started};
   item.reviewText=await page.locator('#ai-review-report').textContent();
   const code=await page.locator('#ai-source').inputValue();
   assert.ok(code.length>=300);
   item.sourceSha256=hash(code);item.sourceChars=code.length;
   await writeFile(join(dir,'game.html'),code);
   await mkdir(join(dir,'chromium'));item.chromium=await inspect(page,join(dir,'chromium'));
   // Replay the exact generated source through the real saved-game UI. The
   // replay cannot incur extra paid repair requests; if needed, fail instead.
   const mobile=await mc.newPage();
   await mobile.route('**/api/game/repair',route=>route.abort());
   await mobile.addInitScript(entry=>localStorage.setItem('nexora-my-games-v1',JSON.stringify([entry])),{id:'live-qa-'+id,title:'Live QA '+id,idea:prompt,html:code,dimension,checkControls:true,review:{status:data.review||'needs_review',issues:[]},createdAt:Date.now()});
   await mobile.goto(base+'/game');
   await mobile.locator('.nx-library-open').first().click();
   await mobile.waitForFunction(()=>['ai-close-game','ai-error'].some(id=>{const el=document.getElementById(id);return el&&!el.hidden&&el.getBoundingClientRect().width>0}),null,{timeout:45000});
   assert.ok(!await mobile.locator('#ai-error').isVisible(),'Mobile replay failed');
   await mkdir(join(dir,'webkit'));item.webkit=await inspect(mobile,join(dir,'webkit'),true);
   item.status='browser_smoke_pass_manual_review_required';
  }catch(error){item.status='failed';item.error=String(error?.name||'Error');process.exitCode=1;break;}
  finally{await dc.close();await mc.close();await save();}
 }
}finally{await desktop?.close();await phone?.close();report.finishedAt=new Date().toISOString();await save();}
console.log('Report:',join(output,'report.json'));
