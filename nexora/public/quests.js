(()=>{'use strict';
const $=id=>document.getElementById(id);
let challenge='',signed=false,busy=false,installEvent=null,step=0,steps=[];
const standalone=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const tell=s=>{$('message').textContent=s};
function state(data){
 signed=true;$('guest').hidden=true;
 $('earned').textContent=data.earned;
 $('registered').textContent='Приглашено: '+data.registrations;
 $('purchases').textContent='Оплатили: '+data.purchases;
 $('ref').value=new URL('/r/'+encodeURIComponent(data.code),location.origin).href;
 $('copy').disabled=false;
 challenge=data.installChallenge||'';
 $('install').disabled=!!data.installed;$('install').textContent=data.installed?'Выполнено ✓':standalone()?'Получить награду':'Выполнить';
 $('telegram').disabled=!!data.telegram;$('telegram').textContent=data.telegram?'Выполнено ✓':'Перейти в канал ↗';
}
async function request(path,options){
 const r=await fetch(path,{credentials:'same-origin',cache:'no-store',...options,signal:AbortSignal.timeout(20000)});
 if(r.status===401){signed=false;$('guest').hidden=false;for(const id of ['copy','install','telegram'])$(id).disabled=true;throw Error('Войдите в NEXORA ID.');}
 if(!r.ok)throw Error('Сервис наград временно недоступен. Попробуйте ещё раз.');
 return r.json();
}
async function refresh(){
 if(busy||document.hidden)return;busy=true;
 try{
  const data=await request('/api/quests');state(data);
  const me=await request('/api/me');const n=Number(me.usage?.freeRequestsRemaining)+Number(me.usage?.paidCredits);
  $('balance').textContent=Number.isSafeInteger(n)&&n>=0?n:'—';tell('');
 }catch(e){tell(e.message)}finally{busy=false;}
}
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;});
window.addEventListener('appinstalled',()=>{tell('Откройте NEXORA с главного экрана, войдите в аккаунт и получите награду.');});
function renderStep(){
 $('stepCount').textContent='Шаг '+(step+1)+' из '+steps.length;
 $('step').textContent=steps[step];$('back').disabled=step===0;
 $('next').textContent=step===steps.length-1?'Понятно':'Далее';
}
$('back').onclick=()=>{if(step>0)step--;renderStep();};
$('next').onclick=()=>{if(step+1<steps.length){step++;renderStep()}else $('guide').close()};
$('close').onclick=()=>$('guide').close();
$('install').onclick=async()=>{
 if(!signed)return;
 if(standalone()){
  $('install').disabled=true;
  try{
   if(!challenge||Number(challenge.split('.')[0])<Date.now()+5000){const d=await request('/api/quests');state(d);}
   const data=await request('/api/quests/install',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({challenge,standalone:standalone()})});
   state(data);await refresh();tell(data.awarded?'Начислена +1 генерация!':'Награда уже получена.');
  }catch(e){tell(e.message);$('install').disabled=false;}return;
 }
 if(installEvent){const e=installEvent;installEvent=null;try{await e.prompt();await e.userChoice;}catch{}tell('После установки откройте приложение с главного экрана.');return;}
 const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 steps=ios?['Откройте NEXORA в Safari.','Нажмите кнопку «Поделиться» (квадрат со стрелкой вверх).','Выберите «На экран Домой» и нажмите «Добавить».','Откройте NEXORA с главного экрана, войдите и вернитесь к этому квесту.']:['Откройте NEXORA в Chrome, Edge или совместимом браузере.','В меню браузера найдите «Установить приложение» или «Добавить на главный экран».','Подтвердите установку.','Откройте установленное приложение, войдите и вернитесь к этому квесту.'];
 step=0;renderStep();$('guide').showModal();
};
$('copy').onclick=async()=>{if(!signed)return;try{await navigator.clipboard.writeText($('ref').value);tell('Ссылка скопирована.')}catch{$('ref').select();tell('Скопируйте выделенную ссылку.')}};
window.addEventListener('focus',refresh);window.addEventListener('pageshow',refresh);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
refresh();
})();