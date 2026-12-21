import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
const pages=["nexora-image-studio/public/index.html","nexora-math-studio/index.html","nexora-text-studio/index.html","nexora/public/billing.html","nexora/public/chat.html","nexora/public/game.html","nexora/public/index.html","public/index.html","public/billing.html","nexora/developer-console.html","nexora/public/argosha-embed.html","nexora/public/deepseek-admin.html"];
test('mobile viewport remains stable in WebKit and Chromium', {timeout:180000}, async()=>{
 for(const [name,engine] of [['WebKit',webkit],['Chromium',chromium]]){
  const browser=await engine.launch();
  try{
   for(const width of [320,390]){
    const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2,reducedMotion:'reduce'});
    try{
     const page=await context.newPage();
     await page.route('**/*',r=>r.abort());
     for(const file of pages){
      const html=await readFile(file,'utf8');
      await page.goto('about:blank');
      await page.setContent(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''),{waitUntil:'domcontentloaded'});
      const actual=await page.evaluate(()=>{
       const root=document.documentElement;
       const fontSizes=[...document.querySelectorAll('input:not([type]),input[type=text],input[type=search],input[type=email],input[type=password],input[type=number],input[type=tel],input[type=url],input[type=date],input[type=time],textarea,select,[contenteditable=true]')].filter(el=>el.getClientRects().length).map(el=>parseFloat(getComputedStyle(el).fontSize));
       // Simulate accidental horizontal programmatic scrolling with extra-long content.
       const probe=document.createElement('div');probe.style.cssText='width:180vw;height:1px;pointer-events:none';document.body.append(probe);
       window.scrollTo(400,0);
       const result={style:!!document.getElementById('nx-mobile-scroll-stability-v1'),overflow:getComputedStyle(root).overflowX,overscroll:getComputedStyle(root).overscrollBehaviorX,touch:getComputedStyle(root).touchAction,scale:visualViewport?.scale||1,x:scrollX,fontSizes};
       probe.remove();window.scrollTo(0,0);return result;
      });
      const note=name+' '+width+' '+file+' '+JSON.stringify(actual);
      assert.ok(actual.style,note);
      assert.ok(['hidden','clip'].includes(actual.overflow),note);
      assert.equal(actual.overscroll,'none',note);
      assert.equal(actual.touch,'manipulation',note);
      assert.ok(actual.fontSizes.every(x=>x>=16),note);
      // Browsers differ on programmatic scroll into overflow:hidden; verify actual clipped viewport below.
      const geometry=await page.evaluate(()=>({width:innerWidth,client:document.documentElement.clientWidth,x:scrollX}));
      assert.ok(geometry.client<=geometry.width+2,note);
      assert.ok(Math.abs(geometry.x)<=1,note);
      console.log('PASS '+note);
     }
    }finally{await context.close();}
   }
  }finally{await browser.close();}
 }
});
