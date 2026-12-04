import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../public/billing.html',import.meta.url),'utf8');
const js=readFileSync(new URL('../public/assets/yookassa-checkout.js',import.meta.url),'utf8');
test('checkout layout retains fixed tariff labels, accessibility, and no extra confirmation',()=>{
 assert.match(html,/data-plan="mini" disabled/);assert.match(html,/99 <small>₽/);
 assert.match(html,/299 <small>₽/);assert.match(html,/499 <small>₽/);
 assert.match(html,/5 генераций/);assert.match(html,/20 генераций/);assert.match(html,/50 генераций/);
 assert.match(html,/\/auth\/start\?billing=1/);assert.match(html,/prefers-color-scheme:dark/);
 assert.match(html,/aria-live="polite"/);assert.doesNotMatch(js,/window\.confirm|\bconfirm\(/);
});
test('click creates one payment and redirects directly; preflight remains mandatory',async()=>{
 const nodes=new Map(),storage=new Map(),calls=[],redirects=[];
 const node=()=>({hidden:true,textContent:'',dataset:{},addEventListener(){},setAttribute(){},querySelector(){return this;}});
 const buttons=['mini','pro','max'].map(plan=>({...node(),dataset:{plan}}));
 const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};
 const ctx=vm.createContext({document:{getElementById:get,querySelectorAll:()=>buttons},location:{search:'',assign:v=>redirects.push(v)},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},URL,URLSearchParams,AbortController,setTimeout,clearTimeout,crypto:{randomUUID:()=> '11111111-1111-4111-8111-111111111111'},fetch:async(url,opts)=>{calls.push(url);return {ok:true,json:async()=>url.endsWith('/config')?{enabled:true,test:false}:url.endsWith('/me')?{user:{id:'owner'}}:url.endsWith('/create')?{id:'payment',confirmationUrl:'https://yookassa.ru/pay'}:{ok:true}};}});
 vm.runInContext(js,ctx);await new Promise(r=>setImmediate(r));
 assert.deepEqual(calls,['/api/billing/config','/api/me','/api/billing/preflight']);
 assert.equal(buttons[0].disabled,false);
 await vm.runInContext("Promise.all([pay('mini'),pay('mini')])",ctx);
 assert.equal(calls.filter(x=>x.endsWith('/create')).length,1);
 assert.deepEqual(redirects,['https://yookassa.ru/pay']);
 await vm.runInContext("pay('mini')",ctx);
 assert.equal(calls.filter(x=>x.endsWith('/create')).length,1);
});
