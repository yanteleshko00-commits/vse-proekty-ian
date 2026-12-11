import test from 'node:test';
import assert from 'node:assert/strict';
process.env.NODE_ENV = 'test';
const {createPptxBuffer,createPresentationPdfBuffer}=await import('../server.js');
const plan={title:'Школьный проект о чтении',summary:'Проверка создания файлов на русском языке.',slides:[
  {type:'cover',title:'Школьный проект о чтении',subtitle:'Польза чтения для школьников'},
  {type:'bullets',title:'Зачем читать',body:'Чтение развивает внимание и словарный запас.',bullets:['Выбираем книгу','Читаем каждый день','Обсуждаем прочитанное']},
  {type:'quote',title:'Вывод',quote:'Регулярное чтение помогает учиться.'}
]};
test('PPTX generation creates a real OpenXML ZIP with three slides',async()=>{
 const data=await createPptxBuffer(plan);
 assert.ok(Buffer.isBuffer(data)&&data.length>5000);
 assert.equal(data.subarray(0,4).toString('hex'),'504b0304');
 for(let i=1;i<=3;i++)assert.ok(data.includes(Buffer.from('ppt/slides/slide'+i+'.xml')));
 assert.ok(!data.includes(Buffer.from('ppt/slides/slide4.xml')));
});
test('PDF generation creates a real PDF with the expected number of pages',async()=>{
 const data=await createPresentationPdfBuffer(plan);
 assert.ok(Buffer.isBuffer(data)&&data.length>1000);
 assert.equal(data.subarray(0,5).toString(),'%PDF-');
 const source=data.toString('latin1');
 assert.equal((source.match(/\/Type\s*\/Page\b/g)||[]).length,3);
 assert.ok(source.includes('%%EOF'));
});

