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
      for(const [query,key] of [['  МАТЕМАТИКА! ','math'],['квадратное уравнение','math'],['афиша','image'],['слайды','project'],['заработок','earn']]){
        await search.fill(query);
        assert.deepEqual(await page.locator('#tools .tile:visible').evaluateAll(nodes=>nodes.map(el=>el.dataset.tool)),[key],query);
      }
      await search.fill('3d игра');
      assert.equal(await page.locator('#tools .tile:visible').count(),0,'Game Studio is temporarily hidden');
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

test('Recent tools use current destinations and list each tool once', {timeout:30000}, async t=>{
 const lobby=await start(t,'nexora/server.js');
 const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
 t.after(()=>browser.close());
 const page=await browser.newPage({reducedMotion:'reduce'});
 await page.context().route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin!==lobby)return route.abort();
  return url.pathname==='/studio/project/'?route.fulfill({body:'Project Studio'}):route.continue();
 });
 await page.addInitScript(()=>{
  const saved=[
   {id:'project',title:'Проект',href:'https://old.example/'},
   {id:'project',title:'Проект'},
   {id:'math',title:'Математика'},
   {id:'image',title:'Изображение'},
   {id:'earn',title:'Задания'}
  ];
  if(location.pathname==='/')localStorage.setItem('nexora-recent-tools',JSON.stringify(saved));
 });
 await page.goto(lobby,{waitUntil:'domcontentloaded'});
 const recent=page.locator('#recent-list a');
 assert.deepEqual(await recent.evaluateAll(links=>links.map(link=>new URL(link.href).pathname)),
  ['/studio/project/','/studio/math/','/studio/image/']);
 await page.locator('#recent-view-all').click();
 const rows=page.locator('#recent-history-list button');
 assert.equal(await rows.count(),4);
 const target=await page.locator('#tools [data-tool="project"]').getAttribute('target');
 const studio=target==='_blank'?(await Promise.all([page.waitForEvent('popup',{timeout:5000}),rows.first().click()]))[0]:page;
 if(studio===page)await rows.first().click();
 await studio.waitForURL(lobby+'/studio/project/',{timeout:5000});
 assert.deepEqual(await studio.evaluate(()=>JSON.parse(localStorage.getItem('nexora-recent-tools')).map(item=>item.id)),
  ['project','math','image','earn']);
});

test('Quest wizard asks device and browser, public invite shows name, no browser-mode reward', {timeout:30000}, async t=>{
 const lobby=await start(t,'nexora/server.js');
 const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
 t.after(()=>browser.close());
 const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 const code='c901b274-7210-44bc-8297-948efcf09c13';let claims=0;
 await context.route('**/*',route=>{
  const u=new URL(route.request().url());if(u.origin!==lobby)return route.abort();
  if(u.pathname==='/api/quests')return route.fulfill({json:{code,shareUrl:lobby+'/r/'+code,earned:0,registrations:0,purchases:0,installed:false,telegram:false,installChallenge:'test'}});
  if(u.pathname==='/api/me')return route.fulfill({json:{usage:{freeRequestsRemaining:3,paidCredits:0}}});
  if(u.pathname==='/api/quests/install'){claims++;return route.fulfill({status:403,json:{}});}
  if(u.pathname==='/api/referrals/'+code)return route.fulfill({json:{name:'Тестовый пользователь'}});
  if(u.pathname.startsWith('/quest-photo/'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#ddd"/></svg>'});
  return route.continue();
 });
 const page=await context.newPage();
 await page.goto(lobby+'/earn');
 await page.getByRole('button',{name:'Выполнить',exact:true}).click();
 assert.equal(await page.locator('#stepCount').textContent(),'Вопрос 1 из 5');
 assert.equal(await page.locator('#next').isDisabled(),true);
 await page.getByRole('button',{name:'iPhone / iPad'}).click();await page.locator('#next').click();
 await page.getByRole('button',{name:'Safari',exact:true}).click();await page.locator('#next').click();
 await page.getByRole('button',{name:'Да, получилось'}).click();await page.locator('#next').click();
 await page.getByRole('button',{name:'Да, приложение добавлено'}).click();await page.locator('#next').click();
 await page.getByRole('button',{name:'Да, уже открыл'}).click();await page.locator('#next').click();
 assert.equal(claims,0);assert.match(await page.locator('#message').textContent(),/открыто в браузере/);
 assert.equal(await page.locator('.quest-photo').count(),4);
 await page.goto(lobby+'/r/'+code);await page.getByRole('heading',{name:'Вас пригласил Тестовый пользователь'}).waitFor();
 assert.equal(await page.locator('#register').getAttribute('href'),'/auth/start?mode=register&next=%2Fearn&ref='+code);
 await context.close();
});
