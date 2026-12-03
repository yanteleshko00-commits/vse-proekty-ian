import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
const base='https://vse-proekty-ian-1.onrender.com', pipeline='parallel-enrichment-v1';
const cookie=new Map();
async function request(path,data,method='GET'){
 const headers={Accept:'application/json','Content-Type':'application/json',Origin:base};
 if(cookie.size)headers.Cookie=[...cookie].map(([k,v])=>k+'='+v).join('; ');
 const r=await fetch(base+path,{method,headers,body:method==='POST'?JSON.stringify(data):undefined,redirect:'error',signal:AbortSignal.timeout(60000)});
 for(const line of r.headers.getSetCookie()){const [pair]=line.split(';');const at=pair.indexOf('=');if(at>0)cookie.set(pair.slice(0,at),pair.slice(at+1));}
 return {status:r.status,json:await r.json().catch(()=>({}))};
}
let published=false;
for(let i=0;i<30;i++){
 try{const h=await request('/api/health');if(h.status===200&&h.json.projectPipeline===pipeline){published=true;break;}}catch{}
 await delay(5000);
}
assert.ok(published,'New project pipeline is not published');
const id=randomUUID(),started=performance.now();
let r=await request('/api/generate-project/start',{topic:'Почему сменяются времена года',slidesCount:7,requestId:id},'POST');
assert.equal(r.status,202,'Job must be accepted');
let lastStage='';
const deadline=Date.now()+420000;
while(Date.now()<deadline){
 await delay(4000);
 r=await request('/api/generation-jobs/'+id);
 assert.equal(r.status,200,'Job poll failed');
 if(r.json.stage!==lastStage){lastStage=r.json.stage;console.log(JSON.stringify({stage:lastStage,progress:r.json.progress,elapsedMs:Math.round(performance.now()-started)}));}
 if(r.json.status!=='running')break;
}
const elapsedMs=Math.round(performance.now()-started);
assert.equal(r.json.status,'completed','Project did not complete');
const result=r.json.result, project=result.project, metrics=result.generationMetrics;
assert.equal(metrics?.pipeline,pipeline,'Result does not come from optimized pipeline');
assert.equal(project.slideCount,7);
assert.equal(project.slides.length,7);
assert.equal(project.slides.at(-1).isProductSlide,true);
assert.ok(!project.presentationWarning,'Presentation must pass the original AI quality checks');
assert.ok(project.defense?.length>=500,'Defense speech is incomplete');
assert.ok(project.projectContent?.defenseQuestions?.length>=3,'Defense Q&A incomplete');
assert.ok(project.projectContent?.tasks?.length>=3,'Project foundation incomplete');
assert.ok(project.product?.sections?.length>=2,'Final product incomplete');
assert.deepEqual(result.fileErrors,[]);
const expected=['Итоговый_продукт.pdf','Итоговый_продукт.png','Презентация_проекта.pptx','Презентация_проекта.pdf','Индивидуальный_проект.docx','Проект_текст.pdf','Текст_защиты.pdf','Весь_проект.zip'];
assert.deepEqual(result.files.map(f=>f.name).sort(),[...expected].sort());
const bytes={};
for(const file of result.files){
 const b=Buffer.from(file.base64,'base64');assert.ok(b.length>1000,'Empty or tiny file');
 if(file.name.endsWith('.pdf'))assert.equal(b.subarray(0,5).toString(),'%PDF-');
 else if(file.name.endsWith('.png'))assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 else assert.equal(b.subarray(0,4).toString('hex'),'504b0304');
 if(file.name==='Презентация_проекта.pdf')assert.equal((b.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,7);
 if(file.name.endsWith('.pptx')){for(let i=1;i<=7;i++)assert.ok(b.includes(Buffer.from('ppt/slides/slide'+i+'.xml')));assert.ok(!b.includes(Buffer.from('ppt/slides/slide8.xml')));}
 bytes[file.name]=b.length;
}
console.log(JSON.stringify({status:'PASS',elapsedMs,metrics,files:bytes,slides:project.slideCount,defenseQuestions:project.projectContent.defenseQuestions.length,fileErrors:0,presentationWarning:false,photos:project.slides.filter(s=>!s.isProductSlide&&s.imageCredit).length}));
