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
// Safari versions without AbortSignal.timeout still need bounded requests.
async function projectFetchJson(url,options,timeoutMs,fallback=null){
  const controller=new AbortController();
  let timedOut=false;
  const timer=setTimeout(()=>{timedOut=true;controller.abort();},timeoutMs);
  try{
    const response=await fetch(url,{...options,signal:controller.signal});
    const data=await response.json().catch(error=>{if(timedOut)throw error;return fallback;});
    if(timedOut)throw new Error("Request timed out");
    return {response,data};
  }catch(error){
    if(timedOut){const timeoutError=new Error("Сервер долго отвечает. Попробуйте ещё раз.");timeoutError.name="TimeoutError";throw timeoutError;}
    throw error;
  }finally{clearTimeout(timer);}
}

let projectData=null;
let progressTimer=null;
let progressStarted=0;

let chatMode="general";
function openMathHelper(){
  chatMode="math";
  const title=document.querySelector("#chatTool h2");
  const description=document.querySelector("#chatTool .modal-content>p");
  const field=document.getElementById("chatQuestion");
  if(title)title.textContent="∑ Решить задачу по математике";
  if(description)description.textContent="Вставь условие задачи. Я оформлю решение по шагам: дано, найти, решение и ответ.";
  if(field)field.placeholder="Вставь сюда полное условие задачи...";
  const output=document.getElementById("chatAnswer");if(output){output.style.display="none";output.textContent="";}
  openModal("chatTool");
}
function openStudyHelper(){
  chatMode="study";
  const title=document.querySelector("#chatTool h2");
  const description=document.querySelector("#chatTool .modal-content>p");
  const field=document.getElementById("chatQuestion");
  if(title)title.textContent="📚 Помощь с уроками";
  if(description)description.textContent="Напиши тему или вопрос. Объясню простыми словами и помогу разобраться.";
  if(field)field.placeholder="Например: объясни теорему Пифагора...";
  const output=document.getElementById("chatAnswer");if(output){output.style.display="none";output.textContent="";}
  openModal("chatTool");
}
function go(id){document.getElementById(id)?.scrollIntoView({behavior:"smooth",block:"start"});}
function openModal(id){document.getElementById(id).style.display="flex";document.body.style.overflow="hidden";}
function closeModal(id){document.getElementById(id).style.display="none";if(![...document.querySelectorAll(".modal")].some(x=>x.style.display==="flex"))document.body.style.overflow="";}
document.querySelectorAll(".modal").forEach(m=>m.addEventListener("click",e=>{if(e.target===m)closeModal(m.id)}));

function val(id){return String(document.getElementById(id)?.value||"").trim();}
function esc(s){return String(s||"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[m]));}

function saveProjectState(){
  if(!projectData)return;
  try{
    const state={...projectData};
    // Файлы могут быть большими — сохраняем их отдельно в IndexedDB.
    const withoutFiles={...state};delete withoutFiles.files;
    sessionStorage.setItem("vseProektyProject",JSON.stringify(withoutFiles));
    if(state.files) saveFilesToIDB(state.files);
  }catch(e){console.warn("Не удалось сохранить проект",e);}
}

function restoreProjectState(){
  try{
    const raw=sessionStorage.getItem("vseProektyProject");
    if(!raw)return;
    projectData=JSON.parse(raw);
    if(!projectData.bundleLocked)restoreFilesFromIDB().then(files=>{
      if(files&&!projectData.bundleLocked){projectData.files=files;showRestoredProject();}
    });
    showRestoredProject();
  }catch(e){console.warn("Не удалось восстановить проект",e);}
}

function openProjectDB(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open("vseProektyDB",1);
    req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains("files"))req.result.createObjectStore("files");};
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}

async function saveFilesToIDB(files){
  try{
    const db=await openProjectDB();
    const tx=db.transaction("files","readwrite");
    tx.objectStore("files").put(files,"latest");
    tx.oncomplete=()=>db.close();
  }catch(e){console.warn("IndexedDB unavailable",e);}
}

