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
"use strict";

// NEXORA Game Studio: description -> actual HTML source -> isolated live game.
// No AI or user code is ever evaluated in the parent NEXORA document.
(function(){
 const $=id=>document.getElementById(id);
 const idea=$("ai-idea"),build=$("ai-build"),code=$("ai-source"),frame=$("ai-frame");
 const status=$("ai-status"),error=$("ai-error");
 const playTab=$("ai-play-tab"),codeTab=$("ai-code-tab");
 const DRAFT_KEY="nexora-game-idea-draft-v1";
 const MODE_KEY="nexora-game-dimension-v1";
 const PENDING_KEY="nexora-game-pending-v2";
 const PENDING_TTL=24*60*60*1000;
 function readPending(){try{const p=JSON.parse(localStorage.getItem(PENDING_KEY)||"null");if(p&&typeof p.id==="string"&&typeof p.description==="string"&&["auto","2d","3d"].includes(p.dimension)&&Number.isFinite(p.createdAt)&&Date.now()-p.createdAt<PENDING_TTL)return p;}catch{}return null;}
 function savePending(p){try{localStorage.setItem(PENDING_KEY,JSON.stringify(p));return true;}catch{return false;}}
 function clearPending(id){try{if(readPending()?.id===id)localStorage.removeItem(PENDING_KEY);}catch{}}
 function newJobId(){if(globalThis.crypto?.randomUUID)return crypto.randomUUID();const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;const h=Array.from(bytes,n=>n.toString(16).padStart(2,"0")).join("");return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20);}

 let dimension="auto";
 let raw="",compiled="",busy=false,ready=false,sourceKind="",previewUrl="",playing=false,testing=false,restoreOverflow="",restoreBodyOverflow="",playerAnchor=null;
 const player=$("ai-game-view"),launch=$("ai-open-game"),close=$("ai-close-game");
 const LIBRARY_KEY="nexora-my-games-v1",library=$("my-games-list"),libraryStatus=$("my-games-status");
 let selectedId=null,currentReview=null,currentDesign=null,gameDimension="auto",runtimeQA=null,previewCreatedAt=0,checkControls=false,levelCount=0;
 function readLibrary(){try{const items=JSON.parse(localStorage.getItem(LIBRARY_KEY)||"[]");return Array.isArray(items)?items.filter(x=>x&&typeof x.id==="string"&&typeof x.html==="string"&&x.html.length<=52000&&typeof x.title==="string").slice(0,25):[];}catch{return [];}}
 function storeLibrary(items){try{localStorage.setItem(LIBRARY_KEY,JSON.stringify(items.slice(0,25)));return true;}catch{libraryStatus.textContent="Не удалось сохранить игру: хранилище заполнено или недоступно.";return false;}}
 function renderLibrary(){library.replaceChildren();const items=readLibrary();if(!items.length){libraryStatus.textContent="Пока нет сохранённых игр. Создайте первую игру.";return;}libraryStatus.textContent=items.length+" · сохранено в этом браузере";for(const item of items){const card=document.createElement("article"),open=document.createElement("button"),title=document.createElement("strong"),meta=document.createElement("small"),del=document.createElement("button");card.className="nx-library-card";open.type="button";open.className="nx-library-open";title.textContent=item.title;meta.textContent=(item.dimension==="3d"?"3D":"Игра")+" · "+(item.review?.status==="passed"?"ИИ-проверка пройдена":"Черновик");open.append(title,meta);open.addEventListener("click",()=>void loadSaved(item));del.type="button";del.className="nx-library-delete";del.textContent="×";del.setAttribute("aria-label","Удалить "+item.title);del.addEventListener("click",()=>{if(storeLibrary(readLibrary().filter(x=>x.id!==item.id)))renderLibrary();});card.append(open,del);library.append(card);}}
 function persistGame(originalIdea=idea.value.trim()){if(!ready||!raw||!currentReview)return;const id=selectedId||globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);const item={id,title:$("ai-game-title").textContent.slice(0,75),idea:originalIdea.slice(0,500),html:raw,dimension:gameDimension,review:currentReview,design:currentDesign,checkControls,levelCount,createdAt:Date.now()};if(storeLibrary([item,...readLibrary().filter(x=>x.id!==id)])){selectedId=id;renderLibrary();}}
 function renderDesign(design){
  currentDesign=design&&typeof design==="object"?design:null;
  const panel=$("ai-design-brief"),content=$("ai-design-text");
  if(!panel||!content)return;
  panel.hidden=!currentDesign;
  if(!currentDesign){content.textContent="";return;}
  const {visual,mechanics,controls,progression,levels,requirements}=currentDesign;
  const actions=Array.isArray(requirements)?requirements.filter(item=>item&&typeof item.action==="string"&&typeof item.outcome==="string")
   .map(item=>item.action+" → "+item.outcome).join("\n"):"";
  const sections=[["Механики из описания",actions],["Дизайн",visual],["Механики",mechanics],
   ["Управление",controls],["Прогресс",progression],
   ["Уровни",Array.isArray(levels)?levels.map((level,i)=>(i+1)+". "+level).join("\n"):""]];
  content.textContent=sections.filter(([,description])=>typeof description==="string"&&description).map(([label,description])=>label+"\n"+description).join("\n\n");
 }
 function reportReview(){renderDesign(currentDesign);const passed=currentReview?.status==="passed";$("ai-source-label").textContent=passed?"ИИ проверил код":"Личный черновик";launch.querySelector("strong").textContent=passed?"Открыть игру":"Открыть черновик";$("ai-review-report").textContent=passed?(currentReview.repaired?"ИИ исправил замечания, повторная проверка и пробный запуск пройдены.":"ИИ-проверка и пробный запуск пройдены."):"Пробный запуск пройден, но ИИ не подтвердил качество. Это личный черновик, возможны баги. "+(currentReview?.issues||[]).slice(0,3).join(" · ");if(runtimeQA?.visual==="sampled")$("ai-review-report").textContent+=" Проверены кадры сцены после старта.";else $("ai-review-report").textContent+=" Проверка изображения сцены недоступна для этого формата.";}
 async function loadSaved(item){if(busy)return;clearError();setBusy(true);try{if(playing)closeGame();ready=false;launch.hidden=true;selectedId=item.id;currentDesign=item.design||null;currentReview=item.review||{status:"needs_review",issues:[]};gameDimension=item.dimension;checkControls=item.checkControls===true;levelCount=item.levelCount===10?10:0;idea.value=item.idea||item.title;selectDimension(["auto","2d","3d"].includes(item.dimension)?item.dimension:"auto");raw=item.html;code.value=raw;$("ai-game-title").textContent=item.title;$("ai-description").textContent="Сохранённая игра";setStatus("Проверяю запуск сохранённой игры…");await compileGame(raw,true,null,item.idea||item.title);showReady();reportReview();persistGame(item.idea||item.title);setStatus("Игра открыта из библиотеки.");setBusy(false);void openGame();}catch(e){fail(e.message);setStatus("Не удалось открыть сохранённую игру.");}finally{setBusy(false);}}
 renderLibrary();
 function setStatus(message){status.textContent=message;}
 function fail(message){error.hidden=false;error.textContent=String(message||"Ошибка генерации.").slice(0,400);}
 function clearError(){error.hidden=true;error.textContent="";}

 function selectDimension(next){
  if(!["auto","2d","3d"].includes(next))return;
  dimension=next;
  document.querySelectorAll("[data-game-dimension]").forEach(button=>{
   const chosen=button.dataset.gameDimension===dimension;
   button.classList.toggle("selected",chosen);
   button.setAttribute("aria-pressed",String(chosen));
  });
  try{localStorage.setItem(MODE_KEY,dimension);}catch{}
 }
 function setLoader(active){
  $("ai-loading").hidden=!active;
  $("ai-placeholder").classList.toggle("is-building",active);
 }
 let lastSource='',lastAttempt=null;
 function resetLive(){
  lastSource='';lastAttempt=null;
  $("nx-live-provider").textContent="Подключение к ИИ";
  $("nx-live-count").textContent="0 символов";
  $("nx-live-source").textContent="Ожидаю первые строки кода…";
  $("nx-live-phase").textContent="Ожидание ответа модели";
 }
 function showLive(progress){
  if(!progress||typeof progress!=="object")return;
  const source=typeof progress.source==="string"?progress.source:"";
  const pre=$("nx-live-source");
  if(progress.attempt!==lastAttempt){lastAttempt=progress.attempt;lastSource="";}
  $("nx-live-provider").textContent=String(progress.provider||"NEXORA AI").slice(0,80);
  $("nx-live-count").textContent=source.length.toLocaleString("ru-RU")+" символов";
  $("nx-live-phase").textContent=progress.phase==="designing"?"Проектирую дизайн, правила и игровые механики":progress.phase==="designed"?"План готов · перехожу к разработке":progress.phase==="design_fallback"?"Планирование внутри модели · отдельный план недоступен":progress.phase==="parallel"?"DeepSeek и Gemini создают варианты одновременно":progress.phase==="reviewing"?"ИИ проверяет код и игровые механики":progress.phase==="repairing"?"ИИ исправляет обнаруженные ошибки":progress.phase==="writing"?"Получаю реальный HTML / CSS / JS":"Ожидаю ответ модели";
  if(source!==lastSource||!source){pre.textContent=source||"Ожидаю первые строки кода…";pre.scrollTop=pre.scrollHeight;lastSource=source;}
 }
 const pad=player.querySelector(".ai-dpad"),padButtons=[...pad.querySelectorAll("[data-game-arrow]")];
 const actionLabels={jump:"Прыжок",shoot:"Выстрел",interact:"Взаимодействие",boost:"Ускорение",brake:"Тормоз",drift:"Дрифт"};
 const arrowGlyphs={up:"↑",down:"↓",left:"←",right:"→"};
 const arrowLabels={up:"Вверх",down:"Вниз",left:"Влево",right:"Вправо"};
 function updateControls(){
  const controls=Array.isArray(runtimeQA?.controls)?runtimeQA.controls:null;
  const has=mode=>controls?.includes(mode);
  const native=has("native")||runtimeQA?.nativeControls===true;
  const pedals=has("pedals");
  const horizontal=!controls||has("horizontal"),vertical=!controls||has("vertical")||pedals;
  const action=controls?(actionLabels[controls.find(mode=>Object.hasOwn(actionLabels,mode))]||""):"Действие";
  const look=has("look")||(!controls&&gameDimension==="3d");
  const pointer=has("pointer");
  for(const button of padButtons){
   const dir=button.dataset.gameArrow;
   button.hidden=dir==="space"?!action:["left","right"].includes(dir)?!horizontal:!vertical;
   const pedal=pedals&&dir==="up"?"Газ":pedals&&dir==="down"?"Тормоз":"";
   button.textContent=dir==="space"?action:pedal||arrowGlyphs[dir];
   button.setAttribute("aria-label",dir==="space"?action:pedal||arrowLabels[dir]);
  }
  pad.hidden=native||!(horizontal||vertical||action);
  pad.classList.toggle("single-axis",!horizontal||!vertical);
  const touch=matchMedia("(any-pointer:coarse)").matches;
  player.classList.toggle("nx-has-touch",touch);
  const movement=horizontal||vertical?(touch?"Движение — экранные стрелки":"Движение — стрелки или WASD"):"";
  const driving=pedals?(touch?"Газ и тормоз — кнопки":"Газ / тормоз — ↑ / ↓"):"";
  $("ai-control-hint").textContent=native?"Управление в игре":[movement,driving,action?(touch?action:action+" — пробел"):"",
   look?(touch?"Обзор — свайп по сцене":"Обзор — перетаскивание мышью"):"",
   pointer?(touch?"Касайтесь объектов":"Мышь — взаимодействие"):""].filter(Boolean).join(" · ");
 }
 function focusGame(){
  if(playing&&matchMedia("(any-pointer:fine)").matches)frame.focus({preventScroll:true});
 }
 function fitPlayer(){
  const viewport=window.visualViewport;
  if(!playing||!viewport||Math.abs(viewport.scale-1)>.02)return;
  player.style.setProperty("--nx-player-height",Math.floor(viewport.height)+"px");
  player.style.setProperty("--nx-player-top",Math.round(viewport.offsetTop)+"px");
 }
 function saveDraft(value){
  try{localStorage.setItem(DRAFT_KEY,value.slice(0,500));}catch{}
 }
 function setBusy(value){
  busy=value;build.disabled=value;$("ai-run-code").disabled=value;idea.disabled=value;
  document.querySelectorAll("[data-game-dimension],[data-ai-example]").forEach(b=>b.disabled=value);
  build.textContent=value?"Создаю и проверяю игру…":"Создать игру с ИИ";
 }
 function showTab(which){
  const isCode=which==="code";
  if(isCode&&playing)closeGame();
  $("ai-game-view").hidden=isCode;
  $("ai-code-view").hidden=!isCode;
  playTab.classList.toggle("active",!isCode);codeTab.classList.toggle("active",isCode);
  playTab.setAttribute("aria-selected",String(!isCode));codeTab.setAttribute("aria-selected",String(isCode));
 }
 function showReady(){
  setLoader(false);
  $("ai-placeholder").hidden=true;$("ai-result").hidden=false;
  $("ai-game-view").classList.remove("ai-enter");void $("ai-game-view").offsetWidth;$("ai-game-view").classList.add("ai-enter");
  $("ai-toolbar").hidden=false;ready=true;
  launch.hidden=false;updateControls();showTab("play");
  if(window.matchMedia("(max-width:900px)").matches)
   $("ai-result-card").scrollIntoView({behavior:"smooth",block:"start"});
 }
 async function compileGame(html,allowRepair=false,previousError=null,originalIdea=""){
  const response=await fetch("/api/game/preview",{
   method:"POST",headers:{"Content-Type":"application/json"},
   body:JSON.stringify({html}),signal:AbortSignal.timeout(18000)
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.ok||!data.url)throw Error(data.message||"Не получилось запустить код.");
  // Only the server-sanitized, expiring same-origin URL is loaded, and it is
  // rendered with a unique opaque origin thanks to iframe[sandbox=allow-scripts].
  if(!/^\/game\/preview\/[0-9a-f-]{36}$/.test(data.url))throw Error("Некорректный адрес предпросмотра.");
  if(typeof data.source==='string'){raw=data.source;code.value=raw;}
  testing=true;ready=false;previewUrl=data.url;previewCreatedAt=Date.now();runtimeQA=null;
  // Give the test document a real viewport even while the result is hidden.
  // Keep it inside the viewport behind the page so browsers do not throttle animation frames.
   // It is non-interactive, sandboxed, and destroyed before the public play button.
  const probe=document.createElement("iframe");
  probe.setAttribute("sandbox","allow-scripts");probe.setAttribute("aria-hidden","true");probe.setAttribute("referrerpolicy","no-referrer");probe.tabIndex=-1;
  probe.className="nx-game-probe";probe.style.width=Math.min(window.innerWidth-16,960)+"px";probe.style.height=Math.max(120,Math.min(window.innerHeight-160,700))+"px";
  document.body.append(probe);
  try{
   if(previousError)throw previousError;
   await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>finish(Object.assign(Error("Игра не завершила проверку запуска."),{runtime:true,detail:"Тайм-аут запуска; проверь цикл и инициализацию"})),22000);
    function finish(err){clearTimeout(timer);window.removeEventListener("message",check);err?reject(err):resolve();}
    function check(event){if(event.source!==probe.contentWindow||!event.data)return;
     if(event.data.type==="nexora-game-error"){const detail=String(event.data.message||"JavaScript").slice(0,170);finish(Object.assign(Error(/^(?:Script error\.?|Script error\. \(строка 0\))$/i.test(detail)?"Браузер остановил игровой скрипт; точная причина скрыта песочницей.":"Ошибка пробного запуска: "+detail),{runtime:true,detail}));}
     if(event.data.type==="nexora-game-ready"){runtimeQA=event.data.qa||null;finish();}
    }
    window.addEventListener("message",check);
    probe.src=data.url+"#nx-check"+(gameDimension==="3d"?"-3d":"")+(checkControls?"-controls":"")+(checkControls&&levelCount===10?"-campaign":"");
   });
   compiled=data.html||"";
  }catch(err){
   if(!allowRepair||!err.runtime)throw err;
   probe.remove();
   setStatus("ИИ исправляет ошибку пробного запуска…");
   $("nx-live-phase").textContent="Автоисправление ошибки выполнения";
   const repairResponse=await fetch("/api/game/repair",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:data.url.split("/").pop(),idea:originalIdea,dimension:gameDimension,checkControls,levelCount,error:err.detail}),signal:AbortSignal.timeout(95000)});
   const fixed=await repairResponse.json().catch(()=>({}));
   if(!repairResponse.ok||!fixed.ok||typeof fixed.html!=="string")throw err;
   raw=fixed.html;code.value=raw;currentReview={status:"needs_review",repaired:true,issues:["ИИ исправил ошибку выполнения; требуется повторная проверка механики."]};
   await compileGame(raw,false);
  }finally{testing=false;probe.remove();}
 }
 async function openGame(){
  if(!ready||!previewUrl||playing||busy)return;
  if(Date.now()-previewCreatedAt>25*60*1000){setBusy(true);try{await compileGame(raw,false);showReady();reportReview();}catch(e){fail(e.message);return;}finally{setBusy(false);}}
  if(!ready)return;
  showTab("play");player.classList.remove("ai-enter");playing=true;restoreOverflow=document.documentElement.style.overflow;restoreBodyOverflow=document.body.style.overflow;
  playerAnchor=document.createComment("NEXORA game player");player.before(playerAnchor);document.body.append(player);
  document.documentElement.style.overflow="hidden";document.body.style.overflow="hidden";player.classList.add("nx-game-playing");
  launch.hidden=true;close.hidden=false;frame.addEventListener("load",focusGame,{once:true});frame.src=previewUrl;
  fitPlayer();
  window.visualViewport?.addEventListener("resize",fitPlayer);
  window.visualViewport?.addEventListener("scroll",fitPlayer);
  close.focus({preventScroll:true});
 }
 function closeGame(){
  if(!playing)return;
  releaseDesktop();releasePad();playing=false;frame.src="about:blank";player.classList.remove("nx-game-playing");
  window.visualViewport?.removeEventListener("resize",fitPlayer);
  window.visualViewport?.removeEventListener("scroll",fitPlayer);
  player.style.removeProperty("--nx-player-height");
  player.style.removeProperty("--nx-player-top");
  if(playerAnchor?.isConnected){playerAnchor.replaceWith(player);playerAnchor=null;}
  document.documentElement.style.overflow=restoreOverflow;document.body.style.overflow=restoreBodyOverflow;close.hidden=true;launch.hidden=false;launch.focus({preventScroll:true});
 }
 launch.addEventListener("click",openGame);close.addEventListener("click",closeGame);
 const desktopKeys=new Map();
 const desktopDirection=e=>({KeyA:"left",KeyD:"right",KeyW:"up",KeyS:"down",ArrowLeft:"left",ArrowRight:"right",ArrowUp:"up",ArrowDown:"down",Space:"space"})[e.code];
 function releaseDesktop(){for(const dir of new Set(desktopKeys.values()))control(dir,"up","keyboard");desktopKeys.clear();}
 document.addEventListener("keydown",e=>{
  if(!playing||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==="Escape"){e.preventDefault();closeGame();return;}
  if(e.target?.closest?.("input,textarea,select,[contenteditable]"))return;
  if(e.code==="Space"&&e.target?.closest?.("button,a,[role=button]"))return;
  const dir=desktopDirection(e);if(!dir)return;
  e.preventDefault();const id=e.code;if(desktopKeys.has(id))return;
  if(![...desktopKeys.values()].includes(dir))control(dir,"down","keyboard");
  desktopKeys.set(id,dir);
 });
 document.addEventListener("keyup",e=>{
  const dir=desktopKeys.get(e.code);if(!dir)return;
  desktopKeys.delete(e.code);if(![...desktopKeys.values()].includes(dir))control(dir,"up","keyboard");
 });
 window.addEventListener("blur",releaseDesktop);
 document.addEventListener("visibilitychange",()=>{if(document.hidden)releaseDesktop()});
 window.addEventListener("message",e=>{if(playing&&e.source===frame.contentWindow&&e.data?.type==="nexora-game-exit")closeGame()});
 async function createGame(){
  if(busy)return;
  clearError();
  const saved=readPending();
  if(saved){idea.value=saved.description;selectDimension(saved.dimension);}
  const description=idea.value.trim();
  saveDraft(description);
  if(description.length<2){fail("Напишите название или короткое описание игры.");idea.focus();return;}
  if(description.length>500){fail("Описание не должно превышать 500 символов.");return;}
  const pending=saved||{id:newJobId(),description,dimension,createdAt:Date.now()};
  const stored=savePending(pending);
  let terminal=false;
  setBusy(true);setStatus(saved?"Восстанавливаю генерацию…":"ИИ создаёт "+(dimension==="3d"?"трёхмерный":"игровой")+" мир, код и управление…");
  if(playing)closeGame();selectedId=null;currentReview=null;renderDesign(null);raw="";compiled="";ready=false;previewUrl="";launch.hidden=true;resetLive();setLoader(true);
  $("ai-placeholder").hidden=false;
  $("ai-result").hidden=true;$("ai-toolbar").hidden=true;
  $("ai-placeholder-title").textContent="Создаю вашу игру…";
  $("ai-placeholder-description").textContent=stored?"Можно закрыть сайт: сервер продолжит генерацию, а при возвращении мы восстановим задание.":"Хранилище браузера недоступно: сервер продолжит работу, но восстановление после закрытия не гарантировано.";
  if(window.matchMedia("(max-width:900px)").matches)$("ai-result-card").scrollIntoView({behavior:window.matchMedia("(prefers-reduced-motion:reduce)").matches?"auto":"smooth",block:"start"});
  try{
   const startJob=()=>fetch("/api/game/code",{
    method:"POST",headers:{"Content-Type":"application/json","X-NEXORA-Async":"1"},
    body:JSON.stringify({idea:description,dimension:pending.dimension,requestId:pending.id}),keepalive:true,signal:AbortSignal.timeout(20000)
   });
   const pollJob=()=>fetch("/api/game/code",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({jobId:pending.id}),signal:AbortSignal.timeout(15000)
   });
   let response,data,needsStart=!saved,missing=0,unreachable=0;
   // If the tab is suspended, wall-clock time is not a generation timeout.
   // The server is authoritative; transient offline errors retain the same ID.
   while(true){
    if(Date.now()-pending.createdAt>=PENDING_TTL){terminal=true;throw Error("Срок хранения задания истёк. Создайте игру ещё раз.");}
    const starting=needsStart;
    try{
     response=await (starting?startJob():pollJob());
     data=await response.json().catch(()=>({}));
    }catch{
     setStatus("Связь с сервером прервана. Продолжу проверку после восстановления соединения…");
     needsStart=false;
     if(++unreachable>=8)throw Error('Не удаётся связаться с сервером. Задание сохранено: нажмите «Создать игру», чтобы восстановить его.');
     await new Promise(resolve=>setTimeout(resolve,4000));continue;
    }
    if(response.status===202&&data.pending){
     needsStart=false;missing=0;unreachable=0;
     if(data.jobId&&data.jobId!==pending.id){pending.id=data.jobId;savePending(pending);}
     showLive(data.progress);setStatus((data.progress?.phase? $("nx-live-phase").textContent : "ИИ продолжает генерацию")+". Сайт можно закрыть.");
    }else if(response.status===404&&data.error==="job_missing"){
     // Missing after a server restart or a start that never reached the server.
     // Retry with the original id; the live server deduplicates repeated starts.
     needsStart=false;
     if(++missing>=2){terminal=true;throw Error("Сервер не нашёл прежнее задание. Описание сохранено. Новый запуск возможен только по вашему нажатию.");}
     setStatus("Восстанавливаю задание на сервере…");
    }else if((response.status===429&&data.error==="rate_limited")||([502,503,504].includes(response.status)&&data.error!=="generation_unavailable")){
     if(data.error==="job_capacity"){terminal=true;throw Error(data.message);}
     if(++unreachable>=8)throw Error(data.message||"Сервер временно занят. Задание сохранено, попробуйте восстановить его.");
     setStatus("Сервер временно занят. Задание сохранено…");
     needsStart=starting;
     await new Promise(resolve=>setTimeout(resolve,7500));
    }else{
     terminal=true;break;
    }
    await new Promise(resolve=>setTimeout(resolve,2500));
   }
   if(!response.ok||!data.ok||typeof data.html!=="string")
    throw Error(data.message||"ИИ не смог написать игру. Попробуйте уточнить описание.");
   if(data.source!=="ai")throw Error("ИИ не создал код. Подмена вашего запроса готовым шаблоном отключена.");
   if(!["passed","needs_review"].includes(data.review?.status))throw Error("Проверка игры не завершена.");
   currentReview=data.review;renderDesign(data.design);gameDimension=data.dimension||pending.dimension;checkControls=data.checkControls===true;levelCount=data.levelCount===10?10:0;
   raw=data.html;code.value=raw;sourceKind=data.source;
   // Preserve the generated source even if the browser closes during WebGL QA.
   selectedId=pending.id;
   const draft={id:pending.id,title:data.title||description,idea:description,html:raw,dimension:gameDimension,design:currentDesign,checkControls,levelCount,review:{...currentReview,status:"needs_review",issues:[...(currentReview.issues||[]),"Пробный запуск в браузере ещё не завершён."]},createdAt:Date.now()};
   storeLibrary([draft,...readLibrary().filter(x=>x.id!==pending.id)]);renderLibrary();
   showLive({provider:data.provider,phase:"writing",source:raw,attempt:"final"});
   $("nx-live-phase").textContent="Код получен · проверка и запуск";
   const renderedDimension=data.dimension==="3d"?"3d":dimension;
   $("ai-placeholder-title").textContent="Код создан — собираю игру…";
   $("ai-placeholder-description").textContent="Проверяю HTML и подготавливаю безопасное игровое окно.";
   setStatus("Код готов. Подготавливаю "+(dimension==="3d"?"3D WebGL":"игру")+" для запуска…");
   $("ai-game-title").textContent=data.title||description;
   $("ai-source-label").textContent=data.review.status==="passed"?"ИИ проверил код":"Личный черновик";
   $("ai-source-label").classList.add("generated");
   $("ai-description").textContent="ИИ создал "+(renderedDimension==="3d"?"3D WebGL-игру":"игру")+" по вашему описанию."+(levelCount===10?" Кампания из 10 уровней.":"");
   setStatus("Проверяю начало игры, движение и видимость сцены…");
   $("nx-live-phase").textContent="Проверка игровых кадров и управления";
   const alternative=data.alternative;
   if(alternative&&typeof alternative.html==="string"&&alternative.html!==raw){
    const primary={html:raw,review:currentReview,design:currentDesign};
    try{await compileGame(raw,false);}
    catch(firstError){
     if(!firstError.runtime)throw firstError;
     setStatus("Первый вариант не запустился. Проверяю код второй модели…");
     raw=alternative.html;code.value=raw;renderDesign(alternative.design);currentReview=alternative.review||{status:"needs_review",issues:[]};
     showLive({provider:alternative.provider,phase:"writing",source:raw,attempt:"alternative"});
     try{await compileGame(raw,false);}
     catch(secondError){
      if(!secondError.runtime)throw secondError;
      raw=primary.html;code.value=raw;currentReview=primary.review;renderDesign(primary.design);
      await compileGame(raw,true,firstError,description);
     }
    }
   }else await compileGame(raw,true,null,description);
   showReady();
   reportReview();persistGame(description);
   setStatus(currentReview.status==="passed"?"Игра готова к запуску.":"Черновик сохранён. Можно проверить его лично.");
  }catch(e){
   $("ai-placeholder-title").textContent="Игра пока не создана";
   $("ai-placeholder-description").textContent="Ваш запрос сохранён. ИИ не создал игру — готовый шаблон вместо неё не подставляется.";
   setStatus("Не удалось подготовить игру.");
   fail(e.message||"Произошла ошибка при создании игры.");
   if(raw){$("ai-placeholder").hidden=true;$("ai-result").hidden=false;$("ai-toolbar").hidden=false;showTab("code");$("ai-review-report").textContent="Код доступен для исправления; запуск заблокирован.";}
  }finally{if(terminal)clearPending(pending.id);setBusy(false);setLoader(false);}
 }
 async function runEdited(){
  if(busy)return;
  clearError();
  const next=code.value.trim();
  if(next.length<300){fail("Вставьте полный HTML игры с JavaScript.");return;}
  setBusy(true);setStatus("Проверяю код и открываю игру…");
  try{
   if(playing)closeGame();compiled="";previewUrl="";ready=false;checkControls=false;levelCount=0;
   await compileGame(next);
   raw=next;sourceKind="edited";
   $("ai-source-label").textContent="Код изменён";$("ai-source-label").classList.remove("generated");
   $("ai-description").textContent="Игра перезапущена из отредактированного HTML-кода.";
   renderDesign(null);currentReview={status:"needs_review",issues:["Ручной код: ИИ-аудит не выполнялся."]};selectedId=null;showReady();reportReview();persistGame();setStatus("Изменения готовы к запуску.");
  }catch(e){fail(e.message||"Код не удалось запустить.");showTab("code");}
  finally{setBusy(false);}
 }
 function saveGame(){
  if(!ready||!compiled){fail("Сначала завершите пробный запуск игры.");return;}
  const file=new Blob([compiled],{type:"text/html;charset=utf-8"});
  const url=URL.createObjectURL(file),link=document.createElement("a");
  link.href=url;link.download="NEXORA-Game-"+(idea.value.trim().replace(/[^\p{L}\p{N}_-]/gu,"-").slice(0,40)||"my-game")+".html";
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),12000);
  setStatus("HTML-файл игры сохранён. Его можно открыть отдельно.");
 }
 function control(direction,action,source="pad"){
  if(!ready||!playing||!frame.contentWindow)return;
  if(!["left","right","up","down","space"].includes(direction))return;
  frame.contentWindow.postMessage({type:"nexora-game-control",direction,action,source},"*");
 }
 window.addEventListener("message",event=>{
  if(testing||!playing||event.source!==frame.contentWindow||!event.data||event.data.type!=="nexora-game-error")return;
  const message=String(event.data.message||"Ошибка игрового кода").slice(0,170);
  setStatus("Ошибка выполнения игры: "+message);
  closeGame();ready=false;compiled="";previewUrl="";launch.hidden=true;
  $("ai-review-report").textContent="Во время игры обнаружилась ошибка. Запуск остановлен.";
  fail("Обнаружена ошибка выполнения. Откройте вкладку «Код» или создайте заново: "+message);
 });
 const padPointers=new Map();
 function stopPointer(id){
  const dir=padPointers.get(id);if(!dir)return;
  padPointers.delete(id);
  if(![...padPointers.values()].includes(dir))control(dir,"up");
 }
 function releasePad(){for(const id of padPointers.keys())stopPointer(id);}
 document.addEventListener("visibilitychange",()=>{if(document.hidden)releasePad();});
 for(const button of padButtons){
  const dir=button.dataset.gameArrow;
  button.addEventListener("pointerdown",e=>{
   if(e.button!==0)return;
   e.preventDefault();button.setPointerCapture?.(e.pointerId);
   if(![...padPointers.values()].includes(dir))control(dir,"down");
   padPointers.set(e.pointerId,dir);
  });
  for(const event of ["pointerup","pointercancel","lostpointercapture"])
   button.addEventListener(event,e=>stopPointer(e.pointerId));
  button.addEventListener("click",e=>{if(e.detail===0)control(dir,"tap")});
 }
 document.querySelectorAll("[data-game-dimension]").forEach(b=>
  b.addEventListener("click",()=>selectDimension(b.dataset.gameDimension)));
 document.querySelectorAll("[data-ai-example]").forEach(b=>b.addEventListener("click",()=>{
  if(busy)return;
  if(b.dataset.aiDimension)selectDimension(b.dataset.aiDimension);
  idea.value=b.dataset.aiExample||"";
  saveDraft(idea.value);
  setStatus("Описание заполнено. Его можно отредактировать перед генерацией.");
  idea.focus();
 }));
 idea.addEventListener("input",()=>saveDraft(idea.value));
 try{
  const draft=localStorage.getItem(DRAFT_KEY);
  if(draft)idea.value=draft.slice(0,500);
  selectDimension(localStorage.getItem(MODE_KEY)||"auto");
 }catch{selectDimension("auto");}
 build.addEventListener("click",createGame);
 window.addEventListener("pageshow",()=>{if(!busy&&readPending())void createGame();});
 window.addEventListener("storage",e=>{if(e.key===PENDING_KEY&&!busy&&readPending())void createGame();});
 playTab.addEventListener("click",()=>{showTab("play");openGame();});
 codeTab.addEventListener("click",()=>showTab("code"));
 $("ai-run-code").addEventListener("click",runEdited);
 $("ai-download").addEventListener("click",saveGame);
 function restartGame(){
  if(ready&&playing&&previewUrl){
   if(Date.now()-previewCreatedAt>25*60*1000){closeGame();void openGame();return;}
   releaseDesktop();releasePad();
   frame.addEventListener("load",focusGame,{once:true});frame.src=previewUrl;
  }else void openGame();
 }
 $("ai-restart").addEventListener("click",restartGame);
 $("ai-restart-playing").addEventListener("click",restartGame);
 $("ai-classic-toggle").addEventListener("click",()=>{
  if(playing)closeGame();$("ai-workspace").hidden=true;$("classic-workspace").hidden=false;
  $("ai-hero-label").textContent="Классические мини-игры";window.scrollTo({top:0,behavior:"smooth"});
 });
 $("ai-return").addEventListener("click",()=>{
  $("ai-workspace").hidden=false;$("classic-workspace").hidden=true;
  $("ai-hero-label").textContent="Опишите игру — получите готовый код";window.scrollTo({top:0,behavior:"smooth"});
 });
 // When switching away, keep iframe sandboxed. Reopening creates a fresh
 // game document and resets gameplay, matching the Replay button behavior.
 showTab("play");
 if(readPending())void createGame();
})();
