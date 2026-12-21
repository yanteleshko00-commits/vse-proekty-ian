import test from 'node:test';
import assert from 'node:assert/strict';
import {completeTelegramFiles,telegramProjectNames,telegramProjectSections} from '../telegram-project-standard.js';
test('all eight files including defense are required in both modes',()=>{
 for(const mode of ['blur','no_blur']){
  const files=telegramProjectNames.map(n=>({name:n.replace(/\.[^.]+$/,e=>'_'+mode+e),base64:'YQ=='}));
  assert.equal(completeTelegramFiles(files,mode),true);
  assert.equal(completeTelegramFiles(files.filter(f=>!f.name.startsWith('Текст_защиты')),mode),false);
  assert.equal(completeTelegramFiles(files,mode==='blur'?'no_blur':'blur'),false);
 }
});
test('school text contains five ordered sections, actual product and sources',()=>{
 const sections=telegramProjectSections({projectContent:{goal:'Цель',theory:[{heading:'Тема',text:'Теория'}],practice:{result:'Планируемый результат'},conclusion:'Вывод',sources:[{title:'Источник'}]},product:{format:'Квиз',title:'Вопросы'}});
 assert.deepEqual(sections.map(s=>s.title),['Введение','Теоретическая часть','Практическая часть','Заключение','Список источников']);
 assert.ok(sections[2].rows.includes('Созданный продукт: Квиз — Вопросы'));
});
