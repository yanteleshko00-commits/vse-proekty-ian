// Static actions replacing the page's inline event handlers; no eval or user-supplied code.
document.addEventListener('click',event=>{
 const target=event.target instanceof Element?event.target.closest('[data-project-action]'):null;
 if(!target)return;
 switch(target.dataset.projectAction){
  case 'action-1': go('how'); break;
  case 'action-2': go('tariffs'); break;
  case 'action-3': openModal('info'); break;
  case 'action-4': go('generator'); break;
  case 'billing-mini': case 'billing-pro': case 'billing-max': location.assign('/billing.html?plan='+target.dataset.projectAction.slice(8)); break;
  case 'action-5': suggestProjectTopics(); break;
  case 'action-6': startProjectQuiz(); break;
  case 'action-7': editProject(); break;
  case 'action-8': downloadFile('Презентация_проекта.pptx'); break;
  case 'action-9': downloadFile('Презентация_проекта.pdf'); break;
  case 'action-10': downloadFile('Индивидуальный_проект.docx'); break;
  case 'action-11': downloadFile('Проект_текст.pdf'); break;
  case 'action-12': downloadFile('Текст_защиты.pdf'); break;
  case 'action-13': downloadFile('Итоговый_продукт.pdf'); break;
  case 'action-14': downloadFile('Итоговый_продукт.png'); break;
  case 'action-15': downloadAll(); break;
  case 'action-16': window.open('https://t.me/Ian2011t','_blank','noopener,noreferrer'); break;
  case 'action-17': window.openInstallWizard(); break;
  case 'action-18': closeModal('info'); break;
  case 'action-19': window.closeInstallWizard(); break;
  case 'action-20': closeModal('menu'); break;
  case 'action-21': closeModal('menu');go('generator'); break;
  case 'action-22': closeModal('menu');go('tariffs'); break;
  case 'action-23': closeModal('menu');openModal('info'); break;
 }
});

(function(){
 'use strict';
 const get=id=>document.getElementById(id);
 if(!get('phone-stage'))return;
 const icons={
 browser:'<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
 share:'<path d="M12 15V3m-4 4 4-4 4 4M7 10H5v11h14V10h-2"/>',
 home:'<path d="M4 10 12 3l8 7v11H4zM12 11v6m-3-3h6"/>',
 check:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
 menu:'<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>'
 };
 const steps={
 iphone:[
 ['Открой сайт в Safari','Если ты внутри другого приложения, открой эту страницу в Safari. Затем вернись к инструкции, если она закрылась.','browser'],
 ['Нажми «Поделиться»','Найди кнопку с квадратом и стрелкой вверх в панели Safari.','share'],
 ['Выбери «На экран Домой»','Прокрути меню действий вниз. При необходимости включи открытие как веб-приложения.','home'],
 ['Нажми «Добавить»','Подтверди действие в Safari. После установки открой NEXORA с домашнего экрана.','check']
 ],
 android:[
 ['Открой сайт в Chrome','Если страница открыта внутри другого приложения, перейди в Chrome.','browser'],
 ['Открой меню Chrome','Нажми три точки в верхней или нижней части браузера.','menu'],
 ['Выбери «Установить приложение»','Если такого пункта нет, найди «Добавить на главный экран».','home'],
 ['Подтверди установку','Нажми «Установить» или «Добавить». После этого открой NEXORA с главного экрана.','check']
 ]};
 let step=0,device='',busy=false,transitionId=0,animation=null;
 const stage=get('phone-stage');
 const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const cancelMotion=()=>{transitionId++;animation?.cancel();animation=null;busy=false;stage.removeAttribute('aria-busy');};
 const render=()=>{
  const question=get('phone-question'),description=get('phone-description'),symbol=get('phone-symbol');
  get('phone-step-number').textContent='Шаг '+(step+1)+' из 5';
  get('phone-track').setAttribute('aria-valuenow',String(step+1));
  get('phone-fill').style.width=((step+1)*20)+'%';
  get('phone-back').disabled=busy||step===0;
  get('phone-options').hidden=step!==0;
  get('phone-next').disabled=busy||(step===0&&!device);
  get('phone-next').textContent=step===4?'Готово':'Далее →';
  if(step===0){
   question.textContent='Какой у тебя телефон?';
   description.textContent='Выбери устройство, чтобы получить подходящую инструкцию.';
   symbol.replaceChildren();
  }else{
   const [title,detail,icon]=steps[device][step-1];
   question.textContent=title;description.textContent=detail;
   symbol.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+icons[icon]+'</svg>';
  }
  get('phone-options').querySelectorAll('[data-phone-device]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.phoneDevice===device)));
 };
 async function changeStep(target){
  if(busy||target<0||target>4||target===step||!device)return;
  if(reduced()||typeof stage.animate!=='function'){step=target;render();return;}
  const id=++transitionId,direction=Math.sign(target-step);
  busy=true;stage.setAttribute('aria-busy','true');
  get('phone-next').disabled=true;get('phone-back').disabled=true;
  const play=async(frames,options)=>{
   animation=stage.animate(frames,options);
   try{await animation.finished;}catch{}
  };
  try{
   await play([{opacity:1,transform:'translateX(0)'},{opacity:0,transform:'translateX('+(-direction*18)+'px)'}],{duration:110,easing:'ease-in',fill:'forwards'});
   if(id!==transitionId)return;
   animation?.cancel();step=target;render();
   await play([{opacity:0,transform:'translateX('+(direction*26)+'px)'},{opacity:1,transform:'translateX(0)'}],{duration:260,easing:'cubic-bezier(.22,.75,.22,1)',fill:'both'});
  }finally{
   if(id===transitionId){animation?.cancel();animation=null;busy=false;stage.removeAttribute('aria-busy');render();get('phone-question').focus({preventScroll:true});}
  }
 }
 window.openInstallWizard=()=>{
  cancelMotion();step=0;device='';render();openModal('phone');get('phone-options').querySelector('button').focus();
 };
 window.closeInstallWizard=()=>{cancelMotion();closeModal('phone');};

 get('phone-options').addEventListener('click',event=>{
  const button=event.target.closest('[data-phone-device]');
  if(busy||!button||!Object.hasOwn(steps,button.dataset.phoneDevice))return;
  device=button.dataset.phoneDevice;render();
 });
 get('phone-next').addEventListener('click',()=>{
  if(busy||!device)return;
  if(step===4){window.closeInstallWizard();return;}
  void changeStep(step+1);
 });
 get('phone-back').addEventListener('click',()=>{if(step>0)void changeStep(step-1);});
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&get('phone').style.display==='flex')window.closeInstallWizard();});
})();
