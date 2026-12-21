import {projectOrigin} from './telegram-hosts.js';
// Paid Telegram project editor. Tokens are capabilities, never public identifiers.
import {createHmac,timingSafeEqual} from 'node:crypto';
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {serialize,deserialize} from 'node:v8';
import {join} from 'node:path';
import {completeTelegramFiles} from './telegram-project-standard.js';
const origin=projectOrigin;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const error=(status)=>Object.assign(Error('editor_unavailable'),{status});
export const editorDownloads=['Индивидуальный_проект_no_blur.docx','Итоговый_продукт_no_blur.pdf','Презентация_проекта_no_blur.pptx','Текст_защиты_no_blur.pdf'];
export function editorToken(secret,id,chat,now=Date.now()){
 if(secret.length<32||!uuid.test(id)||!Number.isSafeInteger(chat)||chat<=0)throw error(403);
 const data=Buffer.from(JSON.stringify({id,chat,exp:now+86400000})).toString('base64url');
 return data+'.'+createHmac('sha256',secret).update('paid-editor-v1:'+data).digest('base64url');
}
export function readEditorToken(secret,token,now=Date.now()){
 if(secret.length<32||typeof token!=='string'||token.length>512)throw error(403);
 const [data,sig,...rest]=token.split('.');
 if(!data||!sig||rest.length)throw error(403);
 const expected=createHmac('sha256',secret).update('paid-editor-v1:'+data).digest('base64url');
 if(Buffer.byteLength(sig)!==Buffer.byteLength(expected)||!timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))throw error(403);
 let p;try{p=JSON.parse(Buffer.from(data,'base64url').toString('utf8'));}catch{throw error(403);}
 if(!uuid.test(p.id)||!Number.isSafeInteger(p.chat)||p.chat<=0||!Number.isFinite(p.exp)||p.exp<=now)throw error(403);return p;
}
// Only text fields from the trusted, saved plan can be edited. No image URLs, paths,
// student identifiers, raw HTML, payment state, or slide types are accepted from the browser.
export function editorFields(plan){
 const rows=[];
 const add=(obj,key,group,label,max)=>{
  if(obj&&typeof obj[key]==='string')rows.push({key:group+':'+label,group,label,max,value:obj[key],apply:v=>{obj[key]=v;}});
 };
 const arr=(list,group,label,max)=>{if(Array.isArray(list))list.forEach((v,i)=>add(list,i,group,label+' '+(i+1),max));};
 const p=plan.projectContent||{};
 for(const [k,l] of Object.entries({relevance:'Актуальность',problem:'Проблема',goal:'Цель',object:'Объект',subject:'Предмет',hypothesis:'Гипотеза',conclusion:'Заключение'}))add(p,k,'Текст проекта',l,4000);
 arr(p.tasks,'Текст проекта','Задача',1000);
 (p.theory||[]).forEach((t,i)=>{add(t,'heading','Теория '+(i+1),'Заголовок',200);add(t,'text','Теория '+(i+1),'Текст',10000);});
 const v=p.practice||{};
 for(const [k,l] of Object.entries({method:'Методика',materials:'Материалы',result:'Результат',limitations:'Ограничения'}))add(v,k,'Практическая часть',l,5000);
 arr(v.steps,'Практическая часть','Шаг',1500);
 (plan.slides||[]).forEach((s,i)=>{
  if(s.isProductSlide)return;const g='Слайд '+(i+1);
  for(const [k,l,m] of [['title','Заголовок',90],['subtitle','Подзаголовок',140],['body','Текст',300],['leftTitle','Левый заголовок',55],['rightTitle','Правый заголовок',55],['quote','Цитата',230],['statistic','Число',35],['statisticLabel','Подпись',110],['notes','Заметки',650]])add(s,k,g,l,m);
  for(const [k,l] of [['bullets','Пункт'],['steps','Шаг'],['leftItems','Слева'],['rightItems','Справа']])arr(s[k],g,l,100);
  (s.cards||[]).forEach((c,j)=>{add(c,'title',g,'Карточка '+(j+1)+' · заголовок',55);add(c,'text',g,'Карточка '+(j+1)+' · текст',170);add(c,'value',g,'Карточка '+(j+1)+' · число',25);});
  (s.table||[]).forEach((row,j)=>arr(row,g,'Таблица '+(j+1)+' · ячейка',70));
 });
 const product=plan.product||{};
 for(const [k,l] of Object.entries({title:'Название',subtitle:'Подзаголовок',audience:'Аудитория',takeaway:'Вывод'}))add(product,k,'Проектный продукт',l,500);
 (product.sections||[]).forEach((s,i)=>{add(s,'heading','Проектный продукт','Раздел '+(i+1)+' · заголовок',150);add(s,'body','Проектный продукт','Раздел '+(i+1)+' · текст',1500);});
 arr(product.steps,'Проектный продукт','Шаг',300);arr(product.checklist,'Проектный продукт','Пункт',300);
 add(plan,'defense','Защита','Речь',20000);
 return rows.map((r,i)=>({...r,key:String(i)}));
}
export function applyEditorChanges(plan,changes){
 const rows=editorFields(plan),index=new Map(rows.map(r=>[r.key,r]));
 if(!Array.isArray(changes)||changes.length>rows.length||changes.length>500)throw error(400);
 const seen=new Set();
 for(const c of changes){const r=index.get(c?.key);if(!r||seen.has(c.key)||typeof c.value!=='string'||c.value.length>Math.max(r.max,r.value.length)||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(c.value))throw error(400);seen.add(c.key);}
 for(const c of changes)index.get(c.key).apply(c.value);
}
export function mountPaidEditor(app,{directory,secret,payment,cachedFinal,rebuild,enabled,now=Date.now}){
 const busy=new Set(),rates=new Map();
 const file=id=>join(directory,id+'.editor');
 async function load(id,chat){try{const d=deserialize(await readFile(file(id)));return d.chat===chat&&d.plan?.slides?.length===12?d:null;}catch{return null;}}
 async function store(id,data){const bytes=serialize(data);if(bytes.length>112*1024*1024)throw error(413);await mkdir(directory,{recursive:true,mode:0o700});const dest=file(id),tmp=dest+'.tmp';await writeFile(tmp,bytes,{mode:0o600});await rename(tmp,dest);}
 async function initialize(id,chat,plan){if(!uuid.test(id)||plan?.slides?.length!==12)throw error(400);await store(id,{chat,plan,revision:0,files:null});}
 async function link(id,chat){if(!enabled||!await load(id,chat))return null;return origin+'/project-editor.html#'+editorToken(secret,id,chat,now());}
 app.post('/api/paid-project-editor',async(req,res)=>{
  res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
  let active=null;
  try{
   if(!enabled)throw error(503);
   if(req.get('sec-fetch-site')==='cross-site'||(req.get('origin')&&req.get('origin')!==origin))throw error(403);
   if(!req.is('application/json'))throw error(415);
   const p=readEditorToken(secret,String(req.get('authorization')||'').replace(/^Bearer /,''),now());
   const key=p.id,rate=rates.get(key)||{at:now(),n:0};if(now()-rate.at>60000){rate.at=now();rate.n=0;}if(++rate.n>30)throw error(429);rates.set(key,rate);if(rates.size>1000)for(const [k,v] of rates)if(now()-v.at>60000)rates.delete(k);
   const paid=await payment.status(p.chat,p.id);if(!paid.paid)throw error(402);
   const action=req.body?.action;
   if(action==='save'){if(busy.has(key)||busy.size>=1)throw error(429);busy.add(key);active=key;}
   const d=await load(key,p.chat);if(!d)throw error(404);const originalFiles=await cachedFinal(key,p.chat);if(!originalFiles)throw error(404);
   if(action==='load')return res.json({title:d.plan.title,revision:d.revision,fields:editorFields(d.plan).map(({apply,...r})=>r),downloads:editorDownloads});
   if(action==='download'){
    const name=req.body.name;if(!editorDownloads.includes(name))throw error(400);
    const files=d.files||originalFiles,f=files?.find(x=>x.name===name);if(!f)throw error(404);
    res.set({'Content-Type':f.mime||'application/octet-stream','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(name)});return res.send(Buffer.from(f.base64,'base64'));
   }
   if(action!=='save')throw error(400);
   if(req.body.revision!==d.revision)throw error(409);
   applyEditorChanges(d.plan,req.body.changes);
   const result=await rebuild(d.plan);
   if(!completeTelegramFiles(result.files,'no_blur'))throw error(502);
   await store(key,{...d,revision:d.revision+1,files:result.files});
   return res.json({revision:d.revision+1});
  }catch(e){return res.status(Number.isInteger(e.status)&&e.status>=400&&e.status<=599?e.status:503).json({error:'editor_unavailable'});}
  finally{if(active)busy.delete(active);}
 });
 return {initialize,link};
}
