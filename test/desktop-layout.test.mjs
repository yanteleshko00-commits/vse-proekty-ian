import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {chromium,webkit} from 'playwright';

const pages=[
 ['lobby','nexora/public','index.html','#tools'],
 ['chat','nexora/public','chat.html','.composer'],
 ['game','nexora/public','game.html','.ai-workspace'],
 ['admin','nexora','developer-console.html','main'],
 ['image','nexora-image-studio/public','index.html','.layout'],
 ['math','nexora-math-studio','index.html','#workspace'],
 ['text','nexora-text-studio','index.html','.workspace'],
 ['project','public','index.html','#generator']
];
const sizes=[{width:1024,height:768},{width:1280,height:800},{width:1440,height:900},{width:1920,height:1080},{width:2560,height:1440},{width:390,height:844}];
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.json':'application/json'};
async function startServer(root,entry){
 const base=resolve(root);
 const server=createServer(async(req,res)=>{
   try {
     const pathname=new URL(req.url,'http://localhost').pathname;
     if(pathname.startsWith('/api/')||pathname.startsWith('/auth/')){res.writeHead(503,{'content-type':'application/json'});res.end('{"ok":false,"error":"offline layout test"}');return;}
     const file=resolve(base,'.'+(pathname==='/'?'/'+entry:pathname));
     if(!file.startsWith(base+sep)) {res.writeHead(403);res.end();return;}
     const data=await readFile(file);
     res.writeHead(200,{'content-type':mime[extname(file)]||'application/octet-stream'});res.end(data);
   } catch {res.writeHead(404);res.end();}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 return {server,url:'http://127.0.0.1:'+server.address().port};
}
for(const [name,root,entry,selector] of pages){
 test(name+' responsive geometry (Chromium and WebKit)',{timeout:120000},async()=>{
  const {server,url}=await startServer(root,entry);
  try{
   for(const [engine,engineName] of [[chromium,'Chromium'],[webkit,'WebKit']]){
    const browser=await engine.launch();
    try{
     for(const viewport of sizes){
      const context=await browser.newContext({viewport,reducedMotion:'reduce',colorScheme:'light'});
      try{
       const page=await context.newPage();
       await page.route('**/*',route=>route.request().url().startsWith(url+'/')?route.continue():route.abort());
       await page.goto(url+'/',{waitUntil:'domcontentloaded'});
       await page.locator(selector).first().waitFor({state:'attached'});
       const actual=await page.evaluate(sel=>{
         const el=document.querySelector(sel);const b=el.getBoundingClientRect();
         return {width:innerWidth,scroll:document.documentElement.scrollWidth,body:document.body.scrollWidth,mainWidth:b.width,mainLeft:b.left,mainRight:b.right,style:!!document.getElementById('nx-desktop-layout-v5')};
       },selector);
       const note=engineName+' '+viewport.width+'x'+viewport.height+' '+JSON.stringify(actual);
       assert.ok(actual.style,note);
       assert.ok(actual.scroll<=actual.width+2,note);
       assert.ok(actual.mainWidth>0&&actual.mainLeft>=-2&&actual.mainRight<=actual.width+2,note);
       const plateSelector={lobby:'.hero',image:'.intro',math:'.intro',text:'.hero',game:'.hero',project:'.nx-project-hero'}[name];
       if(plateSelector){
        const spacing=await page.evaluate(sel=>{
         const plate=document.querySelector(sel),box=plate.getBoundingClientRect(),title=plate.querySelector('h1'),range=document.createRange();
         range.selectNodeContents(title);
         const rects=[...range.getClientRects()].filter(r=>r.width>0&&r.height>0);
         const style=getComputedStyle(plate);
         return {style:!!document.getElementById('nx-plate-spacing-v1'),paddingLeft:parseFloat(style.paddingLeft),paddingRight:parseFloat(style.paddingRight),left:Math.min(...rects.map(r=>r.left))-box.left,right:box.right-Math.max(...rects.map(r=>r.right))};
        },plateSelector);
        const detail=note+' hero spacing '+JSON.stringify(spacing);
        assert.ok(spacing.style,detail);
        assert.ok(spacing.paddingLeft>=17&&spacing.paddingRight>=17,detail);
        assert.ok(spacing.left>=15&&spacing.right>=15,detail);
       }
       if(name!=='admin'){
        const theme=await page.evaluate(()=>{
         document.documentElement.dataset.theme='dark';
         const body=getComputedStyle(document.body),footer=document.querySelector('footer:not([hidden])'),links=document.querySelector('.nx-footer-links');
         const tile=document.querySelector('.feature-strip .feature,.steps .step,.examples .example,.prompts .prompt');
         return {style:!!document.getElementById('nx-editorial-v13'),body:body.backgroundColor,footer:footer?getComputedStyle(footer).backgroundColor:null,links:links?getComputedStyle(links).backgroundColor:null,tile:tile?{bg:getComputedStyle(tile).backgroundColor,border:getComputedStyle(tile).borderRadius}:null};
        });
        assert.ok(theme.style,note);
        assert.equal(theme.body,'rgb(24, 25, 30)',name+' dark canvas');
        if(theme.footer)assert.equal(theme.footer,'rgba(0, 0, 0, 0)',name+' footer');
        if(theme.links)assert.equal(theme.links,'rgba(0, 0, 0, 0)',name+' footer links');
        if(theme.tile){assert.equal(theme.tile.bg,'rgba(0, 0, 0, 0)',name+' flat list');assert.equal(theme.tile.border,'0px',name+' flat radius');}
       }
       if(name==='lobby'){
        const cards=await page.evaluate(()=>{const grid=document.querySelector('#tools'),items=[...grid.querySelectorAll('a.tile')];return {count:items.length,tools:items.map(el=>el.dataset.tool),columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,ratio:items.map(el=>{const b=el.getBoundingClientRect();return b.width/b.height}),radius:parseFloat(getComputedStyle(items[0]).borderRadius)};});
        assert.equal(cards.count,6);assert.deepEqual(cards.tools.sort(),['chat','earn','image','math','project','text']);assert.equal(cards.columns,viewport.width<=760?2:3);assert.ok(cards.ratio.every(r=>Math.abs(r-1)<.04),JSON.stringify(cards));assert.ok(cards.radius>=16);
        const plans=await page.locator('.plan-grid .plan-card').evaluateAll(nodes=>nodes.map(el=>({title:el.querySelector('h3').textContent,price:el.querySelector('.plan-price').textContent,count:el.querySelector('.plan-count').textContent,bg:getComputedStyle(el).backgroundColor,radius:parseFloat(getComputedStyle(el).borderRadius)})));
        assert.deepEqual(plans.map(({title,price,count})=>[title,price,count]),[['Бесплатно','0 ₽','3'],['Mini','99 ₽','5'],['Pro','299 ₽','20'],['Max','499 ₽','50']]);
        assert.ok(plans.every(p=>p.bg!=='rgba(0, 0, 0, 0)'&&p.radius>=16),JSON.stringify(plans));
       }
       console.log('PASS '+name+' '+note);
      } finally {await context.close();}
     }
    } finally {await browser.close();}
   }
  } finally {await new Promise(r=>server.close(r));}
 });
}
