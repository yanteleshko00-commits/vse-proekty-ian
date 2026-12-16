import test from 'node:test';
import assert from 'node:assert/strict';
import {editorToken,readEditorToken,editorFields,applyEditorChanges} from '../paid-project-editor.js';
const id='12345678-1234-4234-8234-123456789012',key='k'.repeat(32);
test('editor capability binds payment and chat, rejects forgery and expiry',()=>{
 const t=editorToken(key,id,123,1000);assert.equal(readEditorToken(key,t,1001).chat,123);
 assert.throws(()=>readEditorToken(key,t+'x',1001));
 assert.throws(()=>readEditorToken(key,t,86401000));
});
test('editor accepts only whitelisted bounded text; preserves image and product slide',()=>{
 const p={projectContent:{goal:'old'},slides:[{title:'first',imageUrl:'private'},{isProductSlide:true,title:'product'}],product:{title:'product'},defense:'speech'};
 const field=editorFields(p).find(x=>x.label==='Цель');
 applyEditorChanges(p,[{key:field.key,value:'new'}]);assert.equal(p.projectContent.goal,'new');
 assert.equal(p.slides[0].imageUrl,'private');assert.equal(p.slides[1].title,'product');
 assert.throws(()=>applyEditorChanges(p,[{key:'__proto__',value:'x'}]));
 assert.throws(()=>applyEditorChanges(p,[{key:field.key,value:'x'.repeat(5000)}]));
});
