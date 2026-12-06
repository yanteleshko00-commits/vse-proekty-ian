import test from 'node:test';
import assert from 'node:assert/strict';
import {BUNDLE_FILES,completeBundle,bundleDelivery,makeBundlePreviews} from '../project-bundle.js';
test('unpaid project exposes only raster sketches, no checkpoint or original data',async()=>{
 const original={project:{title:'Topic',slideCount:7,defense:'SECRET',slides:[{title:'Secret slide'}]},files:BUNDLE_FILES.map(name=>({name,base64:'SECRET'})),fileErrors:[]};
 assert.equal(completeBundle(original),true);
 assert.equal(completeBundle({...original,files:original.files.slice(1)}),false);
 const previews=await makeBundlePreviews(original);
 assert.equal(previews.length,7);
 const locked=bundleDelivery({bundlePaid:false,bundleMissing:3,bundlePreviews:previews,result:original});
 assert.equal(locked.locked,true);assert.equal(locked.cost,9);assert.equal(locked.missing,3);assert.deepEqual(locked.files,[]);
 assert.equal(locked.project.defense,undefined);assert.equal(locked.project.slides,undefined);
 assert.ok(!JSON.stringify(locked).includes('SECRET'));
 assert.equal(bundleDelivery({bundlePaid:true,result:original}),original);
});
