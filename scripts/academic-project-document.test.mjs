import test from 'node:test';
import assert from 'node:assert/strict';
import {academicSections,academicPdf,academicDocx} from '../academic-project-document.js';
const plan={title:'Проверочный проект',student:{firstName:'Иван',lastName:'Иванов',className:'9',school:'Школа'},summary:'Содержание презентации — не должно попасть в документ',slides:[{title:'Посторонний слайд'}],projectContent:{relevance:'Актуальность темы.',problem:'Проблема.',goal:'Цель.',tasks:['Задача'],object:'Объект',subject:'Предмет',hypothesis:'Гипотеза',methods:'Метод',significance:'Значимость',theory:Array.from({length:4},(_,i)=>({heading:'Тема '+i,text:'Абзац теории. '.repeat(120)})),practice:{method:'Методика',sections:Array.from({length:4},(_,i)=>({heading:'Раздел '+i,text:'Абзац практики. '.repeat(60)}))},conclusion:'Выводы по цели.',sources:[{title:'Предоставленный источник'}]},product:{title:'Готовая памятка',sections:[{heading:'Раздел',body:'Реальное содержание'}]}};
test('school document contains independent chapters and actual product, without slide outline',()=>{
 const s=academicSections(plan);
 assert.deepEqual(s.map(x=>x.heading),['ВВЕДЕНИЕ','ГЛАВА I. ТЕОРЕТИЧЕСКАЯ ЧАСТЬ','ГЛАВА II. ПРАКТИЧЕСКАЯ ЧАСТЬ','ЗАКЛЮЧЕНИЕ','СПИСОК ИСПОЛЬЗОВАННЫХ ИСТОЧНИКОВ']);
 assert.equal(s[1].sub.length,4);assert.equal(s[2].sub.length,4);
 assert.match(s[2].sub[3].text,/Готовая памятка/);
 assert.doesNotMatch(JSON.stringify(s),/Посторонний слайд|Содержание презентации/);
 assert.equal(s[0].intro.length,9);
});
test('academic PDF and DOCX build from school project',async()=>{
 const pdf=await academicPdf(plan,new URL('../DejaVuSans.ttf',import.meta.url).pathname);
 assert.equal(pdf.subarray(0,4).toString(),'%PDF');
 assert.ok((pdf.toString('latin1').match(/\/Type \/Page\b/g)||[]).length>=7);
 const docx=await academicDocx(plan);
 assert.equal(docx.subarray(0,2).toString(),'PK');
});

import {projectCompanions,companionSpecs} from '../project-companions.js';
test('companion package is editable and truthful, with separate defense materials',async()=>{
 const input={...plan,defense:'Слайд 1. Вступление.',projectContent:{...plan.projectContent,defenseQuestions:[{question:'Вопрос?',answer:'Ответ.'}]}};
 const c=projectCompanions(input);
 assert.match(JSON.stringify(c.review),/незаполненный шаблон/);
 assert.match(JSON.stringify(c.passport),/Фактическая дата: __________/);
 assert.equal(c.questions.length,1);
 const specs=companionSpecs(input,new URL('../DejaVuSans.ttf',import.meta.url).pathname);
 assert.equal(specs.length,7);
 for(const spec of specs){const buffer=await spec.create();assert.ok(buffer.length>100);assert.equal(buffer.subarray(0,spec.mime==='application/pdf'?4:2).toString(),spec.mime==='application/pdf'?'%PDF':'PK');}
 assert.equal(companionSpecs(plan,'unused').some(s=>s.name==='Текст_защиты.pdf'),false);
});
test('appendices are included only when present',()=>{
 const input={...plan,projectContent:{...plan.projectContent,appendices:[{heading:'Анкета',text:'Пустая форма для заполнения'}]}};
 const last=academicSections(input).at(-1);assert.equal(last.heading,'ПРИЛОЖЕНИЯ');assert.match(last.sub[0].heading,/Анкета/);
});

import {extendedProductSpecs,productHtml} from '../project-companions.js';
import {supportedProductFormat} from '../project-recovery.js';
test('extended products have their own editable files and safe offline HTML',async()=>{
 const product={format:'Интерактивный плакат',title:'Тест <script>alert(1)</script>',subtitle:'Плакат',audience:'Учащиеся',fullSections:[{heading:'Раздел',text:'<img src=x onerror=alert(1)>'},{heading:'Два',text:'Материал'},{heading:'Три',text:'Вывод'}]};
 assert.equal(supportedProductFormat('аналитический отчёт'),'Аналитический отчёт');
 const html=productHtml(product).toString('utf8');
 assert.match(html,/<details id="section-0"/);
 assert.match(html,/&lt;script&gt;/);
 assert.doesNotMatch(html,/<script>|<img src=x/);
 const files=extendedProductSpecs({product});
 assert.equal(files.length,2);
 for(const file of files)assert.ok((await file.create()).length>100);
 assert.deepEqual(extendedProductSpecs({product:{format:'Буклет'}}),[]);
});