async function restoreFilesFromIDB(){
  try{
    const db=await openProjectDB();
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction("files","readonly");
      const req=tx.objectStore("files").get("latest");
      req.onsuccess=()=>{db.close();resolve(req.result||null);};
      req.onerror=()=>{db.close();reject(req.error);};
    });
  }catch(e){return null;}
}

function projectCompletionStatus(project,notice){
  const issues=[project.ai?.presentationWarning];
  if(project.fileErrors?.length)issues.push("Не удалось подготовить: "+project.fileErrors.map(x=>x.name).join(", "));
  return issues.filter(Boolean).join(" ")||notice||"✅ Проект готов!";
}

function showRestoredProject(){
  if(!projectData?.ai)return;
  const result=document.getElementById("projectResult");
  document.getElementById("progressBox").style.display="block";
  document.getElementById("progressBar").style.width="100%";
  setThinkingState("Готово",true);
  document.getElementById("status").textContent=projectCompletionStatus(projectData);
  document.getElementById("readyTopic").textContent="«"+projectData.topic+"»";
  document.getElementById("resultName").textContent=([projectData.firstName,projectData.lastName].filter(Boolean).join(" ")||"Не указано");
  document.getElementById("resultClass").textContent=projectData.className||"Не указан";
  document.getElementById("resultSchool").textContent=projectData.school||"Не указана";
  document.getElementById("resultSlides").textContent=projectData.slides+" слайдов";
  result.style.display="block";
  renderBundleAccess();
}

function setThinkingState(label="Размышление",done=false){
  const motion=document.getElementById("nx-project-motion");if(motion)motion.hidden=done;
  const indicator=document.getElementById("thinkingIndicator");
  const text=document.getElementById("thinkingLabel");
  if(text)text.textContent=label;
  if(indicator)indicator.classList.toggle("done",done);
}
function setGenerationProgress(progress,message){
  const bar=document.getElementById("progressBar");
  const status=document.getElementById("status");
  const value=Math.max(3,Math.min(100,Number(progress)||3));
  if(bar)bar.style.width=value+"%";
  setThinkingState("Размышление",false);
  if(status&&message)status.textContent=message;
}
function animateProgress(){
  setGenerationProgress(3,"🔎 Проверяем тему и параметры проекта...");
}

function stopProgress(){
  if(progressTimer){cancelAnimationFrame(progressTimer);progressTimer=null;}
}

