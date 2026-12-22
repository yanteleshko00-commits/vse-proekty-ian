// Telegram-only project package contract.
export const telegramProjectNames=['Проект_текст.pdf','Индивидуальный_проект.docx','Презентация_проекта.pdf','Презентация_проекта.pptx','Итоговый_продукт.pdf','Итоговый_продукт.png','Текст_защиты.pdf','Весь_проект.zip'];
export const deliveryNames=['Индивидуальный_проект.docx','Итоговый_продукт.pdf','Презентация_проекта.pptx','Текст_защиты.pdf'];
export function completeTelegramFiles(files,mode,deliveryOnly=false){
 const expected=deliveryOnly&&mode==='blur'&&files?.length===deliveryNames.length?deliveryNames:telegramProjectNames;
 if(!['blur','no_blur'].includes(mode)||!Array.isArray(files)||files.length!==expected.length)return false;
 const names=new Set(files.filter(f=>typeof f?.base64==='string'&&f.base64.length>0).map(f=>f.name));
 return expected.every(n=>names.has(n.replace(/\.[^.]+$/,ext=>'_'+mode+ext)));
}
export function telegramProjectSections(plan){
 const p=plan.projectContent||{},v=p.practice||{},product=plan.product||{};
 const rows=(...items)=>items.flat(Infinity).filter(x=>typeof x==='string'&&x.trim());
 const label=(title,value)=>value?title+': '+value:'';
 return [
 {title:'Введение',rows:rows(label('Актуальность',p.relevance),label('Проблема',p.problem),label('Цель',p.goal),(p.tasks||[]).map((x,i)=>'Задача '+(i+1)+': '+x),label('Объект',p.object),label('Предмет',p.subject),label('Гипотеза',p.hypothesis))},
 {title:'Теоретическая часть',rows:rows((p.theory||[]).map(x=>x.heading+'\n'+x.text))},
 {title:'Практическая часть',rows:rows(label('Методика',v.method),label('Материалы',v.materials),(v.steps||[]).map((x,i)=>(i+1)+'. '+x),label('Результат',v.result),label('Ограничения',v.limitations),label('Созданный продукт',rows(product.format,product.title).join(' — ')),product.subtitle,(product.sections||[]).map(x=>x.heading+': '+x.body),product.takeaway)},
 {title:'Заключение',rows:rows(p.conclusion)},
 {title:'Список источников',rows:rows((p.sources||[]).map(x=>x.url?x.title+' — '+x.url:x.title))},
 ...(plan.telegramExtraNote?[{title:'Примечание автора',rows:rows(plan.telegramExtraNote)}]:[])
 ];
}
