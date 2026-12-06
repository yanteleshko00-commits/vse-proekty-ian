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
