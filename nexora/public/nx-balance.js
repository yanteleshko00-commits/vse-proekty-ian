/* NEXORA browser compatibility: preserve native APIs when present. */
(function(){
  'use strict';
  function define(target,name,fn){if(target&&typeof target[name]!=='function'){try{Object.defineProperty(target,name,{value:fn,writable:true,configurable:true});}catch(e){try{target[name]=fn;}catch(ignore){}}}}
  if(typeof AbortSignal!=='undefined'&&typeof AbortController!=='undefined'){
    define(AbortSignal,'timeout',function(ms){var c=new AbortController();var t=setTimeout(function(){c.abort(typeof DOMException==='function'?new DOMException('Request timed out','TimeoutError'):undefined);},Math.max(0,Number(ms)||0));c.signal.addEventListener('abort',function(){clearTimeout(t);},{once:true});return c.signal;});
    define(AbortSignal,'any',function(signals){var c=new AbortController(),list=Array.from(signals),listeners=[];function cleanup(){listeners.forEach(function(pair){pair[0].removeEventListener('abort',pair[1]);});listeners=[];}function stop(s){cleanup();if(!c.signal.aborted)c.abort(s.reason);}for(var i=0;i<list.length;i++){if(list[i].aborted){stop(list[i]);return c.signal;}}list.forEach(function(s){var listener=function(){stop(s);};listeners.push([s,listener]);s.addEventListener('abort',listener,{once:true});});return c.signal;});
  }
  if(typeof crypto!=='undefined'&&typeof crypto.getRandomValues==='function')define(crypto,'randomUUID',function(){var b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;return Array.from(b,function(v){return ('0'+v.toString(16)).slice(-2);}).join('').replace(/^(........)(....)(....)(....)/,'$1-$2-$3-$4-');});
  define(Object,'hasOwn',function(o,k){return Object.prototype.hasOwnProperty.call(o,k);});
  function at(i){var n=Number(i)||0;n=n<0?Math.ceil(n):Math.floor(n);if(n<0)n+=this.length;return n>=0&&n<this.length?this[n]:undefined;}
  define(Array.prototype,'at',at);define(String.prototype,'at',at);
  function replaceChildren(){var fragment=document.createDocumentFragment();for(var i=0;i<arguments.length;i++){var item=arguments[i];fragment.appendChild(item instanceof Node?item:document.createTextNode(String(item)));}while(this.firstChild)this.removeChild(this.firstChild);this.appendChild(fragment);}
  if(typeof Element!=='undefined')define(Element.prototype,'replaceChildren',replaceChildren);
  if(typeof DocumentFragment!=='undefined')define(DocumentFragment.prototype,'replaceChildren',replaceChildren);
  if(typeof HTMLFormElement!=='undefined')define(HTMLFormElement.prototype,'requestSubmit',function(submitter){if(submitter){submitter.click();return;}var b=document.createElement('button');b.type='submit';b.hidden=true;this.appendChild(b);try{b.click();}finally{b.remove();}});
})();
(()=>{'use strict';
 const items=[...document.querySelectorAll('[data-nx-balance]')];if(!items.length)return;
 const path=location.pathname;
 const next=['/studio/image/','/studio/math/','/studio/text/','/studio/project/','/chat','/game','/billing.html'].includes(path)?path:path==='/chat/'?'/chat':path==='/game/'?'/game':'';
 const login='/auth/start'+(next?'?next='+encodeURIComponent(next):'');
 function integer(value){
  if(typeof value==='string'&&/^\d+$/.test(value))return BigInt(value);
  return Number.isSafeInteger(value)&&value>=0?BigInt(value):null;
 }
 function render({count=null,unlimited=false,signed=false,unavailable=false}={}){
  const exact=count===null?'':String(count);
  const display=exact.length>8?'≈ '+exact[0]+','+exact.slice(1,3)+'×10^'+(exact.length-1):exact;
  for(const item of items){
   const b=item.querySelector('[data-nx-balance-value]');if(!b)continue;
   b.textContent=unlimited?'∞':display||'—';
   item.href=signed?'/billing.html':login;
   const label=unlimited?'Генерации без ограничений по балансу':exact?'Доступно генераций: '+exact:unavailable?'Баланс временно недоступен':'Войдите, чтобы увидеть баланс генераций';
   item.setAttribute('aria-label',label);item.title=label;
  }
 }
 const originalFetch=globalThis.fetch.bind(globalThis);
 let busy=false,signed=false,last=0,refreshAgain=false,settleTimer=null;
 async function refresh(force=false){
  if(document.visibilityState==='hidden')return;
  if(busy){if(force)refreshAgain=true;return;}
  if(!force&&Date.now()-last<5000)return;
  busy=true;last=Date.now();
  try{
   const r=await originalFetch('/api/me',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(12000)});
   if(r.status===401){signed=false;render();return;}
   if(!r.ok)throw Error('balance unavailable');
   const d=await r.json();signed=Boolean(d?.user?.id);
   if(!signed){render();return;}
   if(d.usage?.unlimitedGenerations===true){render({signed,unlimited:true});return;}
   const free=integer(d?.usage?.freeRequestsRemaining),paid=integer(d?.usage?.paidCredits);
   const count=free!==null&&paid!==null?free+paid:null;
   render({count,signed,unavailable:count===null});
  }catch{render({signed,unavailable:true});}
  finally{busy=false;if(refreshAgain){refreshAgain=false;void refresh(true);}}
 }
 // Observe only the application's own generation requests. Do not retry
 // generation, alter responses, or guess the new balance on the client.
 const generationRoute=/^\/(?:studio\/(?:image|math|text|project)\/)?api\/(?:images\/generate|solve|generate|chat|nexora-chat|generate-image|generate-project(?:\/start)?|edit-project|suggest-topics|argosha(?:\/generate)?|game\/(?:generate|code|repair))$/;
 const resultRoute=/^\/(?:studio\/project\/api\/generation-jobs|api\/argosha\/generation)\/[0-9a-f-]{36}$/i;
 function isGeneration(input,init){
  try{
   const url=new URL(typeof input==='string'?input:input?.url||String(input),location.href);
   if(url.origin!==location.origin)return false;
   const method=String(init?.method||input?.method||'GET').toUpperCase();
   return method==='POST'&&generationRoute.test(url.pathname)||method==='GET'&&resultRoute.test(url.pathname);
  }catch{return false;}
 }
 function refreshAfterResult(){
  // Give asynchronous accounting finalization time to settle; coalesce polls.
  if(settleTimer!==null)clearTimeout(settleTimer);
  settleTimer=setTimeout(()=>{settleTimer=null;void refresh(true);},900);
 }
 globalThis.fetch=async function(input,init){
  const tracked=isGeneration(input,init);
  try{
   const response=await originalFetch(input,init);
   if(tracked)refreshAfterResult();
   return response;
  }catch(error){if(tracked)refreshAfterResult();throw error;}
 };
 render();
 void refresh(true);
 addEventListener('focus',()=>void refresh());
 addEventListener('pageshow',()=>void refresh());
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void refresh();});
 // Refresh only while visible, at a modest rate. No background paid requests.
 setInterval(()=>{if(signed)void refresh();},30000);
 addEventListener('nexora:balance-changed',()=>void refresh(true));
})();
