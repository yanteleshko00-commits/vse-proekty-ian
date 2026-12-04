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


test('book method accepts meaningful text-led slides, rejects missing photo queries and dense text',async()=>{
 const {validatePresentationPlan}=await import('../server.js');
 const slides=[
  {type:'cover',title:'Как читать быстрее',subtitle:'Что помогает понимать прочитанное с первого раза?',imageQuery:'student reading open book desk',notes:'Начните с вопроса и сделайте короткую паузу.'},
  {type:'stat',title:'Число как визуальный центр',statistic:'10',statisticLabel:'Страниц в условном примере',imageQuery:'',notes:'Поясните, что это условный пример, а не научная статистика.'},
  {type:'comparison',title:'Два способа чтения',leftTitle:'Обзор',rightTitle:'Анализ',leftItems:['Посмотреть заголовки','Определить тему'],rightItems:['Разобрать аргументы','Проверить смысл'],imageQuery:'',notes:'Объясните, когда полезен каждый из способов.'}
 ];
 assert.deepEqual(validatePresentationPlan({slides},3),[]);
 assert.ok(validatePresentationPlan({slides:[{...slides[0],imageQuery:''},...slides.slice(1)]},3).some(x=>x.includes('imageQuery')));
 assert.ok(validatePresentationPlan({slides:[slides[0],{...slides[1],body:'лишний текст '.repeat(60)},slides[2]]},3).some(x=>x.includes('слишком много текста')));
});
test('speaker notes are embedded in PowerPoint without extra slides',async()=>{
 const slidePlan={title:'Проверка заметок',summary:'Устное объяснение',slides:[
  {type:'cover',title:'Проверка заметок',subtitle:'Как объяснить мысль?',notes:'Начните с вопроса.'},
  {type:'stat',title:'Условный пример',statistic:'10',statisticLabel:'Страниц',imageQuery:'',notes:'Объясните пример и вернитесь к вопросу.'}
 ]};
 const data=await createPptxBuffer(slidePlan);
 assert.ok(data.includes(Buffer.from('ppt/notesSlides/notesSlide1.xml')));
 assert.ok(data.includes(Buffer.from('ppt/notesSlides/notesSlide2.xml')));
 assert.ok(!data.includes(Buffer.from('ppt/slides/slide3.xml')));
});
