import test from 'node:test';
import assert from 'node:assert/strict';
import {enrichProjectInParallel} from '../project-enrichment.js';
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject};}
test('defense and image tasks start together and both complete before file assembly',async()=>{
 const defense=deferred(),images=deferred(),started=[];let complete=false;
 const work=enrichProjectInParallel(()=>{started.push('defense');return defense.promise;},()=>{started.push('images');return images.promise;}).then(v=>{complete=true;return v});
 await Promise.resolve();assert.deepEqual(started,['defense','images']);
 images.resolve('full-quality photos');await Promise.resolve();assert.equal(complete,false);
 defense.resolve('full defense');assert.deepEqual(await work,['full defense','full-quality photos']);
});
test('an image failure does not abandon the defense checkpoint',async()=>{
 const defense=deferred();let done=false;const work=enrichProjectInParallel(()=>defense.promise,()=>{throw Error('image failure')});
 const checked=assert.rejects(work,/image failure/).then(()=>{done=true});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(done,false);defense.resolve();await checked;
});
