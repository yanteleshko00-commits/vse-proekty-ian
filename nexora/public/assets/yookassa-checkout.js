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
'use strict';

const message=document.getElementById('message'),feedback=document.getElementById('feedback'),login=document.getElementById('login'),check=document.getElementById('check'),retry=document.getElementById('retry'),buttons=[...document.querySelectorAll('[data-plan]')];
const labels={mini:'Мини',pro:'Про',max:'Макс'};
let enabled=false,busy=false,userId='',test=false,activePlan='';
const storageKey=()=> 'nx-yookassa-v1:'+userId;
const selected=new URLSearchParams(location.search).get('plan');
function state(){try{return JSON.parse(localStorage.getItem(storageKey())||'null');}catch{return null;}}
function store(v){localStorage.setItem(storageKey(),JSON.stringify(v));}
function notice(text='',kind=''){message.textContent=text;feedback.dataset.kind=kind;message.hidden=!text;}
function update(){
 for(const b of buttons){
  b.disabled=!enabled||busy;
  b.setAttribute('aria-busy',String(busy&&activePlan===b.dataset.plan));
  b.querySelector('.action-label').textContent=busy&&activePlan===b.dataset.plan?'Открываем оплату…':'Получить '+({mini:5,pro:20,max:50}[b.dataset.plan])+' генераций';
 }
 check.hidden=!userId||!state()?.id;check.disabled=busy;retry.disabled=busy;
 feedback.hidden=!message.textContent&&login.hidden&&check.hidden&&retry.hidden;
}
async function api(url,options={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);
 try{
  const r=await fetch(url,{...options,cache:'no-store',credentials:'same-origin',signal:controller.signal});
  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw Object.assign(new Error(d.error||'Не удалось выполнить запрос.'),{status:r.status});
  return d;
 }catch(e){if(e.name==='AbortError')throw new Error('Сервис долго отвечает. Повторите попытку.');throw e;}
 finally{clearTimeout(timer);}
}
function errorNotice(e){
 notice(e.status===401?'Войдите в аккаунт NEXORA, чтобы пополнить баланс генераций.':e.message,'error');
 if(e.status===401){enabled=false;login.hidden=false;}
}
async function status(){
 const order=state();if(!order?.id||busy)return;
 busy=true;notice('Проверяем платёж…');update();
 try{
  const p=await api('/api/billing/status/'+encodeURIComponent(order.id));
  if(p.status==='succeeded'){
   notice(p.test?'Тестовая оплата прошла. Реальные генерации не начисляются.':p.credited?'Оплата подтверждена. Начислено '+p.credits+' генераций.':'Оплата получена. Проверяем начисление.','success');
   if(p.test||p.credited)localStorage.removeItem(storageKey());
   if(p.credited&&!p.test&&typeof dispatchEvent==='function')dispatchEvent(new Event('nexora:balance-changed'));
  }else if(p.status==='canceled'){
   notice('Платёж отменён. Можно выбрать пакет повторно.');localStorage.removeItem(storageKey());
  }else notice('Оплата пока не подтверждена. Проверьте статус позже.');
 }catch(e){errorNotice(e);}
 finally{busy=false;update();}
}
async function pay(plan){
 if(busy||!enabled||!Object.hasOwn(labels,plan))return;
 busy=true;activePlan=plan;notice('');update();
 try{
  let order=state();
  if(order?.id){notice('Сначала проверьте предыдущий платёж.');return;}
  if(order&&order.plan!==plan){notice('Предыдущая попытка не завершена. Повторите выбор того же пакета.');return;}
  if(!order){order={plan,orderId:crypto.randomUUID()};store(order);}
  const p=await api('/api/billing/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({packageId:plan,orderId:order.orderId})});
  store({...order,id:p.id});
  if(p.confirmationUrl){
   const url=new URL(p.confirmationUrl);
   if(url.protocol!=='https:'||url.username||url.password||!['yoomoney.ru','yookassa.ru'].some(h=>url.hostname===h||url.hostname.endsWith('.'+h)))throw new Error('Некорректная ссылка на оплату.');
   location.assign(url.href);
  }else notice('Платёж создан. Проверьте его статус.');
 }catch(e){errorNotice(e);}
 finally{busy=false;activePlan='';update();}
}
async function init(){
 if(busy)return;
 busy=true;enabled=false;retry.hidden=true;login.hidden=true;notice('Проверяем доступность оплаты…');update();
 try{
  const c=await api('/api/billing/config');
  if(!c.enabled){notice('Оплата пока недоступна.','error');retry.hidden=false;return;}
  test=c.test;const me=await api('/api/me');userId=me.user.id;
  if(!test)await api('/api/billing/preflight');
  enabled=true;notice(test?'Тестовый режим: без реального списания и начисления.':'');
 }catch(e){errorNotice(e);retry.hidden=e.status===401||e.status===403;}
 finally{busy=false;update();}
 if(enabled&&state()?.id)await status();
}
for(const b of buttons)b.addEventListener('click',()=>void pay(b.dataset.plan));
check.addEventListener('click',()=>void status());retry.addEventListener('click',()=>void init());
// A lobby tariff link highlights the intended package, without starting a payment.
if(Object.hasOwn(labels,selected)){
 const chosen=buttons.find(b=>b.dataset.plan===selected);
 if(chosen){
  chosen.setAttribute('data-selected-package','true');
  chosen.scrollIntoView?.({block:'nearest'});
 }
}
void init();