async function askChatGPT(){
  const rawQuestion=val("chatQuestion");const out=document.getElementById("chatAnswer");const btn=document.getElementById("chatSend");
  if(!rawQuestion){out.style.display="block";out.textContent="Сначала напиши вопрос.";return;}
  const question=chatMode==="math"
    ? "Ты — внимательный учитель математики. Реши задачу по данному условию. Обязательно оформи ответ на русском языке по структуре: «Дано», «Найти», «Решение» с понятными пошаговыми вычислениями и формулами, затем «Ответ». Не придумывай отсутствующие данные. Если условие неполное или неоднозначное, сначала укажи, чего не хватает. Условие задачи: "+rawQuestion
    : chatMode==="study" ? "Помоги школьнику разобраться в теме. Объясняй простым и точным языком, по шагам, с коротким примером. Вопрос: "+rawQuestion : rawQuestion;
  btn.disabled=true;btn.textContent="Думаю...";out.style.display="block";out.textContent="Готовлю ответ...";
  try{const r=await fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({question})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Не удалось получить ответ.");out.textContent=d.answer||"Ответ не получен.";}catch(e){out.textContent="Ошибка: "+e.message;}finally{btn.disabled=false;btn.textContent="Отправить вопрос";}
}
async function generatePicture(){
  const prompt=val("imagePrompt");const out=document.getElementById("imageAnswer");const btn=document.getElementById("imageSend");
  if(!prompt){out.style.display="block";out.textContent="Сначала опиши картинку.";return;}
  btn.disabled=true;btn.textContent="Создаю изображение...";out.style.display="block";out.textContent="Генерирую картинку. Это может занять до минуты...";
  try{const r=await fetch("/api/generate-image",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Не удалось создать изображение.");out.textContent="Готово!";if(d.image){const img=document.createElement("img");img.alt="Созданное изображение";img.src="data:"+(d.mime||"image/png")+";base64,"+d.image;out.appendChild(img);const a=document.createElement("a");a.href=img.src;a.download=(d.mime==="image/svg+xml"?"Моя_картинка.svg":"Моя_картинка.png");a.textContent="Скачать изображение";a.style.display="inline-block";a.style.marginTop="12px";a.style.fontWeight="800";a.style.color="#123a80";out.appendChild(a);}}catch(e){out.textContent="Ошибка: "+e.message;}finally{btn.disabled=false;btn.textContent="Создать изображение";}
}

// Polling GET requests are safe to retry; never silently repeat a paid POST.
let activeProjectPoll=null;
async function pollProjectStatus(jobId){
  let lastError;
  for(let attempt=0;attempt<4;attempt++){
    try{
      const {response,data:state}=await projectFetchJson("/api/generation-jobs/"+encodeURIComponent(jobId),{cache:"no-store"},20000);
      if(response.ok&&state&&["running","completed","failed","interrupted"].includes(state.status))return state;
      if([401,403,404].includes(response.status))throw Object.assign(new Error(state?.error||"Задача больше недоступна."),{terminal:true});
      throw new Error(state?.error||"Сервер временно недоступен. Повторяем проверку.");
    }catch(error){
      if(error.terminal)throw error;
      lastError=error;
      if(attempt<3)await new Promise(resolve=>setTimeout(resolve,2000*(attempt+1)));
    }
  }
  throw new Error(lastError?.message||"Связь с сервером потеряна. Обновите страницу для восстановления.");
}
function renderProjectOutline(project){
  const panel=document.getElementById("project-outline");
  const list=document.getElementById("project-outline-slides");
  if(!panel||!list)return;
  const titles=Array.isArray(project?.slides)
    ? project.slides.map(slide=>typeof slide?.title==="string"?slide.title.trim():"").filter(Boolean).slice(0,100)
    : [];
  if(list.children.length===titles.length&&titles.every((title,index)=>list.children[index].textContent===title))return;
  list.replaceChildren(...titles.map(title=>{
    const item=document.createElement("li");item.textContent=title;return item;
  }));
  panel.hidden=!titles.length;
}
async function suggestProjectTopics(){
  const button=document.getElementById("suggestTopicsButton");
  const topicInput=document.getElementById("topic");
  const status=document.getElementById("topicAIStatus");
  if(!button||!topicInput||!status)return;
  button.disabled=true;button.textContent="⏳ Генерирую…";
  status.textContent="Искусственный интеллект подбирает тему проекта…";
  const previousTopic=topicInput.value;topicInput.placeholder="Подбираю тему…";
  try{
    const {response,data}=await projectFetchJson("/api/suggest-topics",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({interests:previousTopic.trim().slice(0,300)})},45000,{});
    if(!response.ok)throw new Error(data.error||"Не удалось сгенерировать тему.");
    const generated=String(data.topic||"").trim();
    if(!generated)throw new Error("ИИ не вернул тему проекта.");
    topicInput.placeholder="";
    topicInput.value=generated;topicInput.dispatchEvent(new Event("input",{bubbles:true}));
    status.textContent=data.method?"Как исследовать: "+data.method:"Тема готова. Её можно изменить вручную.";
    topicInput.focus();
  }catch(error){
    topicInput.placeholder="Например: Снижение расхода электроэнергии";
    topicInput.value=previousTopic;status.textContent="❌ "+(error.name==="TimeoutError"?"ИИ не успел ответить. Попробуй ещё раз.":(error.message||"Ошибка генерации темы."));
  }finally{button.disabled=false;button.textContent="✨ Сгенерировать с ИИ";}
}

async function createProject(){
if(activeProjectPoll)return;
try{if(JSON.parse(localStorage.getItem("vseProektyActiveJob")||"null")?.jobId){void resumeBackgroundJob();return;}}catch{}
stopProgress();
renderProjectOutline(null);
const topic=val("topic");
if(!topic){alert("Введите тему проекта.");document.getElementById("topic").focus();return;}

projectData={
 firstName:val("firstName"),lastName:val("lastName"),className:val("className"),
 school:val("school"),topic,slides:Math.max(7,Math.min(100,Math.floor(Number(val("slides"))||12))),
 productType:val("productType"),requirements:val("requirements"),ai:null,files:null,fileErrors:[]
};

const box=document.getElementById("progressBox"),bar=document.getElementById("progressBar"),status=document.getElementById("status"),result=document.getElementById("projectResult"),btn=document.getElementById("createButton");
box.style.display="block";result.style.display="none";btn.disabled=true;btn.textContent="⏳ Создаём проект...";
bar.style.width="3%";setThinkingState("Размышление",false);status.textContent="🔎 Анализируем тему и готовим проект...";
animateProgress();

try{
  const payload={
    firstName:projectData.firstName,lastName:projectData.lastName,className:projectData.className,
    school:projectData.school,topic:projectData.topic,slidesCount:projectData.slides,
    productType:projectData.productType,extraRequirements:projectData.requirements
  };
  const requestId=crypto.randomUUID();payload.requestId=requestId;activeProjectPoll=requestId;
  try{localStorage.setItem("vseProektyActiveJob",JSON.stringify({jobId:requestId,project:{...projectData},startedAt:Date.now()}));}catch{}
  const startResponse=await fetch("/api/generate-project/start",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),keepalive:true});
  const started=await startResponse.json().catch(()=>({}));
  if(!startResponse.ok||!started.jobId){if(startResponse.status>=400&&startResponse.status<500)try{localStorage.removeItem("vseProektyActiveJob");}catch{}throw new Error(started.error||"Не удалось запустить фоновую генерацию.");}
  activeProjectPoll=started.jobId;
  try{localStorage.setItem("vseProektyActiveJob",JSON.stringify({jobId:started.jobId,project:{...projectData},startedAt:Date.now()}));}catch{}
  let data=null;
  while(true){
    await new Promise(resolve=>setTimeout(resolve,2200));
    const state=await pollProjectStatus(started.jobId);
    if(state.checkpoint?.project)renderProjectOutline(state.checkpoint.project);
    if(state.status==="completed"){data=state.result;break;}
    if(["failed","interrupted"].includes(state.status)){localStorage.removeItem("vseProektyActiveJob");throw new Error(state.error||"Фоновая генерация завершилась ошибкой.");}
    setGenerationProgress(state.progress||3,state.message||"⚙️ Сервер продолжает собирать проект. Можно свернуть сайт — задача останется на сервере.");
  }
  localStorage.removeItem("vseProektyActiveJob");
  if(!data.project) throw new Error("ИИ не вернул проект.");

  applyBundleResult(data,started.jobId);
  renderProjectOutline(data.locked?null:data.project);
  stopProgress();
  bar.style.transition="width .7s ease";bar.style.width="100%";setThinkingState("Готово",true);status.textContent=projectCompletionStatus(projectData,data.notice);
  document.getElementById("readyTopic").textContent="«"+projectData.topic+"»";
  document.getElementById("resultName").textContent=([projectData.firstName,projectData.lastName].filter(Boolean).join(" ")||"Не указано");
  document.getElementById("resultClass").textContent=projectData.className||"Не указан";
  document.getElementById("resultSchool").textContent=projectData.school||"Не указана";
  document.getElementById("resultSlides").textContent=projectData.slides+" слайдов";
  result.style.display="block";renderBundleAccess();btn.disabled=false;btn.textContent="🔄 СОЗДАТЬ ЕЩЁ РАЗ";
  result.scrollIntoView({behavior:"smooth",block:"nearest"});
  if(projectData.bundleLocked&&projectData.bundleMissing==null)void unlockCurrentBundle();
}catch(error){
  if(error.terminal)try{localStorage.removeItem("vseProektyActiveJob");}catch{}
  stopProgress();
  bar.style.width="0%";setThinkingState("Ошибка",true);status.textContent="❌ Не удалось создать проект";
  btn.disabled=false;btn.textContent="✨ СОЗДАТЬ ПРОЕКТ";
  alert(error.message||"Ошибка при создании проекта.");
}finally{activeProjectPoll=null;}
}

