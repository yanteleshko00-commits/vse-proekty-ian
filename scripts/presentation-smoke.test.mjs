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
 assert.equal(result.project.slides.filter(slide=>slide.isProductSlide).length,1);
 assert.equal(result.project.slides.find(slide=>slide.isProductSlide).title,topic);
 assert.equal(result.project.slides.at(-1).title,'Главное о теме');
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

test('reference-style booklet exports eight-row table, formula and sources as A4 PNG/PDF',async()=>{
 const {renderProductImageFallback,createProductPdfBuffer}=await import('../server.js');
 const product={format:'Буклет',title:'Сила тяжести на планетах',subtitle:'Как сравнить сведения и понять, на чём основан вывод',audience:'Для учащихся',sections:[{heading:'Сначала — понятия',body:'Уточните величину и её единицы.'},{heading:'Сравнивайте одинаковое',body:'Для каждой планеты соберите сведения об одном показателе.'},{heading:'Затем — вывод',body:'Сформулируйте вывод на основе проверенных сведений.'}],steps:['Выберите показатель','Проверьте единицы'],checklist:['Указана величина','Записан источник'],takeaway:'Сравнивайте данные одного показателя.',formula:'F = mg',formulaLegend:'F — сила, m — масса, g — ускорение',table:{headers:['Планета','Значение g','Единицы','Источник'],rows:['Меркурий','Венера','Земля','Марс','Юпитер','Сатурн','Уран','Нептун'].map(x=>[x,'','','']),caption:'Рабочая таблица'},sources:['Учебник физики','Справочник единиц'],practicalTip:'Не смешивайте величины.'};
 const png=await renderProductImageFallback(product,{accent:'245C89',accent2:'B6D7EF'});
 assert.equal(png.readUInt32BE(16),1754); assert.equal(png.readUInt32BE(20),1240);
 const pdf=await createProductPdfBuffer({product:{...product,imageBytes:png}});
 assert.match(pdf.toString('latin1'),/\/Type\s*\/Page\b/);
});
test('individual report and slide-aligned speech export independently',async()=>{
 const {createDocxBuffer,createDefensePdfBuffer}=await import('../server.js');
 const report={title:'Проверка проекта',summary:'Описание',student:{name:'Тестовый ученик',className:'9'},projectContent:{problem:'Проблема',goal:'Цель',tasks:['Задача'],relevance:'Актуальность',theory:[{heading:'Понятия',text:'Теоретическая часть'}],practice:{method:'Метод',steps:['Шаг']},conclusion:'Вывод',sources:[],defenseQuestions:[{question:'Вопрос?',answer:'Ответ.'}]},speechBySlide:[{number:1,title:'Обложка',text:'Представляю работу.'},{number:2,title:'Вывод',text:'Подводим итоги.'}],defense:'Речь',sources:[]};
 const doc=await createDocxBuffer(report);assert.equal(doc.subarray(0,4).toString('hex'),'504b0304');assert.ok(doc.includes(Buffer.from('word/document.xml')));
 const pdf=await createDefensePdfBuffer(report);assert.equal(pdf.subarray(0,5).toString(),'%PDF-');assert.ok(pdf.length>1000);
});