test('provider failure after project foundation still produces a booklet and a truthful slide count',async t=>{
 const previousToken=process.env.NEXORA_CHAT_INTERNAL_TOKEN;
 process.env.NEXORA_CHAT_INTERNAL_TOKEN='local-presentation-fixture'.repeat(2);
 t.after(()=>{
  if(previousToken===undefined)delete process.env.NEXORA_CHAT_INTERNAL_TOKEN;
  else process.env.NEXORA_CHAT_INTERNAL_TOKEN=previousToken;
 });
 const topic='Как экономить воду дома';
 const foundation={
  problem:'Как измерить бытовой расход воды и понять, где его можно сократить?',
  goal:'Составить и проверить план экономии воды для повседневных домашних дел.',
  tasks:['Выбрать одну бытовую привычку','Замерить расход воды мерной ёмкостью','Сопоставить результаты измерений'],
  relevance:'Домашнее потребление воды зависит от повседневных действий и состояния кранов.',
  theory:[
   {heading:'Расход воды за минуту',text:'Измерьте, сколько воды набирается за минуту при одном и том же положении крана.'},
   {heading:'Сравнение расходов',text:'Сопоставляйте расход для одной и той же процедуры и записывайте условия замера.'},
   {heading:'Утечки воды',text:'Проверьте, капает ли вода из закрытого крана, и измерьте объём капель за одинаковый период.'},
   {heading:'Повседневные привычки',text:'Закрывайте кран между отдельными действиями, если непрерывный поток не требуется.'}
  ],
  practice:{method:'Собрать воду в мерную ёмкость за фиксированное время и сравнить два способа.',
   steps:['Подготовить мерную ёмкость','Записать время и объём'],
   materials:'Мерная ёмкость, часы и таблица для записи замеров.',
   result:'После измерений можно сравнить расход воды при двух способах выполнения одной процедуры.' ,
   limitations:'Сопоставимые замеры требуют одинакового напора и длительности процедуры.'},
  conclusion:'Изменения расхода можно оценить только после сопоставимых измерений.'
 };
 let calls=0, photoDownloads=0;
 const sharp=(await import('sharp')).default;
 const fixturePhoto=await sharp({create:{width:160,height:120,channels:3,background:'#537d9a'}}).png().toBuffer();
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  const address=new URL(String(url));
  if(address.hostname.endsWith('.wikipedia.org') || address.hostname==='commons.wikimedia.org'){
   const q=address.searchParams.get('gsrsearch') || '';
   const imageUrl='https://upload.wikimedia.org/test/'+encodeURIComponent(q)+'.png';
   return Response.json({query:{pages:{1:{title:'File:'+q+'.png',index:1,imageinfo:[{url:imageUrl,mime:'image/png'}]}}}});
  }
  if(address.hostname==='upload.wikimedia.org'){
   photoDownloads++;
   return new Response(fixturePhoto,{headers:{'content-type':'image/png'}});
  }
  assert.match(String(url),/\/internal\/deepseek\/text$/);
  calls++;
  const {instructions}=JSON.parse(options.body);
  if(instructions.includes('автор школьных проектов')){
   return Response.json({output:JSON.stringify(foundation)});
  }
  return Response.json({error:'provider quota'}, {status:429});
 });
 const {generateProject}=await import('../server.js');
 const result=await generateProject({topic,productType:'Буклет',slidesCount:40});
 assert.ok(calls>=2);
 assert.ok(photoDownloads>0,'Recovered presentation still attempts and downloads images');
 assert.ok(result.project.slides.some(slide=>slide.imageCredit?.includes('Wikimedia')));
 assert.equal(result.project.product.format,'Буклет');
 assert.match(result.project.presentationWarning,/после сбоя ИИ/);
 assert.equal(result.project.slideCount,12);
 assert.equal(result.project.slides.length,result.project.slideCount);
 assert.equal(result.project.slides.at(-1).title,topic);
 assert.equal(result.project.slides.at(-1).isProductSlide,true);
 assert.ok(result.project.slides.some(slide=>slide.title==='Сравнение расходов'));
 const file=name=>Buffer.from(result.files.find(f=>f.name===name).base64,'base64');
 const png=file('Итоговый_продукт.png');
 assert.equal(png.readUInt32BE(16),1754);
 assert.equal(png.readUInt32BE(20),1240);
 const productPdf=file('Итоговый_продукт.pdf').toString('latin1');
 assert.match(productPdf,/\/MediaBox \[0 0 841\.89 595\.28\]/);
 const pdf=file('Презентация_проекта.pdf').toString('latin1');
 assert.equal((pdf.match(/\/Type\s*\/Page\b/g)||[]).length,result.project.slideCount);
 assert.match(pdf,/\/Subtype\s*\/Image\b/);
 const pptx=file('Презентация_проекта.pptx');
 assert.ok(pptx.includes(Buffer.from('ppt/media/')));
 assert.ok(pptx.includes(Buffer.from('ppt/slides/slide'+result.project.slideCount+'.xml')));
 assert.ok(!pptx.includes(Buffer.from('ppt/slides/slide'+(result.project.slideCount+1)+'.xml')));
});


test('structured AI content is rendered as readable text, not object coercion',async()=>{
 const {presentationText}=await import('../server.js');
 assert.equal(presentationText({title:'Replacement',description:'Замена животных альтернативами'}),'Replacement: Замена животных альтернативами');
 assert.equal(presentationText({label:'Reduction',text:'Сокращение числа животных'}),'Reduction: Сокращение числа животных');
 assert.equal(presentationText({unknown:{bad:true}}),'');
 assert.equal(presentationText('[object Object]'),'');
 assert.equal(presentationText(0),'0');
});
test('photo search retries the next candidate after a failed download',async t=>{
 const {commonsImage}=await import('../server.js');
 t.mock.method(globalThis,'fetch',async()=>Response.json({query:{pages:{
  1:{title:'File:Solar panels first.jpg',index:1,imageinfo:[{url:'https://upload.wikimedia.org/first.jpg',mime:'image/jpeg',width:1600,height:1200}]},
  2:{title:'File:Solar panels second.jpg',index:2,imageinfo:[{url:'https://upload.wikimedia.org/second.jpg',mime:'image/jpeg',width:1600,height:1200}]}
 }}}));
 let attempts=0;
 const result=await commonsImage('solar panels',new Set(),[],Date.now()+10000,async url=>{
  attempts++;
  if(url.endsWith('first.jpg'))throw Error('HTTP 429');
  return {bytes:Buffer.from('fixture'),mime:'image/jpeg'};
 });
 assert.equal(attempts,2);
 assert.match(result.url,/second.jpg$/);
 assert.equal(result.downloaded.mime,'image/jpeg');
});


