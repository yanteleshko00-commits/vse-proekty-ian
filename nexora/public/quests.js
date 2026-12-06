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
const $=id=>document.getElementById(id);
let challenge='',signed=false,busy=false,telegramPending=false,telegramCompleted=false,installEvent=null,step=0,device='',browser='',answers={};
const standalone=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const tell=s=>{$('message').textContent=s};
function state(data){
 signed=true;$('guest').hidden=true;
 $('earned').textContent=data.earned;
 $('registered').textContent=data.registrations?'Выполнено ✓ — награда получена':'Ожидает регистрации друга';
 $('purchases').textContent=data.purchases?'Выполнено ✓ — награда получена':'Ожидает первой оплаты';
 $('ref').value=data.shareUrl||new URL('/r/'+encodeURIComponent(data.code),location.origin).href;
 $('copy').disabled=false;
 challenge=data.installChallenge||'';
 $('install').disabled=!!data.installed;$('install').textContent=data.installed?'Выполнено ✓':standalone()?'Получить награду':'Выполнить';
 telegramCompleted=!!data.telegram;$('telegram').textContent=data.telegram?'Выполнено ✓ · Открыть канал ↗':'Перейти в канал ↗';
}
async function request(path,options){
 const r=await fetch(path,{credentials:'same-origin',cache:'no-store',...options,signal:AbortSignal.timeout(20000)});
 if(r.status===401){signed=false;$('guest').hidden=false;for(const id of ['copy','install'])$(id).disabled=true;throw Error('Войдите в NEXORA ID.');}
 if(!r.ok)throw Error('Сервис наград временно недоступен. Попробуйте ещё раз.');
 return r.json();
}
async function refresh(){
 if(busy||telegramPending||document.hidden)return;busy=true;
 try{
  const data=await request('/api/quests');state(data);
  const {usage={}}=await request('/api/me');
  const {freeRequestsRemaining,paidCredits}=usage;
  const valid=/^\d+$/.test(String(freeRequestsRemaining))&&/^\d+$/.test(String(paidCredits));
  $('balance').textContent=usage.unlimitedGenerations?'∞':valid?String(BigInt(freeRequestsRemaining)+BigInt(paidCredits)):'—';tell('');
 }catch(e){tell(e.message)}finally{busy=false;}
}
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;});
window.addEventListener('appinstalled',()=>{tell('Откройте NEXORA с главного экрана, войдите в аккаунт и получите награду.');});
const browserOptions={ios:['Safari','Другой браузер'],android:['Chrome','Другой браузер'],computer:['Chrome / Edge','Safari на Mac','Другой браузер']};
function question(){
 if(step===0)return {title:'На каком устройстве вы хотите установить NEXORA?',options:[['ios','iPhone / iPad'],['android','Android'],['computer','Компьютер']]};
 if(step===1)return {title:'Какой браузер вы используете?',options:(browserOptions[device]||[]).map(x=>[x,x])};
 if(step===2){
  const instruction=device==='ios'?'Откройте NEXORA в Safari и нажмите «Поделиться».':browser==='Safari на Mac'?'Откройте NEXORA в Safari и выберите «Файл» → «Добавить в Dock».':'Откройте меню браузера и найдите «Установить приложение» или «Добавить на главный экран».';
  return {title:instruction+' Получилось?',options:[['yes','Да, получилось'],['no','Нет, нужна помощь']]};
 }
 if(step===3)return {title:device==='ios'?'Выбрали «На экран Домой» и нажали «Добавить»?':'Подтвердили установку приложения?',options:[['yes','Да, приложение добавлено'],['no','Пока нет']]};
 return {title:'Открыли NEXORA с главного экрана или из списка установленных приложений?',options:[['yes','Да, уже открыл'],['no','Нет, ещё в браузере']]};
}
function renderStep(){
 const q=question();$('stepCount').textContent='Вопрос '+(step+1)+' из 5';
 $('guideProgress').style.width=((step+1)*20)+'%';
 $('step').textContent=q.title;$('back').disabled=step===0;
 $('next').textContent=step===4?'Проверить установку':'Далее';
 $('next').disabled=!answers[step]||((step>=2)&&answers[step]!=='yes');
 const host=$('answers');host.replaceChildren();
 for(const [value,label] of q.options){const btn=document.createElement('button');btn.type='button';btn.textContent=label;btn.setAttribute('aria-pressed',String(answers[step]===value));btn.onclick=()=>{answers[step]=value;for(let i=step+1;i<5;i++)delete answers[i];if(step===0)device=value;if(step===1)browser=value;renderStep();if(value==='no'&&step>=2){const help=document.createElement('p');help.textContent=step===4?'Закройте это окно и откройте NEXORA через установленную иконку.':device==='ios'?'Используйте Safari. Если пункта нет, прокрутите меню «Поделиться» вниз.':'Попробуйте Chrome или Edge с поддержкой установки приложений.';host.append(help);}};host.append(btn);}
 if(step===2&&device!=='ios'&&installEvent){const btn=document.createElement('button');btn.textContent='Установить через браузер';btn.onclick=async()=>{const e=installEvent;installEvent=null;try{await e.prompt();await e.userChoice;}catch{}renderStep();};host.append(btn);}
}
async function claimInstall(){
 if(!standalone()){tell('Пока приложение открыто в браузере. Откройте его с главного экрана и вернитесь к квесту.');return;}
 $('install').disabled=true;
 try{
   if(!challenge||Number(challenge.split('.')[0])<Date.now()+5000){const d=await request('/api/quests');state(d);}
   const data=await request('/api/quests/install',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({challenge,standalone:standalone()})});
   state(data);await refresh();tell(data.awarded?'Начислена +1 генерация!':'Награда уже получена.');
 }catch(e){tell(e.message);$('install').disabled=false;}
}
$('back').onclick=()=>{if(step>0)step--;renderStep();};
$('next').onclick=()=>{if($('next').disabled)return;if(step<4){step++;renderStep()}else{$('guide').close();void claimInstall();}};
$('close').onclick=()=>$('guide').close();
$('install').onclick=()=>{if(!signed)return;if(standalone()){void claimInstall();return;}step=0;device='';browser='';answers={};renderStep();$('guide').showModal();};
$('copy').onclick=async()=>{if(!signed)return;try{await navigator.clipboard.writeText($('ref').value);tell('Ссылка скопирована.')}catch{$('ref').select();tell('Скопируйте выделенную ссылку.')}};
$('telegram').addEventListener('click',async()=>{
 if(telegramPending||telegramCompleted)return;
 telegramPending=true;
 try{
  const data=await request('/api/quests/telegram',{method:'POST',headers:{Accept:'application/json'},keepalive:true});
  state(data);telegramPending=false;await refresh();tell(data.awarded?'Начислены +2 генерации!':'Награда уже получена.');
 }catch(e){tell(e.message+' Канал можно открыть независимо от начисления. Для повторной попытки нажмите ссылку ещё раз.');}
 finally{telegramPending=false;}
});
window.addEventListener('focus',refresh);window.addEventListener('pageshow',refresh);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
refresh();
})();
