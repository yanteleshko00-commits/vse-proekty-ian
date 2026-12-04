'use strict';
const message=document.getElementById('message'),login=document.getElementById('login'),check=document.getElementById('check'),buttons=[...document.querySelectorAll('[data-plan]')];
let enabled=false,busy=false,userId='',test=false;
const storageKey=()=> 'nx-yookassa-v1:'+userId;
const selected=new URLSearchParams(location.search).get('plan');
function state(){try{return JSON.parse(localStorage.getItem(storageKey())||'null');}catch{return null;}}
function store(v){localStorage.setItem(storageKey(),JSON.stringify(v));}
function update(){for(const b of buttons)b.disabled=!enabled||busy;check.hidden=!state()?.id;check.disabled=busy;}
async function api(url,options){const r=await fetch(url,{...options,cache:'no-store',credentials:'same-origin'});const d=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(d.error||'Не удалось выполнить запрос.'),{status:r.status});return d;}
async function status(){
 const order=state();if(!order?.id)return;
 busy=true;update();
 try{const p=await api('/api/billing/status/'+encodeURIComponent(order.id));
 if(p.status==='succeeded'){message.textContent=p.test?'Тестовая оплата прошла. Реальные генерации не начисляются.':p.credited?'Оплата подтверждена. Начислено '+p.credits+' генераций.':'Оплата получена. Проверяем начисление.';if(p.test||p.credited)localStorage.removeItem(storageKey());}
 else if(p.status==='canceled'){message.textContent='Платёж отменён. Можно выбрать пакет повторно.';localStorage.removeItem(storageKey());}
 else message.textContent='Оплата пока не подтверждена. Проверьте статус позже.';
 }catch(e){message.textContent=e.message;if(e.status===401)login.hidden=false;}finally{busy=false;update();}
}
async function pay(plan){
 if(busy||!enabled)return;
 if(!window.confirm((test?'Тестовая покупка: ':'Купить пакет ') + plan.toUpperCase()+'?'))return;
 busy=true;update();
 try{
 let order=state();
 if(order?.id){message.textContent='Сначала проверьте предыдущий платёж.';return;}
 if(order&&order.plan!==plan){message.textContent='Предыдущая попытка не завершена. Повторите выбор того же пакета.';return;}
 if(!order){order={plan,orderId:crypto.randomUUID()};store(order);}
 const p=await api('/api/billing/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({packageId:plan,orderId:order.orderId})});store({...order,id:p.id});
 if(p.confirmationUrl)location.assign(p.confirmationUrl);else message.textContent='Платёж создан. Проверьте его статус.';
 }catch(e){message.textContent=e.message;if(e.status===401)login.hidden=false;}finally{busy=false;update();}
}
for(const b of buttons)b.addEventListener('click',()=>void pay(b.dataset.plan));check.addEventListener('click',()=>void status());
(async()=>{try{const c=await api('/api/billing/config');if(!c.enabled){message.textContent='Оплата пока не подключена.';return;}test=c.test;const me=await api('/api/me');userId=me.user.id;if(!c.test)await api('/api/billing/preflight');enabled=true;message.textContent=test?'Тестовый режим: без реального списания и начисления.':'Выберите пакет генераций.';if(selected)buttons.find(b=>b.dataset.plan===selected)?.focus();if(state()?.id)await status();}catch(e){message.textContent=e.status===401?'Для покупки войдите в аккаунт.':e.message;login.hidden=e.status!==401;}finally{update();}})();
