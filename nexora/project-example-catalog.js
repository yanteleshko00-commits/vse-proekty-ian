// Public samples are generated on demand by the existing authorized admin workflow.
// Never copy a customer's order, questionnaire, or project files into this directory.
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
export const examples=Object.freeze({
 ecology:'Раздельный сбор отходов и экология',
 technology:'Искусственный интеллект в повседневной жизни',
 health:'Влияние сна на успеваемость школьников',
 space:'Исследование Солнечной системы',
 art:'Цвет и композиция в современном дизайне'
});
const kinds=Object.freeze({presentation:'Презентация_проекта_no_blur.pdf',text:'Проект_текст_no_blur.pdf',product:'Итоговый_продукт_no_blur.pdf',defense:'Текст_защиты_no_blur.pdf'});
const valid=(obj,key)=>typeof key==='string'&&Object.hasOwn(obj,key);
export function mountExampleCatalog(app,{directory,generateProject,personalizeDraft,now=Date.now}){
 const folder=join(directory,'public-examples'),running=new Map(),failedAt=new Map();
 const manifest=slug=>join(folder,slug+'.json');
 async function entry(slug){try{const d=JSON.parse(await readFile(manifest(slug),'utf8'));if(d.slug!==slug||d.topic!==examples[slug]||!Number.isFinite(d.createdAt))return null;return d;}catch{return null;}}
 async function archiveReady(slug){try{const b=await readFile(join(folder,slug+'-archive.zip'));return b.length>=4&&b.length<=40*1024*1024&&b.subarray(0,4).toString('hex')==='504b0304';}catch{return false;}}
 async function list(){const items=(await Promise.all(Object.keys(examples).map(entry))).filter(Boolean);return items.sort((a,b)=>(b.visualScore||0)-(a.visualScore||0)||b.createdAt-a.createdAt);}
 async function top(){const items=await list();const selected=[];for(const item of items){if(await archiveReady(item.slug))selected.push({slug:item.slug,topic:item.topic});if(selected.length===3)break;}return selected;}
 app.get('/api/project-examples',async(_req,res)=>{
  const items=await list();res.set('Cache-Control','public, max-age=60');res.json({items});
 });
 app.get('/api/project-examples/:slug/:kind',async(req,res)=>{
  const {slug,kind}=req.params;if(!valid(examples,slug)||(!valid(kinds,kind)&&kind!=='archive')||!await entry(slug))return res.sendStatus(404);
  try{const archive=kind==='archive';const b=await readFile(join(folder,slug+'-'+kind+(archive?'.zip':'.pdf')));if(archive&&(b.length>40*1024*1024||b.subarray(0,4).toString('hex')!=='504b0304'))return res.sendStatus(404);res.set({'Content-Type':archive?'application/zip':'application/pdf','Cache-Control':'public, max-age=300','Content-Disposition':archive?'attachment; filename="'+slug+'.zip"':'inline'});return res.send(b);}catch{return res.sendStatus(404);}
 });
 async function start(slug){
  if(!valid(examples,slug))throw Object.assign(Error('invalid_example'),{status:400});
  if(await entry(slug)&&await archiveReady(slug))return {status:'completed'};
  if(running.get(slug)==='running')return {status:'running'};
  if([...running.values()].includes('running'))throw Object.assign(Error('catalog_busy'),{status:429});
  running.set(slug,'running');
  void (async()=>{
   try{
    let draft;
    await generateProject({topic:examples[slug],slidesCount:12,productType:'',style:''},()=>{},p=>{draft=p;});
    if(!draft||draft.slides?.length!==12)throw Error('missing_draft');
    // Explicitly use empty author/school data. This is a new, dedicated demo.
    const result=await personalizeDraft(draft,{firstName:'',lastName:'',className:'',school:'',extraRequirements:''},()=>{});
    await mkdir(folder,{recursive:true,mode:0o700});
    for(const [kind,name] of Object.entries(kinds)){
     const f=result.files?.find(x=>x.name===name),b=Buffer.from(f?.base64||'','base64');
     if(b.length<5||b.length>30*1024*1024||b.subarray(0,5).toString()!=='%PDF-')throw Error('invalid_demo');
     const dest=join(folder,slug+'-'+kind+'.pdf');await writeFile(dest+'.tmp',b,{mode:0o600});await rename(dest+'.tmp',dest);
    }
    const zip=Buffer.from(result.files?.find(f=>f.name==='Весь_проект_no_blur.zip')?.base64||'','base64');
    if(zip.length<4||zip.length>40*1024*1024||zip.subarray(0,4).toString('hex')!=='504b0304')throw Error('invalid_demo_archive');
    const archive=join(folder,slug+'-archive.zip');await writeFile(archive+'.tmp',zip,{mode:0o600});await rename(archive+'.tmp',archive);
    const photos=draft.slides.filter(s=>!s.isProductSlide&&s.imageBytes?.length),distinct=new Set(photos.map(s=>s.imageUrl||s.imageQuery||s.title));
    const visualScore=Math.min(11,distinct.size)*5+new Set(draft.slides.map(s=>s.type)).size*3+Math.min(11,photos.length);
    const data={slug,topic:examples[slug],createdAt:now(),slideCount:12,kinds:Object.keys(kinds),visualScore};
    await writeFile(manifest(slug)+'.tmp',JSON.stringify(data),{mode:0o600});await rename(manifest(slug)+'.tmp',manifest(slug));
    running.set(slug,'completed');
   }catch(e){running.delete(slug);failedAt.set(slug,now());console.warn('[example-catalog]',slug,e?.name||'Error');}
  })();
  return {status:'running'};
 }
 async function prepare(canStart=true){
  const items=await top();if(items.length>=3)return {items,preparing:false};
  if([...running.values()].includes('running'))return {items,preparing:true};
  if(!canStart)return {items,preparing:true};
  for(const slug of Object.keys(examples)){
   if((failedAt.has(slug)&&now()-failedAt.get(slug)<600000)||await archiveReady(slug)&&await entry(slug))continue;
   try{const state=await start(slug);if(state.status==='running')return {items,preparing:true};}catch(e){if(e.status===429)return {items,preparing:true};}
  }
  return {items,preparing:false};
 }
 return {start,prepare,top,isRunning:()=>[...running.values()].includes('running')};
}