test('Alice presentation image fallback uses private relay and validates actual image',async()=>{
 const {presentationAliceConfig,generatePresentationAliceImage}=await import('../server.js');
 const token='test-private-token-'.repeat(3);
 assert.deepEqual(presentationAliceConfig({ALICE_INTERNAL_TOKEN:token}),{token});
 assert.equal(presentationAliceConfig({}),null);
 const sharp=(await import('sharp')).default;
 const png=await sharp({create:{width:800,height:600,channels:3,background:'#537d9a'}}).png().toBuffer();
 const generated=await generatePresentationAliceImage('Учебная иллюстрация',{token},async(url,options)=>{
  assert.equal(url,'https://nexora-image-studio.onrender.com/internal/alice/image');
  assert.equal(options.headers['X-NEXORA-Internal-Token'],token);
  assert.match(JSON.parse(options.body).prompt,/Учебная иллюстрация/);
  return Response.json({image:'data:image/png;base64,'+png.toString('base64')});
 });
 assert.equal(generated.provider,'Alice AI ART 3.0');
 assert.equal(generated.mime,'image/jpeg');
 assert.equal((await sharp(generated.bytes).metadata()).width,800);
 await assert.rejects(generatePresentationAliceImage('test',{token},async()=>Response.json({error:'blocked',noFallback:true},{status:400})),e=>e.noFallback===true);
});


test('project polling works when AbortSignal.timeout is unavailable',async()=>{
 const {readFileSync}=await import('node:fs');
 const {runInNewContext}=await import('node:vm');
 const source=readFileSync(new URL('../public/assets/project-script-1.js',import.meta.url),'utf8');
 const helper=source.slice(source.indexOf('async function projectFetchJson('),source.indexOf('let projectData=null;'));
 const poll=source.slice(source.indexOf('async function pollProjectStatus('),source.indexOf('function renderProjectOutline('));
 let requests=0;
 const ctx={AbortController,AbortSignal:{},setTimeout,clearTimeout,encodeURIComponent,fetch:async(url,options)=>{
  requests++;assert.equal(url,'/api/generation-jobs/test-job');assert.ok(options.signal instanceof AbortSignal);return {ok:true,status:200,json:async()=>({status:'completed'})};
 }};
 runInNewContext(helper+'\n'+poll,ctx);
 assert.equal((await ctx.pollProjectStatus('test-job')).status,'completed');
 assert.equal(requests,1);
 ctx.fetch=async(url,options)=>new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}));
 await assert.rejects(ctx.projectFetchJson('/test',{},10),e=>e.name==='TimeoutError');
});


