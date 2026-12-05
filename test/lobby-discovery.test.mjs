import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {chromium} from 'playwright';

async function availablePort(){
  const socket=createServer();
  socket.listen(0,'127.0.0.1');
  await once(socket,'listening');
  const port=socket.address().port;
  await new Promise(resolve=>socket.close(resolve));
  return port;
}

async function start(t, entry, extra={}){
  const port=await availablePort();
  const url='http://127.0.0.1:'+port;
  // No real provider credentials, third-party routes, or automatic generation in this test.
  const child=spawn(process.execPath,[entry],{env:{PATH:process.env.PATH,NODE_ENV:'development',PORT:String(port),APP_URL:url,...extra},stdio:['ignore','pipe','pipe']});
  let output='';
  child.stdout.on('data',data=>{output+=data});
  child.stderr.on('data',data=>{output+=data});
  t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill()});
  for(let n=0;n<80;n++){
    if(child.exitCode!==null)break;
    const available=await fetch(url+'/',{signal:AbortSignal.timeout(1000)}).then(r=>r.ok).catch(()=>false);
    if(available)return url;
    await new Promise(resolve=>setTimeout(resolve,125));
  }
  throw Error(entry+' failed to start: '+output);
}

test('Lobby search, mobile geometry and tool navigation through actual gateway', {timeout:90000}, async t=>{
  const [images,math,project]=await Promise.all([
    start(t,'nexora-image-studio/server.js'),
    start(t,'nexora-math-studio/server.js'),
    start(t,'server.js')
  ]);
  const lobby=await start(t,'nexora/server.js',{IMAGE_STUDIO_URL:images,MATH_STUDIO_URL:math,PROJECT_GENERATOR_URL:project});
  const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
  t.after(()=>browser.close());
  for(const [width,height,colorScheme] of [[320,740,'light'],[390,844,'dark'],[1440,900,'light']]){
    const context=await browser.newContext({viewport:{width,height},colorScheme,reducedMotion:'reduce'});
    try{
      const generation=[];
      await context.route('**/*',route=>{
        const req=route.request(),url=new URL(req.url());
        if(req.method()==='POST'&&/\/(?:api\/(?:images\/generate|solve|generate-project|generate|suggest-topics))/.test(url.pathname)){
          generation.push(url.pathname);return route.abort();
        }
        return url.origin===lobby?route.continue():route.abort();
      });
      const page=await context.newPage();
      await page.goto(lobby,{waitUntil:'domcontentloaded'});
      assert.equal(await page.locator('#greeting').innerText(),'От идеи\nк результату.');
      assert.equal(await page.locator('#tools .tile:visible').count(),6);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow at '+width);
      const search=page.getByRole('searchbox');
      for(const [query,key] of [['  МАТЕМАТИКА! ','math'],['квадратное уравнение','math'],['афиша','image'],['слайды','project'],['3d игра','game']]){
        await search.fill(query);
        assert.deepEqual(await page.locator('#tools .tile:visible').evaluateAll(nodes=>nodes.map(el=>el.dataset.tool)),[key],query);
      }
      await search.fill('несуществующий запрос');
      await page.locator('#search-empty').waitFor();
      await page.getByRole('button',{name:'Показать все инструменты'}).click();
      assert.equal(await page.locator('#tools .tile:visible').count(),6);
      await search.fill('текст');
      await search.press('Escape');
      assert.equal(await search.inputValue(),'');
      for(const label of ['Солнечная система','Квадратное уравнение','Афиша фестиваля']){
        assert.equal(await page.getByRole('link',{name:label,exact:true}).count(),0,'Removed example link: '+label);
      }
      if(width!==390)continue;
      for(const [destination,field] of [['project','topic'],['math','problem'],['image','prompt']]){
        await page.goto(lobby,{waitUntil:'domcontentloaded'});
        const tile=page.locator('#tools a[data-tool="'+destination+'"]');
        const href=await tile.getAttribute('href');
        assert.equal(href,'/studio/'+destination+'/');
        const target=await tile.getAttribute('target');
        let studio=page;
        if(target==='_blank'){
          [studio]=await Promise.all([page.waitForEvent('popup'),tile.click()]);
        }else await tile.click();
        await studio.waitForURL(new RegExp('/studio/'+destination+'/'));
        await studio.locator('#'+field).waitFor({state:'attached',timeout:15000});
        if(studio!==page)await studio.close();
      }
      assert.deepEqual(generation,[]);
    }finally{await context.close()}
  }
});

