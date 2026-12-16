// Public samples are generated on demand by the existing authorized admin workflow.
// Never copy a customer's order, questionnaire, or project files into this directory.
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
export const examples=Object.freeze({
 ecology:'Раздельный сбор отходов и экология',
 technology:'Искусственный интеллект в повседневной жизни',
 health:'Влияние сна на успеваемость школьников'
});
const kinds=Object.freeze({presentation:'Презентация_проекта_no_blur.pdf',text:'Проект_текст_no_blur.pdf',product:'Итоговый_продукт_no_blur.pdf',defense:'Текст_защиты_no_blur.pdf'});
const valid=(obj,key)=>typeof key==='string'&&Object.hasOwn(obj,key);
export function mountExampleCatalog(app,{directory,generateProject,personalizeDraft,now=Date.now}){
 const folder=join(directory,'public-examples'),running=new Map();
 const manifest=slug=>join(folder,slug+'.json');
 async function entry(slug){try{const d=JSON.parse(await readFile(manifest(slug),'utf8'));if(d.slug!==slug||d.topic!==examples[slug]||!Number.isFinite(d.createdAt))return null;return d;}catch{return null;}}
 app.get('/api/project-examples',async(_req,res)=>{
  const items=(await Promise.all(Object.keys(examples).map(entry))).filter(Boolean);res.set('Cache-Control','public, max-age=60');res.json({items});
 });
 app.get('/api/project-examples/:slug/:kind',async(req,res)=>{
  const {slug,kind}=req.params;if(!valid(examples,slug)||!valid(kinds,kind)||!await entry(slug))return res.sendStatus(404);
  try{const b=await readFile(join(folder,slug+'-'+kind+'.pdf'));res.set({'Content-Type':'application/pdf','Cache-Control':'public, max-age=300','Content-Disposition':'inline'});return res.send(b);}catch{return res.sendStatus(404);}
 });
 async function start(slug){
  if(!valid(examples,slug))throw Object.assign(Error('invalid_example'),{status:400});
  if(await entry(slug))return {status:'completed'};
  if(running.has(slug))return {status:running.get(slug)};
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
    const data={slug,topic:examples[slug],createdAt:now(),slideCount:12,kinds:Object.keys(kinds)};
    await writeFile(manifest(slug)+'.tmp',JSON.stringify(data),{mode:0o600});await rename(manifest(slug)+'.tmp',manifest(slug));
    running.set(slug,'completed');
   }catch(e){running.delete(slug);console.warn('[example-catalog]',slug,e?.name||'Error');}
  })();
  return {status:'running'};
 }
 return {start,isRunning:()=>[...running.values()].includes('running')};
}