test('legacy browser compatibility supplies missing timeout, cancellation, UUID and array APIs',async()=>{
 const {readFileSync}=await import('node:fs');
 const {runInNewContext}=await import('node:vm');
 const {webcrypto}=await import('node:crypto');
 const src=readFileSync(new URL('../public/assets/project-script-1.js',import.meta.url),'utf8');
 const end=src.indexOf('})();')+5;
 assert.ok(end>5);
 const LegacySignal=function(){};
 const ctx={AbortController,AbortSignal:LegacySignal,DOMException,setTimeout,clearTimeout,crypto:{getRandomValues:b=>webcrypto.getRandomValues(b)}};
 runInNewContext('Object.hasOwn=undefined;Array.prototype.at=undefined;String.prototype.at=undefined;',ctx);
 runInNewContext(src.slice(0,end),ctx);
 assert.equal(runInNewContext("Object.hasOwn({x:1},'x')&&[1,2].at(-1)===2&&'ab'.at(-1)==='b'",ctx),true);
 assert.match(ctx.crypto.randomUUID(),/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
 const signal=LegacySignal.timeout(10);
 await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
 assert.equal(signal.aborted,true);
 const a=new AbortController(),b=new AbortController();
 const combined=LegacySignal.any([a.signal,b.signal]);b.abort();
 assert.equal(combined.aborted,true);
 assert.equal(a.signal.aborted,false);
 assert.equal(LegacySignal.any([b.signal]).aborted,true);
 const native=LegacySignal.timeout;runInNewContext(src.slice(0,end),ctx);assert.equal(LegacySignal.timeout,native);
});


test('Telegram locked documents contain twelve slides, only two with clear text, and a raster-only text document',async()=>{
 const {buildTelegramLockedFiles}=await import('../server.js');
 const sharp=(await import('sharp')).default;
 const {inflateRawSync}=await import('node:zlib');
 const plan={title:'Money',summary:'Visible summary',defense:'PRIVATE_SPEECH '.repeat(60),slides:Array.from({length:12},(_,i)=>({type:i===0?'cover':'bullets',title:i<2?'VISIBLE'+i:'SECRET'+i,body:i<2?'Public material':'HIDDEN_CONTENT_'+i,bullets:['Item '+i],notes:'PRIVATE_NOTES_'+i})),projectContent:{problem:'PRIVATE_TEXT',goal:'Private goal',theory:[{heading:'Hidden heading',text:'PRIVATE_BODY'}],practice:{method:'Private method',steps:[]},conclusion:'Private conclusion'},product:{format:'Памятка'}};
 const png=await sharp({create:{width:480,height:640,channels:3,background:'#537d9a'}}).png().toBuffer();
 const files=await buildTelegramLockedFiles(plan,png);
 assert.equal(files.length,8);assert.ok(files.every(f=>/_blur\./.test(f.name)&&f.base64.length));
 const speechPdf=Buffer.from(files.find(f=>f.name==='Текст_защиты_blur.pdf').base64,'base64');
 assert.ok(speechPdf.subarray(0,5).toString()==='%PDF-');assert.doesNotMatch(speechPdf.toString('latin1'),/PRIVATE_SPEECH/);
 const file=ext=>Buffer.from(files.find(f=>f.name.endsWith(ext)).base64,'base64');
 const zipEntries=buf=>{
  const e=buf.lastIndexOf(Buffer.from([0x50,0x4b,0x05,0x06]));assert.ok(e>=0);
  let at=buf.readUInt32LE(e+16);const entries=new Map();
  for(let n=0;n<buf.readUInt16LE(e+10);n++){
   assert.equal(buf.readUInt32LE(at),0x02014b50);
   const length=buf.readUInt16LE(at+28),extra=buf.readUInt16LE(at+30),comment=buf.readUInt16LE(at+32),size=buf.readUInt32LE(at+20),method=buf.readUInt16LE(at+10),off=buf.readUInt32LE(at+42);
   const name=buf.subarray(at+46,at+46+length).toString('utf8'),start=off+30+buf.readUInt16LE(off+26)+buf.readUInt16LE(off+28),raw=buf.subarray(start,start+size);
   entries.set(name,method===8?inflateRawSync(raw):raw);at+=46+length+extra+comment;
  }return entries;
 };
 const deck=zipEntries(file('pptx'));
 for(let i=1;i<=12;i++){
  const xml=deck.get('ppt/slides/slide'+i+'.xml').toString('utf8');
  if(i<=2)assert.match(xml,new RegExp('VISIBLE'+(i-1)));
  else{assert.match(xml,/<p:pic>/);assert.doesNotMatch(xml,/<a:t>|SECRET|HIDDEN_CONTENT/);}
 }
 for(const [name,bytes] of deck)if(name.endsWith('.xml'))assert.doesNotMatch(bytes.toString('utf8'),/PRIVATE_NOTES|HIDDEN_CONTENT|SECRET[2-9]|SECRET1[01]/);
 const text=zipEntries(file('docx'));
 assert.doesNotMatch(text.get('word/document.xml').toString('utf8'),/PRIVATE_TEXT|PRIVATE_BODY|Hidden heading/);
 assert.ok([...text.keys()].some(n=>n.startsWith('word/media/')));
 const pdf=Buffer.from(files.find(f=>f.name==='Презентация_проекта_blur.pdf').base64,'base64');
 assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,12);
 const archive=zipEntries(file('zip'));
 assert.equal(archive.size,7);assert.ok(archive.has('Текст_защиты_blur.pdf'));assert.ok([...archive.keys()].every(n=>/_blur\./.test(n)));
});

