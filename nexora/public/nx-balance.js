(()=>{'use strict';
 const items=[...document.querySelectorAll('[data-nx-balance]')];if(!items.length)return;
 const path=location.pathname;
 const next=['/studio/image/','/studio/math/','/studio/text/','/studio/project/','/chat','/game','/billing.html'].includes(path)?path:path==='/chat/'?'/chat':path==='/game/'?'/game':'';
 const login='/auth/start'+(next?'?next='+encodeURIComponent(next):'');
 function integer(value){if(typeof value!=='number'&&typeof value!=='string')return null;if(typeof value==='string'&&!/^\d+$/.test(value))return null;const n=Number(value);return Number.isSafeInteger(n)&&n>=0?n:null;}
 function render({count=null,signed=false,unavailable=false}={}){
  for(const item of items){
   const b=item.querySelector('[data-nx-balance-value]');if(!b)continue;
   b.textContent=count===null?'—':String(count);
   item.href=signed?'/billing.html':login;
   const label=count!==null?'Доступно генераций: '+count:unavailable?'Баланс временно недоступен':'Войдите, чтобы увидеть баланс генераций';
   item.setAttribute('aria-label',label);item.title=label;
  }
 }
 let busy=false,signed=false,last=0;
 async function refresh(force=false){
  if(busy||document.visibilityState==='hidden'||(!force&&Date.now()-last<5000))return;
  busy=true;last=Date.now();
  try{
   const r=await fetch('/api/me',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(12000)});
   if(r.status===401){signed=false;render();return;}
   if(!r.ok)throw Error('balance unavailable');
   const d=await r.json();signed=Boolean(d?.user?.id);
   if(!signed){render();return;}
   const free=integer(d?.usage?.freeRequestsRemaining),paid=integer(d?.usage?.paidCredits);
   const count=free!==null&&paid!==null&&Number.isSafeInteger(free+paid)?free+paid:null;
   render({count,signed,unavailable:count===null});
  }catch{render({signed,unavailable:true});}
  finally{busy=false;}
 }
 render();
 void refresh(true);
 addEventListener('focus',()=>void refresh());
 addEventListener('pageshow',()=>void refresh());
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void refresh();});
 // Refresh only while visible, at a modest rate. No background paid requests.
 setInterval(()=>{if(signed)void refresh();},30000);
 addEventListener('nexora:balance-changed',()=>void refresh(true));
})();