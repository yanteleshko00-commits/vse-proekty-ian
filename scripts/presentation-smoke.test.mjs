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
   {heading:'Сравнение расходов',text:'Сопоставляйте расход для одной и той же процедуры и записывайте условия замера.'}
  ],
  practice:{method:'Собрать воду в мерную ёмкость за фиксированное время и сравнить два способа.',
   steps:['Подготовить мерную ёмкость','Записать время и объём'],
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
 assert.match(result.project.presentationWarning,/из 40 запрошенных/);
 assert.equal(result.project.slides.length,result.project.slideCount);
 assert.equal(result.project.slides.at(-2).title,topic);
 assert.equal(result.project.slides.at(-2).isProductSlide,true);
 assert.equal(result.project.slides.at(-1).role,'conclusion');
 assert.ok(result.project.slides.some(slide=>slide.title==='Сравнение расходов'));
 const file=name=>Buffer.from(result.files.find(f=>f.name===name).base64,'base64');
 assert.ok(file('Презентация_проекта.html').toString('utf8').includes('data:image/png;base64,'));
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


test('meaning plan preserves mandatory sections and requested count', async()=>{
 const {buildMeaningPlan,meaningPlanIssues}=await import('../presentation-pipeline.js');
 const content={problem:'Проблема',relevance:'Актуальность',goal:'Цель',tasks:['Задача'],theory:[{heading:'Теория',text:'Факт'}],practice:{method:'Метод',result:'Результат'},conclusion:'Вывод'};
 for(const n of [6,7,12,99]){
  const brief=buildMeaningPlan('Тема',content,n);
  assert.equal(brief.length,n);
  assert.equal(brief[0].role,'cover');
  assert.equal(brief.at(-1).role,'conclusion');
  assert.ok(brief.some(s=>s.role==='goal'));
  assert.ok(brief.some(s=>s.role==='practice'));
  assert.deepEqual(meaningPlanIssues({slides:brief},brief),[]);
  assert.ok(meaningPlanIssues({slides:[]},brief).length);
 }
});

test('product identity is verified by image bytes and duplicates rejected',async()=>{
 const {assertProductSlide}=await import('../presentation-pipeline.js');
 const b=Buffer.from('real-product');
 const good={product:{imageBytes:b},slides:[{isProductSlide:true,imageBytes:Buffer.from(b)}]};
 assert.doesNotThrow(()=>assertProductSlide(good));
 assert.throws(()=>assertProductSlide({...good,slides:[{isProductSlide:true,imageBytes:Buffer.from('wrong-product')}]}));
 assert.throws(()=>assertProductSlide({...good,slides:[...good.slides,...good.slides]}));
});

test('HTML is offline, escaped and includes the uncropped real product',async()=>{
 const {createPresentationHtml}=await import('../presentation-pipeline.js');
 const b=Buffer.from('product-fixture');
 const html=createPresentationHtml({title:'<script>alert(1)</script>',slides:[{type:'cover',title:'<img src=x onerror=alert(1)>'},{type:'image',title:'Продукт',isProductSlide:true,imageBytes:b,imageMime:'image/png'},{type:'quote',role:'conclusion',title:'Результат',quote:'Вывод'}]});
 assert.ok(!html.includes('<script>'));
 assert.ok(!html.includes('<img src=x'));
 assert.ok(html.includes('data:image/png;base64,'+b.toString('base64')));
 assert.ok(html.includes('.product img{object-fit:contain}'));
 assert.equal((html.match(/<section class="slide /g)||[]).length,3);
});