test('Telegram preview keeps readable paper pages and actual first product panel, rasterizes the remainder',async()=>{
 const {paginatePreview,previewPaperImages,previewPageSvg,previewProductImage}=await import('../nexora/telegram-blur-files.js');
 const sharp=(await import('sharp')).default;
 const pages=paginatePreview('Тема',[{title:'Введение',rows:['Readable introduction '.repeat(12)]},{title:'Теория',rows:['Hidden content '.repeat(70)]}]);
 assert.ok(pages.length>=2);
 const images=await previewPaperImages(sharp,pages,1);
 const expected=await sharp(Buffer.from(previewPageSvg(pages[0],0))).png().toBuffer();
 assert.deepEqual(images[0],expected);
 const unblurred=await sharp(Buffer.from(previewPageSvg(pages[1],1))).png().toBuffer();
 assert.notDeepEqual(images[1],unblurred);
 const short=paginatePreview('Speech',[{title:'Speech',rows:['Some words for a short defense '.repeat(8)]}]);
 assert.ok(short.length>=2);
 const source=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="120"><rect width="300" height="120" fill="white"/><path d="M0 20H300 M0 40H300 M0 60H300" stroke="black" stroke-width="5"/></svg>')).png().toBuffer();
 const result=await previewProductImage(sharp,source,true);
 const a=await sharp(source).extract({left:0,top:0,width:100,height:120}).removeAlpha().raw().toBuffer();
 const b=await sharp(result).extract({left:0,top:0,width:100,height:120}).removeAlpha().raw().toBuffer();
 assert.deepEqual(a,b);
 const hidden={left:100,top:0,width:200,height:120};
 assert.notDeepEqual(await sharp(source).extract(hidden).removeAlpha().raw().toBuffer(),await sharp(result).extract(hidden).removeAlpha().raw().toBuffer());
 assert.equal((await sharp(result).metadata()).width,300);
});

test('thumbnail failure retries the original image from the same Wikimedia result',async t=>{
 const {commonsImage}=await import('../server.js');
 const thumb='https://thumb.wikimedia.org/example/thumb.jpg';
 const original='https://upload.wikimedia.org/example/original.jpg';
 t.mock.method(globalThis,'fetch',async()=>Response.json({query:{pages:{1:{
   title:'File:Solar panels.jpg',imageinfo:[{thumburl:thumb,url:original,mime:'image/jpeg',width:1600,height:1200}]
 }}}}));
 const used=new Set(),attempts=[];
 const result=await commonsImage('solar panels',used,[],Date.now()+10000,async url=>{
   attempts.push(url);
   if(url===thumb)throw Error('HTTP 502');
   return {bytes:Buffer.from('fixture'),mime:'image/jpeg'};
 });
 assert.deepEqual(attempts,[thumb,original]);
 assert.equal(result.url,original);
 assert.ok(used.has(thumb)&&used.has(original));
});

test('image downloader converts WebP to real JPEG and rejects corrupt payloads',async t=>{
 const {downloadImage}=await import('../server.js');
 const sharp=(await import('sharp')).default;
 const webp=await sharp({create:{width:640,height:480,channels:3,background:'#3a7d94'}}).webp().toBuffer();
 const url='https://upload.wikimedia.org/example/photo.webp';
 t.mock.method(globalThis,'fetch',async(address,options)=>{
   assert.equal(address,url);
   assert.match(options.headers['User-Agent'],/NEXORA/);
   return new Response(webp,{headers:{'content-type':'image/webp'}});
 });
 const photo=await downloadImage(url);
 assert.equal(photo.mime,'image/jpeg');
 assert.equal((await sharp(photo.bytes).metadata()).format,'jpeg');
 globalThis.fetch=async()=>new Response('not an image',{headers:{'content-type':'image/jpeg'}});
 await assert.rejects(downloadImage(url));
 await assert.rejects(downloadImage('https://example.org/photo.jpg'),/Недоверенный/);
});