function applyBundleResult(data,id){
 projectData=projectData||{};
 projectData.ai=data.project;
 projectData.topic=projectData.topic||data.project?.title||'Проект';
 projectData.slides=data.project?.slideCount||projectData.slides;
 projectData.bundleJobId=id;
 projectData.bundleLocked=data.locked===true;
 projectData.bundleMissing=data.missing;
 projectData.bundlePreviews=data.previews||[];
 projectData.files=projectData.bundleLocked?[]:(data.files||[]);
 projectData.fileErrors=data.fileErrors||[];
 try{if(projectData.bundleLocked)localStorage.setItem("vseProektyLockedJob",id);else if(localStorage.getItem("vseProektyLockedJob")===id)localStorage.removeItem("vseProektyLockedJob");}catch{}
 saveProjectState();
}
function renderBundleAccess(){
 const locked=projectData?.bundleLocked===true;
 const panel=document.getElementById("bundleUnlockPanel");
 if(panel)panel.hidden=!locked;
 const message=document.getElementById("bundleUnlockMessage");
 if(message&&locked)message.textContent="Полный комплект стоит 9 генераций. "+(Number.isInteger(projectData.bundleMissing)&&projectData.bundleMissing>0?"Не хватает: "+projectData.bundleMissing+". ":"")+"После пополнения откройте этот комплект. Повторно создавать проект не нужно.";
 const edit=document.querySelector(".edit-project");if(edit)edit.hidden=locked;
 const rows=document.querySelectorAll("#projectResult .files .file");
 rows.forEach(row=>{
  const button=row.querySelector("button");
  const name=row.querySelector("b")?.textContent||"";
  const preview=projectData?.bundlePreviews?.find(f=>name.includes(f.name));
  let img=row.querySelector(".bundle-preview");
  if(locked&&preview){if(!img){img=document.createElement("img");img.className="bundle-preview";img.alt="Размытый эскиз файла";img.style.cssText="width:76px;height:58px;object-fit:contain;flex-shrink:0;border-radius:8px";row.prepend(img);}img.src="data:image/png;base64,"+preview.base64;}else if(img)img.remove();
  if(button){button.disabled=locked;button.textContent=locked?"🔒 Закрыто":"Скачать";}
 });
 const all=document.querySelector("#projectResult .files .download");if(all)all.disabled=locked;
 if(locked)renderProjectOutline(null);
}
let bundleChecking=false;
async function unlockCurrentBundle(){
 if(bundleChecking||!projectData?.bundleLocked||!projectData.bundleJobId)return;
 bundleChecking=true;
 const id=projectData.bundleJobId,button=document.getElementById("bundleUnlockButton"),message=document.getElementById("bundleUnlockMessage");
 if(button)button.disabled=true;
 try{
  const {response,data}=await projectFetchJson("/api/generation-jobs/"+encodeURIComponent(id),{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"},45000);
  if(!response.ok||!data?.result)throw new Error(data?.error||"Не удалось проверить баланс.");
  if(projectData?.bundleJobId!==id)return;
  applyBundleResult(data.result,id);showRestoredProject();
 }catch(e){if(message)message.textContent=e.message;}finally{bundleChecking=false;if(button)button.disabled=false;}
}
async function restoreLockedBundle(){
 if(activeProjectPoll||bundleChecking)return;
 let id;try{id=new URLSearchParams(location.search).get("job")||localStorage.getItem("vseProektyLockedJob");}catch{}
 if(!id||!/^[-a-f0-9]{36}$/i.test(id))return;
 try{const state=await pollProjectStatus(id);if(state.status!=="completed"||!state.result)return;
  if(projectData?.bundleJobId!==id)projectData={};
  applyBundleResult(state.result,id);showRestoredProject();
  if(state.result.locked)await unlockCurrentBundle();
 }catch(e){if(e.terminal&&e.message.includes("найден"))try{localStorage.removeItem("vseProektyLockedJob");}catch{}}
}
async function editProject(){
 const instruction=document.getElementById("editInstruction").value.trim(),status=document.getElementById("editStatus"),button=document.getElementById("editProjectButton");
 if(activeProjectPoll||!instruction||!projectData?.bundleJobId||projectData.bundleLocked){status.textContent="Откройте исходный комплект и введите изменения.";return;}
 if(!confirm("Пересоздание полного комплекта стоит 9 генераций. Продолжить?"))return;
 button.disabled=true;const requestId=crypto.randomUUID();activeProjectPoll=requestId;
 try{
  const {response,data}=await projectFetchJson("/api/edit-project",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({sourceJobId:projectData.bundleJobId,instruction,requestId})},45000);
  if(!response.ok||!data.jobId)throw new Error(data.error||"Не удалось запустить изменение.");
  try{localStorage.setItem("vseProektyActiveJob",JSON.stringify({jobId:data.jobId,project:{topic:projectData.topic},startedAt:Date.now()}));}catch{}
  while(true){
   await new Promise(resolve=>setTimeout(resolve,2500));
   const state=await pollProjectStatus(data.jobId);
   if(state.status==="completed"){applyBundleResult(state.result,data.jobId);localStorage.removeItem("vseProektyActiveJob");showRestoredProject();status.textContent="Комплект обновлён.";break;}
   if(["failed","interrupted"].includes(state.status)){localStorage.removeItem("vseProektyActiveJob");throw new Error(state.error||"Не удалось изменить проект.");}
   status.textContent=state.message||"Пересоздаём комплект...";
  }
 }catch(e){status.textContent="Ошибка: "+e.message;}finally{activeProjectPoll=null;button.disabled=false;}
}

function base64ToBlob(base64,mime){
  const binary=atob(base64);const bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  return new Blob([bytes],{type:mime});
}
function downloadBlob(blob,name){
  const url=URL.createObjectURL(blob);const a=document.createElement("a");
  a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),3000);
}
function resolveDownloadFile(files, requestedName){
  if(!files) return null;

  // Поддерживаем как новую структуру (массив {name, mime, base64}),
  // так и старую структуру объекта из предыдущих версий сайта.
  if(!Array.isArray(files) && files[requestedName]?.base64){
    return {name: requestedName, ...files[requestedName]};
  }

  const list = Array.isArray(files)
    ? files.filter(Boolean)
    : Object.entries(files).map(([key, file]) => file && typeof file === "object"
        ? ({...file, name: file.name || key})
        : null).filter(Boolean);

  const exact = list.find(file => (file.name || file.filename) === requestedName && file.base64);
  if(exact) return exact;

  const extension = requestedName.split(".").pop().toLowerCase();
  const byExtension = list.filter(file => String(file.name || file.filename || "").toLowerCase().endsWith("." + extension) && file.base64);
  if(!byExtension.length) return null;

  // Совместимость со старым сервером, который называл файлы по теме проекта.
  if(extension === "pdf" && requestedName === "Презентация_проекта.pdf"){
    const presentationPdf = byExtension.find(file => /презентац/i.test(file.name || file.filename || ""));
    return presentationPdf || null;
  }
  if(extension === "pdf" && requestedName === "Проект_текст.pdf"){
    const textPdf = byExtension.find(file => !/презентац/i.test(file.name || file.filename || ""));
    return textPdf || byExtension[0];
  }
  return byExtension[0];
}

