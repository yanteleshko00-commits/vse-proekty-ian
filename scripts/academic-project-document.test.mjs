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