test('Alice relay HTTP 502 uses separately configured direct API, not after moderation',async()=>{
 const {presentationAliceConfig,generatePresentationAliceImage}=await import('../server.js');
 const sharp=(await import('sharp')).default;
 const png=await sharp({create:{width:800,height:600,channels:3,background:'#3a7d94'}}).png().toBuffer();
 const config=presentationAliceConfig({ALICE_INTERNAL_TOKEN:'test-private-token-'.repeat(3),YANDEX_API_KEY:'fixture-key',YANDEX_FOLDER_ID:'fixture-folder'});
 const urls=[];
 const photo=await generatePresentationAliceImage('Solar panels',config,async(url,options)=>{
   urls.push(url);
   if(url.includes('/internal/'))return Response.json({error:'relay failed'},{status:502});
   assert.equal(options.headers.Authorization,'Api-Key fixture-key');
   return Response.json({data:[{b64_json:png.toString('base64')}]});
 });
 assert.equal(urls.length,2);
 assert.equal(photo.mime,'image/jpeg');
 let calls=0;
 await assert.rejects(generatePresentationAliceImage('test',config,async()=>{
   calls++;
   return Response.json({noFallback:true},{status:502});
 }),error=>error.noFallback===true);
 assert.equal(calls,1);
});

test('all content slides with photos contain actual PPTX picture relationships',async()=>{
 const {preparePhotosForDeck,createPptxBuffer,createPresentationPdfBuffer}=await import('../server.js');
 const {inflateRawSync}=await import('node:zlib');
 const sharp=(await import('sharp')).default;
 const deck={title:'Photos',slides:[]};
 const types=['cover','bullets','image','cards','comparison','stat','process','quote','table','bullets','image'];
 for(let i=0;i<types.length;i++){
   const bytes=await sharp({create:{width:640,height:480,channels:3,background:{r:30+i*15,g:100,b:120}}}).png().toBuffer();
   deck.slides.push({type:types[i],title:'Slide '+i,body:'Text',bullets:['Item'],cards:[{title:'Card',text:'Text'}],leftTitle:'Left',rightTitle:'Right',leftItems:['Item'],rightItems:['Item'],statistic:'10',steps:['Step'],quote:'Quote',table:[['A','B'],['C','D']],imageBytes:bytes,imageMime:'image/png'});
 }
 await preparePhotosForDeck(deck);
 const data=await createPptxBuffer(deck);
 const end=data.lastIndexOf(Buffer.from([0x50,0x4b,0x05,0x06]));
 assert.ok(end>=0);
 const entries=new Map();
 let at=data.readUInt32LE(end+16);
 for(let n=0;n<data.readUInt16LE(end+10);n++){
   const length=data.readUInt16LE(at+28),extra=data.readUInt16LE(at+30),comment=data.readUInt16LE(at+32),size=data.readUInt32LE(at+20),method=data.readUInt16LE(at+10),off=data.readUInt32LE(at+42);
   const name=data.subarray(at+46,at+46+length).toString('utf8'),start=off+30+data.readUInt16LE(off+26)+data.readUInt16LE(off+28),raw=data.subarray(start,start+size);
   entries.set(name,method===8?inflateRawSync(raw):raw);at+=46+length+extra+comment;
 }
 for(let i=1;i<=types.length;i++){
   const xml=entries.get('ppt/slides/slide'+i+'.xml').toString();
   assert.match(xml,/<p:pic>/,'Missing picture on slide '+i);
   const rels=entries.get('ppt/slides/_rels/slide'+i+'.xml.rels').toString();
   const target=rels.match(/Target="\.\.\/media\/([^"]+)"/)?.[1];
   assert.ok(target&&entries.get('ppt/media/'+target)?.length,'Missing embedded media on slide '+i);
 }
 const pdf=(await createPresentationPdfBuffer(deck)).toString('latin1');
 assert.ok((pdf.match(/\/Subtype\s*\/Image\b/g)||[]).length>=types.length);
});

