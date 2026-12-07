import PDFDocument from 'pdfkit';
import {Document,Packer,Paragraph,TextRun,HeadingLevel,AlignmentType} from 'docx';

const txt=v=>String(v??'').trim();
const rows=v=>Array.isArray(v)?v.map(txt).filter(Boolean):[];
const block=(heading,text)=>({heading,text:txt(text)});
const list=v=>rows(v).map((s,i)=>(i+1)+'. '+s).join('\n');

export function projectCompanions(plan){
 const c=plan.projectContent||{},p=plan.product||{},student=plan.student||{};
 const identity=[['Тема',plan.title],['Автор',[student.firstName,student.lastName].filter(Boolean).join(' ')||'________________'],['Класс',student.className||'________________'],['Школа',student.school||'________________'],['Руководитель',student.supervisor||'________________']];
 const steps=rows(c.practice?.steps);
 const milestones=['Уточнение темы, проблемы и цели','Подбор и анализ источников',...(steps.length?steps:['Подготовка практической части и продукта']),'Проверка результата и оформление записки','Подготовка презентации и репетиция защиты'];
 const passport=[...identity.map(([heading,text])=>block(heading,text)),block('Проблема',c.problem),block('Актуальность',c.relevance),block('Цель',c.goal),block('Задачи',list(c.tasks)),block('Объект и предмет',[c.object,c.subject].filter(Boolean).join('\n')),block('Методы',c.methods||c.practice?.method),block('Проектный продукт',[p.format,p.title].filter(Boolean).join(' — ')),block('План-график (заполняется по факту)',milestones.map((x,i)=>(i+1)+'. '+x+'\n   Плановая дата: __________  Фактическая дата: __________  Отметка: __________').join('\n\n'))];
 const review=[block('Заполняется руководителем','Это незаполненный шаблон, не готовый отзыв и не подтверждение самостоятельности ученика.'),...identity.map(([heading,text])=>block(heading,text)),...['Самостоятельность и вклад ученика','Соблюдение сроков','Качество теоретической части','Практическая значимость и качество продукта','Замечания и рекомендации','Итоговая оценка / рекомендация к защите'].map(h=>block(h,'________________________________________________________________\n________________________________________________________________')),block('Дата и подпись руководителя','Дата: ________________    Подпись: ________________')];
 const speech=[block('Тема',plan.title),block('Текст выступления',plan.defense)];
 const questions=(c.defenseQuestions||[]).filter(q=>txt(q.question)&&txt(q.answer)).map((q,i)=>block((i+1)+'. '+q.question,q.answer));
 const checklist=[block('Распечатать','□ Пояснительная записка.\n□ Отзыв, заполненный и подписанный руководителем.\n□ Паспорт / план-график, заполненный по факту.\n□ Раздаточные материалы (если нужны).'),block('Подготовить цифровые файлы','□ PPTX и PDF презентации.\n□ Видео и другие внешние материалы, если они используются.\n□ Резервная копия на флешке, в облаке или на почте.'),block('Проверить продукт','□ Работоспособность и готовность к демонстрации.\n□ Доступность ссылок и QR-кодов, если используются.\n□ Возможность открыть на школьном оборудовании.'),block('Перед выступлением','□ Репетиция на 5–7 минут.\n□ Распечатка речи или карточки.\n□ Ответы на вероятные вопросы комиссии.\n□ Сверка с локальными требованиями школы.')];
 return {passport,review,speech,questions,checklist};
}
export function companionPdf(title,blocks,fontPath){
 return new Promise((resolve,reject)=>{
  const d=new PDFDocument({size:'A4',margin:54,info:{Title:title}}),chunks=[];
  d.on('data',x=>chunks.push(x));d.on('end',()=>resolve(Buffer.concat(chunks)));d.on('error',reject);
  d.font(fontPath).fillColor('black').fontSize(18).text(title,{align:'center'});d.moveDown();
  for(const b of blocks){if(!b.text)continue;d.fontSize(13).text(b.heading,{continued:false});d.moveDown(.3);d.fontSize(11).text(b.text.replace(/□/g,'[ ]'),{lineGap:4,paragraphGap:4});d.moveDown(.7);}
  d.end();
 });
}
export async function companionDocx(title,blocks){
 const children=[new Paragraph({heading:HeadingLevel.TITLE,text:title,alignment:AlignmentType.CENTER})];
 for(const b of blocks){if(!b.text)continue;children.push(new Paragraph({heading:HeadingLevel.HEADING_2,text:b.heading}),...b.text.split('\n').map(text=>new Paragraph({spacing:{after:100,line:300},children:[new TextRun({text,font:'Times New Roman',size:24})]})));}
 return Packer.toBuffer(new Document({styles:{default:{document:{run:{font:'Times New Roman',size:24,color:'000000'}}}},sections:[{children}]}));
}
export function companionSpecs(plan,fontPath){
 const c=projectCompanions(plan),pdf=(name,title,blocks)=>({name,mime:'application/pdf',create:()=>companionPdf(title,blocks,fontPath)}),docx=(name,title,blocks)=>({name,mime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',create:()=>companionDocx(title,blocks)});
 const files=[docx('Паспорт_проекта.docx','Паспорт индивидуального проекта',c.passport),pdf('Паспорт_проекта.pdf','Паспорт индивидуального проекта',c.passport),docx('Шаблон_отзыва_руководителя.docx','Отзыв руководителя проекта',c.review),pdf('Памятка_перед_защитой.pdf','Памятка перед защитой',c.checklist)];
 if(txt(plan.defense))files.push(pdf('Текст_защиты.pdf','Защитная речь',c.speech),docx('Текст_защиты.docx','Защитная речь',c.speech));
 if(c.questions.length)files.push(pdf('Вопросы_комиссии.pdf','Возможные вопросы комиссии',c.questions));
 return files;
}
