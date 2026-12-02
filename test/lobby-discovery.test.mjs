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

test('Lobby search, mobile geometry and examples through actual gateway', {timeout:90000}, async t=>{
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
      if(width!==390)continue;
      for(const [label,destination,field,value] of [
        ['Солнечная система','project','topic',/Солнечная система/],
        ['Квадратное уравнение','math','problem',/x² − 5x \+ 6/],
        ['Афиша фестиваля','image','prompt',/Афиша школьного фестиваля/]
      ]){
        await page.goto(lobby,{waitUntil:'domcontentloaded'});
        await page.getByRole('link',{name:label}).click();
        await page.waitForURL(new RegExp('/studio/'+destination+'/'));
        await page.waitForFunction(field=>document.getElementById(field)?.value,field,{timeout:5000}).catch(async e=>{throw Error(destination+' '+page.url()+' '+(await page.title())+' '+e.message)});
        assert.match(await page.locator('#'+field).inputValue(),value);
        if(destination==='project')assert.equal(await page.locator('#slides').inputValue(),'8');
      }
      assert.deepEqual(generation,[]);
    }finally{await context.close()}
  }
});
