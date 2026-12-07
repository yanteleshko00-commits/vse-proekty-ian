import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import {Document,Packer,Paragraph,TextRun,HeadingLevel,AlignmentType,TableOfContents,Footer,PageNumber} from 'docx';

const plain=v=>String(v??'').trim();
const paragraphs=v=>plain(v).split(/\n\s*\n|\n/).map(x=>x.trim()).filter(Boolean);
const title1='ГЛАВА I. ТЕОРЕТИЧЕСКАЯ ЧАСТЬ';
const title2='ГЛАВА II. ПРАКТИЧЕСКАЯ ЧАСТЬ';
export function academicSections(plan){
 const c=plan.projectContent||{},p=c.practice||{},product=plan.product||{};
 const intro=[['Актуальность проекта',c.relevance],['Проблема проекта',c.problem],['Цель проекта',c.goal],
 ['Задачи проекта',(c.tasks||[]).map((x,i)=>(i+1)+'. '+x).join('\n')],['Объект исследования',c.object],
 ['Предмет исследования',c.subject],['Гипотеза',c.hypothesis],['Методы исследования',c.methods||p.method],
 ['Практическая значимость',c.significance]].filter(x=>plain(x[1]));
 const theory=(c.theory||[]).filter(s=>plain(s.heading)&&plain(s.text)).map((s,i)=>({heading:'1.'+(i+1)+'. '+s.heading,text:s.text}));
 const actualProduct=[product.title,product.audience?'Целевая аудитория: '+product.audience:'',...(product.sections||[]).map(s=>s.heading+': '+s.body),...(product.steps||[]),...(product.checklist||[]),product.takeaway].filter(Boolean).join('\n\n');
 const practice=(p.sections||[]).filter(s=>plain(s.heading)&&plain(s.text));
 const practical=practice.length?practice.map(s=>({...s})): [
 {heading:'Методика и организация работы',text:[p.method,p.materials].filter(Boolean).join('\n\n')},
 {heading:'Этапы выполнения',text:(p.steps||[]).map((x,i)=>(i+1)+'. '+x).join('\n')},
 {heading:'Описание проектного продукта',text:actualProduct},
 {heading:'Результат и ограничения',text:[p.result,p.limitations].filter(Boolean).join('\n\n')}
 ].filter(s=>plain(s.text));
 // The last practical subsection always includes the actual generated product, not an imaginary one.
 if(practice.length&&actualProduct){const index=practical.findIndex(s=>/продукт|буклет|памятк|чек-лист|гайд|инструкц/i.test(s.heading));const target=practical[index<0?practical.length-1:index];target.text=target.text+'\n\nФактически созданный материал:\n'+actualProduct;}
 const sources=(c.sources?.length?c.sources:plan.sources||[]).filter(s=>plain(s.title));
 return [
 {heading:'ВВЕДЕНИЕ',intro},
 {heading:title1,sub:theory},
 {heading:title2,sub:practical.map((s,i)=>({heading:'2.'+(i+1)+'. '+s.heading,text:s.text}))},
 {heading:'ЗАКЛЮЧЕНИЕ',text:c.conclusion},
 {heading:'СПИСОК ИСПОЛЬЗОВАННЫХ ИСТОЧНИКОВ',text:sources.map((s,i)=>(i+1)+'. '+s.title+(s.url?' — '+s.url:'')).join('\n')||'Подтверждённые источники не предоставлены.'},
 ...((c.appendices||[]).length?[{heading:'ПРИЛОЖЕНИЯ',sub:c.appendices.filter(s=>plain(s.heading)&&plain(s.text)).map((s,i)=>({heading:'Приложение '+(i+1)+'. '+s.heading,text:s.text}))}]:[])
 ];
}
function metadata(plan){
 const a=plan.student||{};
 return {school:plain(a.school)||'Школа',name:[a.firstName,a.lastName].filter(Boolean).join(' ')||'ФИО',
 className:plain(a.className)||'Класс',supervisor:plain(a.supervisor)||'Руководитель проекта',year:new Date().getFullYear()};
}
const regularFonts=['/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman.ttf','/usr/share/fonts/truetype/liberation2/LiberationSerif-Regular.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf'];
const boldFonts=['/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman_Bold.ttf','/usr/share/fonts/truetype/liberation2/LiberationSerif-Bold.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'];
export function academicPdf(plan,fallbackFont){
 return new Promise((resolve,reject)=>{
  const d=new PDFDocument({size:'A4',margins:{top:57,bottom:57,left:85,right:43},bufferPages:true,info:{Title:plan.title}}),chunks=[];
  d.on('data',x=>chunks.push(x));d.on('end',()=>resolve(Buffer.concat(chunks)));d.on('error',reject);
  const reg=regularFonts.find(p=>fs.existsSync(p))||fallbackFont;
  const bold=boldFonts.find(p=>fs.existsSync(p))||reg;
  d.registerFont('Academic',reg);d.registerFont('AcademicBold',bold);
  const m=metadata(plan), width=d.page.width-128, left=85, toc=[];
  const centered=(t,y,size=14)=>d.font('AcademicBold').fontSize(size).text(t,left,y,{width,align:'center'});
  d.font('Academic').fontSize(14).text(m.school,left,65,{width,align:'center'});
  centered('ИНДИВИДУАЛЬНЫЙ ИТОГОВЫЙ ПРОЕКТ ПО ТЕМЕ:',270);
  centered('«'+plan.title+'»',305,16);
  d.font('Academic').fontSize(14).text('Автор работы:\n'+m.name+'\nКласс: '+m.className+'\nРуководитель: '+m.supervisor,left,470,{width,align:'right',lineGap:5});
  d.text(m.year+' год',left,720,{width,align:'center'});
  d.addPage(); // reserve contents page
  let page=1;d.on('pageAdded',()=>page++);
  const start=(heading,level=0)=>{
   if(level===0)d.addPage();
   else if(d.y+55>d.page.height-57)d.addPage();
   toc.push({heading,page:page+1,level});
   d.font('AcademicBold').fontSize(14).text(heading,{align:level?'left':'center',lineGap:3});d.moveDown(0.65);
  };
  const write=(text,label='')=>{
   const ps=paragraphs(text);
   for(let i=0;i<ps.length;i++){
    d.font('Academic').fontSize(14).fillColor('black');
    if(label&&i===0)d.font('AcademicBold').text(label+': ',{continued:true,indent:28}).font('Academic').text(ps[i],{align:'justify',lineGap:5});
    else d.text(ps[i],{align:'justify',indent:28,lineGap:5});
    d.moveDown(0.45);
   }
  };
  for(const s of academicSections(plan)){
   start(s.heading);
   if(s.intro)for(const [label,value] of s.intro)write(value,label);
   if(s.sub)for(const sub of s.sub){start(sub.heading,1);write(sub.text);}
   if(s.text)write(s.text);
  }
  const range=d.bufferedPageRange();
  d.switchToPage(1);centered('СОДЕРЖАНИЕ',57);
  d.y=90;
  for(const row of toc){
   const y=d.y,x=left+(row.level?14:0),w=width-(row.level?14:0);
   d.font(row.level?'Academic':'AcademicBold').fontSize(11);
   const nameWidth=w-30;
   d.text(row.heading,x,y,{width:nameWidth,lineGap:1});
   const bottom=d.y;
   d.text(String(row.page),x+w-25,y,{width:25,align:'right',lineBreak:false});
   d.y=bottom+6;d.x=left;
  }
  for(let i=1;i<range.count;i++){
   d.switchToPage(i);d.font('Academic').fontSize(11).text(String(i+1),left,d.page.height-36,{width,align:'center',lineBreak:false});
  }
  d.end();
 });
}
export async function academicDocx(plan){
 const m=metadata(plan);
 const para=(text,opts={})=>new Paragraph({alignment:AlignmentType.JUSTIFIED,spacing:{after:100,line:360},indent:{firstLine:567},...opts,children:[new TextRun({text:plain(text),font:'Times New Roman',size:28})]});
 const center=(text,opts={})=>para(text,{alignment:AlignmentType.CENTER,indent:{firstLine:0},...opts});
 const heading=(text,level,pageBreakBefore=false)=>new Paragraph({text,heading:level,pageBreakBefore,alignment:level===HeadingLevel.HEADING_1?AlignmentType.CENTER:AlignmentType.LEFT,spacing:{before:200,after:180}});
 const children=[center(m.school),center('ИНДИВИДУАЛЬНЫЙ ИТОГОВЫЙ ПРОЕКТ ПО ТЕМЕ:',{spacing:{before:3000,after:200}}),center('«'+plan.title+'»'),
 para('Автор работы: '+m.name,{alignment:AlignmentType.RIGHT,spacing:{before:1800,after:100}}),
 para('Класс: '+m.className,{alignment:AlignmentType.RIGHT}),para('Руководитель: '+m.supervisor,{alignment:AlignmentType.RIGHT}),
 center(m.year+' год',{spacing:{before:2200,after:0}}),center('СОДЕРЖАНИЕ',{pageBreakBefore:true}),
 new TableOfContents('Содержание',{hyperlink:true,headingStyleRange:'1-2'})];
 for(const s of academicSections(plan)){
  children.push(heading(s.heading,HeadingLevel.HEADING_1,true));
  if(s.intro)for(const [label,value] of s.intro){const ps=paragraphs(value);children.push(new Paragraph({alignment:AlignmentType.JUSTIFIED,spacing:{after:100,line:360},indent:{firstLine:567},children:[new TextRun({text:label+': ',bold:true}),new TextRun(ps[0]||'')]}),...ps.slice(1).map(x=>para(x)));}
  if(s.sub)for(const sub of s.sub)children.push(heading(sub.heading,HeadingLevel.HEADING_2),...paragraphs(sub.text).map(x=>para(x)));
  if(s.text)children.push(...paragraphs(s.text).map(x=>para(x)));
 }
 return Packer.toBuffer(new Document({features:{updateFields:true},styles:{default:{document:{run:{font:'Times New Roman',size:28,color:'000000'}}},paragraphStyles:[1,2].map(n=>({id:'Heading'+n,name:'Heading '+n,basedOn:'Normal',next:'Normal',quickFormat:true,run:{font:'Times New Roman',size:28,bold:true,color:'000000'},paragraph:{keepNext:true,outlineLevel:n-1}}))},sections:[{properties:{titlePage:true,page:{size:{width:11906,height:16838},margin:{top:1134,bottom:1134,left:1701,right:850}}},footers:{default:new Footer({children:[new Paragraph({alignment:AlignmentType.CENTER,children:[new TextRun({children:[PageNumber.CURRENT]})]})]}),first:new Footer({children:[new Paragraph('')]})},children}]}));
}
