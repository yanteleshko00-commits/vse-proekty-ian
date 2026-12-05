import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {chromium,webkit} from 'playwright';
const pages=[
 ['text','nexora-text-studio','index.html','#topic-wizard','.wizard-options','.wizard-choice','.wizard-topic-preview','.wizard-question','.wizard-actions','#wizard-next'],
 ['math','nexora-math-studio','index.html','#nxquiz','.nxq-options','.nxq-option','.nxq-preview','.nxq-question','.nxq-actions','#nxq-next'],
 ['image','nexora-image-studio/public','index.html','#nxquiz','.nxq-options','.nxq-option','.nxq-preview','.nxq-question','.nxq-actions','#nxq-next'],
 ['game','nexora/public','game.html','#nxquiz','.nxq-options','.nxq-option','.nxq-preview','.nxq-question','.nxq-footer','#nxq-next'],
 ['project','public','index.html','#nxq-project','.nxqp-options','.nxqp-option','.nxqp-card','.nxqp-question','.nxqp-actions','#nxqp-next']
];
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png'};
async function serverFor(root,entry){
 const base=resolve(root),server=createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path.startsWith('/api/')||path.startsWith('/auth/')){res.writeHead(503,{'content-type':'application/json'});res.end('{}');return;}
 const file=resolve(base,'.'+(path==='/'?'/'+entry:path));if(!file.startsWith(base+sep)){res.writeHead(403);res.end();return;}
 res.writeHead(200,{'content-type':mime[extname(file)]||'application/octet-stream'});res.end(await readFile(file));
 }catch{if(!res.headersSent)res.writeHead(404);res.end();}});
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)});
 return {server,url:'http://127.0.0.1:'+server.address().port};
}
test('all questionnaire overlays fit mobile and inherit light/dark palette in Chromium and WebKit',{timeout:240000},async()=>{
 for(const [engine,engineName] of [[chromium,'Chromium'],[webkit,'WebKit']]){
 const browser=await engine.launch();
 try{
 for(const [name,root,entry,quiz,options,option,preview,question,actions,next] of pages){
 const {server,url}=await serverFor(root,entry);
 try{
 for(const viewport of [{width:320,height:568},{width:375,height:667},{width:390,height:844},{width:844,height:390},{width:1280,height:800}]){
 const context=await browser.newContext({viewport,colorScheme:'light',reducedMotion:'reduce'});
 try{
 const page=await context.newPage();await page.route('**/*',r=>r.request().url().startsWith(url+'/')?r.continue():r.abort());
 await page.goto(url+'/',{waitUntil:'domcontentloaded'});
 // Exercise the real rendered dialog DOM with worst-case first-step content;
 // do not call generation endpoints in browser layout QA.
 await page.evaluate(({quiz,options,option,preview,question})=>{
  const q=document.querySelector(quiz);q.hidden=false;
  if(quiz==='#topic-wizard')document.getElementById('wizard-flow').hidden=false;
  q.querySelector(preview+' strong').textContent='Сочинение на тему «Почему важно беречь природу» с введением, примерами и выводом.';
  q.querySelector(question).textContent='Какой текст нужно составить?';
  const choices=q.querySelector(options);choices.hidden=false;choices.replaceChildren();
  for(let i=0;i<9;i++){const btn=document.createElement('button');btn.className=option.slice(1);btn.textContent=['Сочинение','Статья','Пост','Письмо','E-mail','Рассказ','Доклад','Описание','Другое'][i];btn.setAttribute('aria-pressed',String(i===0));choices.append(btn);}
 },{quiz,options,option,preview,question});
 for(const theme of ['light','dark']){
 const actual=await page.evaluate(({quiz,option,preview,actions,next,theme})=>{
  document.documentElement.dataset.theme=theme;
  const q=document.querySelector(quiz),r=q.getBoundingClientRect(),s=getComputedStyle(q);
  const a=q.querySelector(actions),b=q.querySelector(next);
  q.scrollTop=q.scrollHeight;
  const ar=a.getBoundingClientRect(),br=b.getBoundingClientRect();
  const tile=q.querySelector(option),pr=q.querySelector(preview);
  return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight,client:q.clientWidth,scroll:q.scrollWidth,bg:s.backgroundColor,img:s.backgroundImage,body:getComputedStyle(document.body).backgroundColor,preview:getComputedStyle(pr).backgroundColor,choice:getComputedStyle(tile).color,actionsBottom:ar.bottom,nextBottom:br.bottom,nextTop:br.top,nextWidth:br.width,nextHeight:br.height,portal:q.parentElement===document.body};
 },{quiz,option,preview,actions,next,theme});
 const note=engineName+' '+name+' '+viewport.width+'x'+viewport.height+' '+theme+' '+JSON.stringify(actual);
 assert.ok(actual.portal,note);assert.ok(Math.abs(actual.left)<=1&&Math.abs(actual.top)<=1&&Math.abs(actual.right-actual.width)<=1&&Math.abs(actual.bottom-actual.height)<=2,note);
 assert.ok(actual.scroll<=actual.client+1,note);assert.equal(actual.img,'none',note);assert.equal(actual.bg,actual.body,note);
 assert.equal(actual.bg,theme==='dark'?'rgb(24, 25, 30)':'rgb(255, 255, 255)',note);
 assert.equal(actual.preview,theme==='dark'?'rgb(35, 36, 42)':'rgb(245, 245, 247)',note);
 assert.ok(actual.nextBottom<=actual.height+1&&actual.nextTop>=-1&&actual.nextWidth>0&&actual.nextHeight>=43,note);
 console.log('PASS '+note);
 }
 }finally{await context.close();}
 }
 }finally{await new Promise(r=>server.close(r));}
 }
 }finally{await browser.close();}
 }
});
