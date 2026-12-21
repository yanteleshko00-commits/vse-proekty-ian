import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {featuredExamples,examples,mountExampleCatalog} from '../project-example-catalog.js';
test('catalog prepares only the two requested featured demos, in order, with real generator callbacks',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'nx-catalog-test-'));
 const generated=[];
 const pdf=Buffer.from('%PDF-1.7').toString('base64'),zip=Buffer.from([80,75,3,4,1]).toString('base64');
 const files=['Презентация_проекта','Проект_текст','Итоговый_продукт','Текст_защиты'].map(name=>({name:name+'_no_blur.pdf',base64:pdf}));files.push({name:'Весь_проект_no_blur.zip',base64:zip});
 const c=mountExampleCatalog({get(){}},{directory:dir,generateProject:async(body,progress,onDraft)=>{generated.push(body);await onDraft({slides:Array.from({length:12},()=>({type:'cover'}))});},personalizeDraft:async()=>({files})});
 try{
  assert.deepEqual(featuredExamples,['nexora','survival']);
  for(let i=0;i<100;i++){const d=await c.prepare();if(d.items.length===2)break;await new Promise(r=>setTimeout(r,10));}
  assert.deepEqual((await c.top()).map(x=>x.topic),[examples.nexora,examples.survival]);
  assert.deepEqual(generated.map(x=>x.topic),[examples.nexora,examples.survival]);
  assert.ok(generated.every(x=>x.extraRequirements.length>100));
  await c.prepare();assert.equal(generated.length,2);
 }finally{await rm(dir,{recursive:true,force:true});}
});