async function downloadFile(name){
  try{
    // Восстанавливаем состояние синхронно из sessionStorage, если страница была
    // открыта кнопкой «Назад» или браузер восстановил её из памяти.
    if(!projectData){
      const saved = sessionStorage.getItem("vseProektyProject");
      if(saved) projectData = JSON.parse(saved);
    }

    if(!projectData?.ai){
      alert("Сначала создай проект, затем скачивай готовые файлы.");
      return;
    }

    if(projectData.bundleLocked){document.getElementById('bundleUnlockPanel')?.scrollIntoView({behavior:'smooth'});return;}
    if(!projectData.files){
      const files = await restoreFilesFromIDB();
      if(files) projectData.files = files;
    }

    const file = resolveDownloadFile(projectData.files, name);
    if(!file?.base64){
      const failed = (projectData.fileErrors || []).find(item => item.name === name);
      const reason = failed?.message ? "\nПричина: " + failed.message : "";
      alert("Файл «" + name + "» не был создан." + reason);
      return;
    }

    downloadBlob(base64ToBlob(file.base64, file.mime || "application/octet-stream"), name);
  }catch(error){
    console.error("Ошибка скачивания файла:", error);
    alert("Не удалось скачать файл. Попробуй создать проект ещё раз.");
  }
}
function downloadAll(){downloadFile("Весь_проект.zip");}

