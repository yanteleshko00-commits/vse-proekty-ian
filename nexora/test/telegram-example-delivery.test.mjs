import test from 'node:test';
import assert from 'node:assert/strict';
import {createExampleDelivery,selectExamples} from '../telegram-example-delivery.js';
const items=['technology','ecology','space','art'].map(slug=>({slug,topic:'Тема '+slug}));
const response=kind=>new Response(kind==='archive'?Buffer.from([80,75,3,4,1]):Buffer.from('%PDF-1.7'),{headers:{'Content-Type':kind==='archive'?'application/zip':'application/pdf'}});
test('only known unique demo slugs, at most three examples',()=>{
 assert.deepEqual(selectExamples({items:[{slug:'../../private',topic:'bad'},items[0],items[0],...items.slice(1)]}).map(x=>x.slug),['technology','ecology','space']);
});
test('sends three presentations and complete archives without payment, blocks repeat spam',async()=>{
 const sent=[],msgs=[],actions=[],urls=[];
 const d=createExampleDelivery({request:async(a)=>{actions.push(a);return {items,preparing:false};},sendText:async(c,t)=>msgs.push(t),sendFile:async(c,n,b)=>sent.push(n),fetcher:async(url)=>{urls.push(url);return response(url.endsWith('/archive')?'archive':'presentation');}});
 await d.deliver(7);assert.deepEqual(actions,['catalog-list']);assert.equal(sent.length,6);assert.equal(sent.filter(n=>n.endsWith('.zip')).length,3);assert.equal(sent.filter(n=>n.endsWith('.pdf')).length,3);assert.ok(urls.every(u=>u.startsWith('https://vse-proekty-ian.onrender.com/api/project-examples/')));
 await d.deliver(7);assert.equal(sent.length,6);assert.match(msgs.at(-1),/уже отправлены/);
});
test('waits for two real examples, never sends one or fake previews',async()=>{
 const sent=[];let attempts=0;
 const d=createExampleDelivery({request:async()=>++attempts===1?{items:[],preparing:true}:{items:items.slice(0,2),preparing:false},sleep:async()=>{},sendText:async()=>{},sendFile:async(c,n)=>sent.push(n),fetcher:async(url)=>response(url.endsWith('/archive')?'archive':'presentation')});
 await d.deliver(7);assert.equal(attempts,2);assert.equal(sent.length,4);
});
test('empty catalog does not send invented files',async()=>{
 let sends=0;const messages=[];
 const d=createExampleDelivery({request:async()=>({items:[],preparing:false}),sendText:async(c,t)=>messages.push(t),sendFile:async()=>sends++});
 await d.deliver(7);assert.equal(sends,0);assert.match(messages.at(-1),/Пока нет двух/);
});
