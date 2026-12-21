import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import JSZip from 'jszip';
import {createTelegramProjectPayment} from '../nexora/telegram-project-checkout.js';
import {safePhoto,subjects,natureScene} from '../presentation-photo-search.js';
import {lockedDeckPlan} from '../nexora/telegram-blur-files.js';
process.env.NODE_ENV='test';
const {attachImages,preparePhotosForDeck,createPptxBuffer,createPresentationPdfBuffer}=await import('../server.js');
const plan=()=>({title:'Дикая природа',summary:'Как беречь природу',slides:Array.from({length:12},(_,i)=>({type:i===0?'cover':i===1?'quote':'image',title:i===0?'Мир без людей':i===1?'Леса и животные':'Скрытое содержание '+i,quote:'Вместе сохраняем нашу природу',imageQuery:i===0?'dense boreal forest with mountains and birds':i===1?'brown bear fishing by mountain stream':'pine forest',isProductSlide:i===11}))});
test('File search and article photos put real media in both preview slides',async t=>{
 const p=plan();
 const photo=await sharp(natureScene(p,0)).jpeg().toBuffer(),other=await sharp(natureScene(p,1)).jpeg().toBuffer();
 const product=await sharp(photo).resize(333).png().toBuffer();
 p.slides.at(-1).imageBytes=product;
 const calls=[];
 t.mock.method(globalThis,'fetch',async value=>{
  const u=new URL(value);calls.push(u);
  if(u.hostname==='upload.wikimedia.org'){
   return new Response(u.pathname.includes('bear')?other:u.pathname.includes('broken')?'not an image':photo,{headers:{'content-type':'image/jpeg'}});
  }
  assert.ok(['commons.wikimedia.org','en.wikipedia.org','ru.wikipedia.org'].includes(u.hostname));
  const q=u.searchParams.get('gsrsearch');
  if(q==='boreal forest')return Response.json({query:{pages:[1,2].map(n=>({title:'File:Boreal forest '+n+'.jpg',index:n,imageinfo:[{mime:'image/jpeg',url:'https://upload.wikimedia.org/'+(n===1?'broken':'forest')+'.jpg'}]}))}});
  if(q==='brown bear'&&u.searchParams.get('prop')==='pageimages')return Response.json({query:{pages:[{title:'Brown bear',pageimage:'Brown bear.jpg',thumbnail:{width:1250,height:1010,source:'https://upload.wikimedia.org/bear.jpg'}}]}});
  return Response.json({query:{pages:{}}});
 });
 await attachImages(p);await preparePhotosForDeck(p);
 assert.match(p.slides[0].imageUrl,/forest.jpg/);assert.match(p.slides[1].imageUrl,/bear.jpg/);assert.equal(p.slides[11].imageBytes,product);
 const deck=await lockedDeckPlan(p,sharp);
 const locked=await JSZip.loadAsync(await createPptxBuffer(deck));
 const full=await JSZip.loadAsync(await createPptxBuffer(p));
 for(let n=1;n<=12;n++){
  const xml=await locked.file('ppt/slides/slide'+n+'.xml').async('string');
  assert.match(xml,/<p:pic>/);
  if(n>2){assert.doesNotMatch(xml,/<a:t>|Скрытое/);continue;}
  for(const z of [locked,full]){
   const rel=await z.file('ppt/slides/_rels/slide'+n+'.xml.rels').async('string');
   const name=rel.match(/Target="\.\.\/media\/([^"]+)"/)[1];
   const image=await z.file('ppt/media/'+name).async('nodebuffer');
   assert.ok(p.slides[n-1].imageBytes.equals(image));
  }
 }
 for(const entry of locked.file(/^ppt\/media\/[^/]+$/))assert.ok(!(await entry.async('nodebuffer')).equals(product));
 if(process.env.PHOTO_QA)await (await import('node:fs/promises')).writeFile('../qa.pdf',await createPresentationPdfBuffer(deck));
});
test('Topic-specific offline illustrations, no unrelated image or unsafe download',async()=>{
 const p=plan();await preparePhotosForDeck(p);
 for(const slide of p.slides.slice(0,2)){assert.match(slide.imageCredit,/иллюстрация/);assert.equal((await sharp(slide.imageBytes).metadata()).format,'jpeg');}
 assert.equal(natureScene({title:'Математика',slides:[{}]},0),null);
 assert.equal(safePhoto('https://upload.wikimedia.org.example.net/x.jpg'),false);
 assert.equal(safePhoto('https://upload.wikimedia.org:8443/x.jpg'),false);
 assert.equal(safePhoto('https://upload.wikimedia.org/a.svg/1280px-a.svg.png'),false);
 assert.equal(subjects('wide aerial solar panels on a rooftop')[0],'solar panels');
});
test('YooKassa readiness uses only GET /me, validates the live account, preserves approval gates',async()=>{
 const env={YOOKASSA_SHOP_ID:'123',YOOKASSA_SECRET_KEY:'live_fixture',PAYMENT_WEBHOOK_SECRET:'x'.repeat(40),YOOKASSA_MODE:'live',YOOKASSA_LIVE_APPROVED:'1',YOOKASSA_PUBLIC_PURCHASES:'1'};
 const calls=[];let account={account_id:'123',test:false,status:'enabled'};
 const fetcher=async(url,o)=>{calls.push([url,o.method]);return Response.json(account)};
 const pay=createTelegramProjectPayment({env,fetcher});
 assert.equal(await pay.checkShop(),'verified');account.test=true;assert.equal(await pay.checkShop(),'wrong_shop');
 account.test=false;account.status='disabled';assert.equal(await pay.checkShop(),'not_enabled');
 const disabled=createTelegramProjectPayment({env:{...env,YOOKASSA_LIVE_APPROVED:'0'},fetcher});
 assert.equal(await disabled.checkShop(),'not_configured');assert.deepEqual(calls,Array(3).fill(['https://api.yookassa.ru/v3/me','GET']));
});