async function resumeBackgroundJob(){
  let saved;try{saved=JSON.parse(localStorage.getItem("vseProektyActiveJob")||"null");}catch{}
  if(!saved?.jobId||activeProjectPoll)return;
  activeProjectPoll=saved.jobId;
  const createButton=document.getElementById("createButton");createButton.disabled=true;
  const status=document.getElementById("status"),box=document.getElementById("progressBox"),bar=document.getElementById("progressBar");
  box.style.display="block";setGenerationProgress(3,"⚙️ Проверяем фоновую задачу...");
  try{while(true){
    const state=await pollProjectStatus(saved.jobId);
    if(state.checkpoint?.project)renderProjectOutline(state.checkpoint.project);
    setGenerationProgress(state.progress||3,state.message||"⚙️ Проект создаётся на сервере...");
    if(state.status==="completed"){const data=state.result;renderProjectOutline(data.locked?null:data.project);projectData={...saved.project};applyBundleResult(data,saved.jobId);localStorage.removeItem("vseProektyActiveJob");showRestoredProject();if(projectData.bundleLocked&&projectData.bundleMissing==null)void unlockCurrentBundle();return;}
    if(["failed","interrupted"].includes(state.status)){localStorage.removeItem("vseProektyActiveJob");throw new Error(state.error||"Не удалось создать проект.");}
    status.textContent="⚙️ Проект создаётся на сервере — можно пока пользоваться телефоном.";await new Promise(resolve=>setTimeout(resolve,2500));
  }}catch(e){if(e.terminal)try{localStorage.removeItem("vseProektyActiveJob");}catch{}status.textContent="⚠️ "+e.message;}finally{activeProjectPoll=null;createButton.disabled=false;}
}

window.addEventListener("pageshow",()=>{restoreProjectState();resumeBackgroundJob();void restoreLockedBundle();});
window.addEventListener("focus",()=>{void restoreLockedBundle();});
document.addEventListener("visibilitychange",()=>{if(!document.hidden)void restoreLockedBundle();});
window.addEventListener("popstate",()=>{restoreProjectState();resumeBackgroundJob();});
window.addEventListener("online",()=>{resumeBackgroundJob();});

document.addEventListener("DOMContentLoaded",()=>{
 document.getElementById("bundleUnlockButton")?.addEventListener("click",unlockCurrentBundle);
 void restoreLockedBundle();
 document.querySelectorAll("input,textarea,select").forEach(el=>{
  el.disabled=false;el.readOnly=false;el.style.color="#17231d";el.style.webkitTextFillColor="#17231d";
 });
 restoreProjectState();
 if(location.hash!=="#example=slides")return;
 const topic=document.getElementById("topic");
 if(!topic||topic.value.trim())return;
 topic.value="Солнечная система: планеты, их отличия и интересные факты";
 document.getElementById("slides").value="8";
 topic.dispatchEvent(new Event("input",{bubbles:true}));
 document.getElementById("generator")?.scrollIntoView({block:"start"});
});