test('Google search downloads a relevant original from a trusted photo host',async()=>{
 const {googlePresentationPhoto}=await import('../server.js');
 const original='https://images.pexels.com/photos/123/solar-panels.jpeg';
 const calls=[];
 const result=await googlePresentationPhoto('solar panels',new Set(),Date.now()+10000,{
   apiKey:'fixture',fetchImpl:async url=>{
     assert.equal(url.hostname,'serpapi.com');
     assert.equal(url.searchParams.get('engine'),'google_images');
     assert.equal(url.searchParams.get('safe'),'active');
     assert.match(url.searchParams.get('q'),/solar panels/);
     return Response.json({images_results:[
       {title:'Solar panels',original:'https://127.0.0.1/secret'},
       {title:'Bird',original:'https://images.pexels.com/photos/bird.jpg'},
       {title:'Solar panels',original,source:'Pexels',original_width:1600,original_height:1000,link:'https://www.pexels.com/photo/solar-panels-123/'}
     ]});
   },download:async url=>{calls.push(url);return {bytes:Buffer.from('fixture'),mime:'image/jpeg'};}
 });
 assert.deepEqual(calls,[original]);
 assert.match(result.credit,/Google Images/);
 assert.equal(result.url,original);
 assert.equal(await googlePresentationPhoto('solar panels',new Set(),Date.now()+10000,{apiKey:'',fetchImpl:async()=>{throw Error('must not call');}}),null);
});

test('Alice outage switches to Google for missing slides without overwriting existing photos',async()=>{
 const {attachMissingPresentationImages}=await import('../server.js');
 const existing={title:'Existing',imageBytes:Buffer.from('existing')},product={isProductSlide:true,title:'Product'};
 const missing={type:'cover',title:'Solar panels',imageQuery:'solar panels'};
 const extra={title:'Solar energy',imageQuery:'solar energy'};
 const events=[];
 await attachMissingPresentationImages({title:'Solar power',slides:[existing,missing,extra,product]},new Set(),{
   alice:{token:'fixture'},googleKey:'fixture',aiLimit:1,googleLimit:11,openAIEnabled:true,
   aliceImage:async()=>{events.push('alice');throw Object.assign(Error('unavailable'),{status:502});},
   googlePhoto:async query=>{events.push('google:'+query);return {url:'https://images.pexels.com/'+query,credit:'Google Images',downloaded:{bytes:Buffer.from(query),mime:'image/jpeg'}};},
   openAIImage:async()=>{throw Error('should not need OpenAI');}
 });
 assert.equal(events[0],'alice');
 assert.deepEqual(events.slice(1).sort(),['google:solar energy','google:solar panels']);
 assert.equal(missing.imageCredit,'Google Images');
 assert.equal(extra.imageCredit,'Google Images');
 assert.equal(existing.imageBytes.toString(),'existing');
 assert.equal(product.imageBytes,undefined);
});

test('Google is not called after a successful Alice image or moderation block',async()=>{
 const {attachMissingPresentationImages}=await import('../server.js');
 const ok={type:'cover',title:'Solar panels'},blocked={title:'Other'};
 let googleCalls=0;
 await attachMissingPresentationImages({title:'Solar power',slides:[ok,blocked]},new Set(),{
  alice:{token:'fixture'},googleKey:'fixture',aiLimit:2,openAIEnabled:false,
  aliceImage:async prompt=>{
    if(prompt.includes('Other'))throw Object.assign(Error('blocked'),{noFallback:true,status:400});
    return {bytes:Buffer.from('fixture'),mime:'image/jpeg',provider:'Alice'};
  },googlePhoto:async()=>{googleCalls++;return null;}
 });
 assert.equal(googleCalls,0);
 assert.match(ok.imageCredit,/Alice/);
 assert.equal(blocked.imageBytes,undefined);
});