/* Temporary owner-requested live QA. Never merge this paid probe into main. */
if(process.env.GITHUB_HEAD_REF==='qa/live-generators-20261205'){
test('One bounded live request per NEXORA generator', {timeout:480000}, async()=>{
 const {randomUUID}=await import('node:crypto');
 const lobby='https://nexora-lobby.onrender.com';
 const image='https://nexora-image-studio.onrender.com';
 const math='https://nexora-math-studio.onrender.com';
 const text='https://nexora-text-studio.onrender.com';
 const project='https://vse-proekty-ian-1.onrender.com';
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const clean=v=>String(v||'').replace(/(?:sk-[A-Za-z0-9_-]+|Bearer\s+\S+|https?:\/\/\S+)/gi,'[redacted]').slice(0,180);
 async function call(base,path,body,extra={},method='POST'){
   const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json','Origin':base,...extra},body:method==='GET'?undefined:JSON.stringify(body),signal:AbortSignal.timeout(35000),redirect:'error'});
   const d=await r.json().catch(()=>null);
   return {status:r.status,d,cookie:r.headers.get('set-cookie')?.split(';')[0]};
 }
 async function check(name,fn){const start=Date.now();try{const v=await fn();console.log('LIVE_QA '+JSON.stringify({name,ms:Date.now()-start,...v}));return v;}catch(e){const v={pass:false,error:clean(e.cause?.code||e.name||e.message)};console.log('LIVE_QA '+JSON.stringify({name,ms:Date.now()-start,...v}));return v;}}
 function summary(r,valid){return {pass:r.status>=200&&r.status<300&&!!valid,status:r.status,provider:clean(r.d?.provider),error:r.status>=400?clean(r.d?.error||r.d?.message):undefined,detail:valid?'validated result':clean(r.d?.message||r.d?.error||'missing result')};}
 async function background(base,path,body,valid){
   const id=randomUUID();let r=await call(base,path,body,{'x-nexora-job':id});
   if(r.status!==202)return summary(r,valid(r.d));
   const until=Date.now()+240000;
   while(Date.now()<until){await wait(5000);try{r=await call(base,path,{}, {'x-nexora-job-poll':id});}catch{continue;}if(r.status!==202)return summary(r,valid(r.d));}
   return {pass:false,status:202,error:'poll deadline; no duplicate paid start'};
 }
 const validText=v=>typeof v==='string'&&v.trim().length>0;
 await Promise.all([
 check('chat',()=>background(lobby,'/api/nexora-chat',{model:'auto',messages:[{role:'user',content:'Сколько будет 2 плюс 2? Ответь одним числом.'}]},d=>validText(d?.answer)&&/\b4\b/.test(d.answer))),
 check('math',()=>background(math,'/api/solve',{problem:'Решите уравнение 2x + 3 = 7.',kind:'algebra',grade:6,level:'basic'},d=>d?.ok&&d?.solution?.answer&&d?.solution?.steps?.length)),
 check('text',()=>background(text,'/api/generate',{action:'create',topic:'Короткий абзац о пользе чтения книг.',format:'post',tone:'friendly',size:'short',language:'ru'},d=>d?.ok&&validText(d.text))),
 check('image',()=>background(image,'/api/images/generate',{prompt:'A simple red apple on a plain white background',ratio:'square',style:'realistic',quality:'standard'},d=>typeof d?.image==='string'&&d.image.startsWith('data:image/')&&d.image.length>1000)),
 check('game',async()=>{const id=randomUUID();let r=await call(lobby,'/api/game/code',{idea:'Простая двумерная игра: игрок двигает квадрат стрелками, собирает звёзды, получает очки.',dimension:'2d',requestId:id});const until=Date.now()+360000;while(r.status===202&&Date.now()<until){await wait(6500);try{r=await call(lobby,'/api/game/code',{jobId:id});}catch{continue;}}return summary(r,typeof r.d?.html==='string'&&r.d.html.length>500);}),
 check('project',async()=>{const id=randomUUID();let r=await call(project,'/api/generate-project/start',{topic:'Польза чтения книг',slidesCount:7,requestId:id});if(r.status!==202||!r.d?.jobId)return summary(r,false);const cookie=r.cookie;const until=Date.now()+360000;while(Date.now()<until){await wait(7000);try{r=await call(project,'/api/generation-jobs/'+encodeURIComponent(id),null,cookie?{Cookie:cookie}:{},'GET');}catch{continue;}if(r.d?.status==='completed')return summary(r,!!r.d.result);if(r.status>=400||['failed','interrupted'].includes(r.d?.status))return summary(r,false);}return {pass:false,error:'project poll deadline'};})
 ]);
});
}
