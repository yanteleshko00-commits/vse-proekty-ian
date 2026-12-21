(()=>{'use strict';
 const root=document.documentElement,mode=window.matchMedia('(display-mode: standalone)'),reduce=window.matchMedia('(prefers-reduced-motion: reduce)');
 const systemTheme=window.matchMedia('(prefers-color-scheme: dark)');
 const installed=()=>window.top===window&&(mode.matches||navigator.standalone===true);
 function syncTheme(){if(installed()){let chosen;try{chosen=localStorage.getItem('nexora-theme');}catch{}const theme=chosen==='dark'||chosen==='light'?chosen:(systemTheme.matches?'dark':'light');root.dataset.theme=theme;root.style.colorScheme=theme;const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=theme==='dark'?'#151425':'#f8f7fc';}}
 syncTheme();
 function boot(){
 // OS overlays can interrupt touch sequences without sending a matching pointerup.
 // Never let an interrupted gesture activate a navigation link on resume.
 let blockedUntil=0,activePointer=null;
 const interruptLinks=()=>{blockedUntil=performance.now()+800;activePointer=null;};
 document.addEventListener('pointerdown',e=>{if(e.isPrimary&&document.visibilityState==='visible'){activePointer=e.pointerId;blockedUntil=0;}},true);
 document.addEventListener('pointerup',e=>{if(e.pointerId===activePointer)activePointer=null;},true);
 document.addEventListener('pointercancel',e=>{if(e.pointerId===activePointer)interruptLinks();},true);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)interruptLinks();});
 window.addEventListener('blur',interruptLinks);
 window.addEventListener('pagehide',interruptLinks);
 document.addEventListener('click',e=>{if(e.detail!==0&&performance.now()<blockedUntil&&e.target.closest?.('a[href]')){e.preventDefault();e.stopImmediatePropagation();}},true);
 const orbit=document.querySelector('.nx-ecosystem[data-orbit]');
 if(orbit){
  const button=orbit.querySelector('.nx-orbit-pause');let manuallyPaused=false,inView=true,systemPaused=document.hidden;
  function orbitState(){orbit.toggleAttribute('data-orbit-paused',manuallyPaused||systemPaused||!inView||reduce.matches);}
  if(button)button.addEventListener('click',()=>{manuallyPaused=!manuallyPaused;button.setAttribute('aria-pressed',String(manuallyPaused));button.textContent=manuallyPaused?'Продолжить':'Пауза';orbitState();});
  if('IntersectionObserver' in window)new IntersectionObserver(items=>{inView=items[0].isIntersecting;orbitState();},{threshold:.05}).observe(orbit);
  document.addEventListener('visibilitychange',()=>{systemPaused=document.hidden;orbitState();});
  window.addEventListener('blur',()=>{systemPaused=true;orbitState();});
  window.addEventListener('focus',()=>{systemPaused=document.hidden;orbitState();});
  window.addEventListener('pageshow',()=>{systemPaused=document.hidden;orbitState();});
  if(reduce.addEventListener)reduce.addEventListener('change',orbitState);else if(reduce.addListener)reduce.addListener(orbitState);
  orbitState();
 }
 const dock=document.querySelector('.nx-pwa-dock');
 if(!dock)return;
 const links=[...dock.querySelectorAll('a[data-tool]')],current=links.find(a=>a.hasAttribute('aria-current'))||links[3];
 let selected=current,gesture=null,navigating=false,suppressClickUntil=0,ready=false,animationFrame=0,dragFrame=0,pendingDrag=null,navTimer=0,tapTarget=null,tapTime=0;
 const status=document.createElement('div');status.className='nx-dock-status';status.setAttribute('role','status');status.hidden=true;dock.before(status);
 function cancelDragFrame(){cancelAnimationFrame(dragFrame);dragFrame=0;pendingDrag=null;}
 function flushDrag(){dragFrame=0;const p=pendingDrag;pendingDrag=null;if(!gesture||!p)return;const target=closest(p.x);if(target){for(const a of links)a.toggleAttribute('data-pressed',a===target);move(target,{stretch:p.stretch,scale:1.02,dragX:p.x,dragY:p.y});}}
 function queueDrag(p){pendingDrag=p;if(!dragFrame)dragFrame=requestAnimationFrame(flushDrag);}
 const set=(name,value)=>dock.style.setProperty('--nx-pill-'+name,value);
 function move(target,{stretch=1,scale=1,dragX=null,dragY=null}={}){
  if(!target||!installed())return;
  selected=target;
  for(const a of links)a.toggleAttribute('data-preview',a===target);
  const bounds=dock.getBoundingClientRect();
  const center=dragX===null?target.offsetLeft+target.offsetWidth/2:dragX-bounds.left-dock.clientLeft;
  const x=dragX===null?target.offsetLeft:Math.max(links[0].offsetLeft,Math.min(links[links.length-1].offsetLeft+links[links.length-1].offsetWidth-target.offsetWidth,center-target.offsetWidth/2));
  dock.style.setProperty('--nx-light-x',Math.max(0,Math.min(100,center/Math.max(1,dock.clientWidth)*100))+'%');
  const pct=(v)=>Math.max(0,Math.min(100,v))+'%';
  const localY=dragY===null?20:(dragY-bounds.top-target.offsetTop-dock.clientTop)/Math.max(1,target.offsetHeight)*100;
  dock.style.setProperty('--nx-light-y',pct(dragY===null?18:(dragY-bounds.top)/Math.max(1,bounds.height)*100));
  dock.style.setProperty('--nx-lens-x',pct((center-x)/Math.max(1,target.offsetWidth)*100));
  dock.style.setProperty('--nx-lens-y',pct(localY));
  set('x',x+'px');set('y',target.offsetTop+'px');set('w',target.offsetWidth+'px');set('h',target.offsetHeight+'px');set('stretch',String(reduce.matches?1:stretch));set('scale',String(reduce.matches?1:scale));
 }


 // Best-effort startup warming: only safe GET requests, never AI generation.
 const warmJobs=new Map(),warmLinks=new Set(),warmQueue=[];
 let warmActive=0,warmStarted=false;
 const mayWarm=()=>installed()&&document.visibilityState!=='hidden'&&navigator.onLine!==false&&!navigator.connection?.saveData&&!/^(slow-2g|2g)$/.test(navigator.connection?.effectiveType||'');
 function warmTarget(target){
  if(!target||!mayWarm())return;
  const url=new URL(target.href,location.href);if(!/^https?:$/.test(url.protocol)||navigating)return;
  if(url.origin===location.origin){
   if(target===current||warmLinks.has(url.href))return;
   warmLinks.add(url.href);const hint=document.createElement('link');
   hint.rel='prefetch';hint.href=url.href;document.head.append(hint);return;
  }
  if(warmJobs.has(url.origin))return;
  const key='nx:warm:v3:'+url.origin;
  try{if(Date.now()-Number(sessionStorage.getItem(key)||0)<120000)return;}catch{}
  warmJobs.set(url.origin,true);
  warmQueue.push({url:new URL(target.dataset.tool==='project'?'/api/health':'/health',url.origin),key});
  drainWarm();
 }
 function drainWarm(){
  if(!mayWarm()||navigating)return;
  while(warmActive<1&&warmQueue.length){
   const job=warmQueue.shift();warmActive++;
   const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),45000);
   fetch(job.url.href,{method:'GET',mode:'no-cors',credentials:'omit',cache:'no-store',signal:controller.signal})
    .then(()=>{try{sessionStorage.setItem(job.key,String(Date.now()));}catch{}})
    .catch(()=>{}).finally(()=>{clearTimeout(timeout);warmActive--;drainWarm();});
  }
 }
 function startWarm(){
  if(!mayWarm()||warmStarted)return;
  warmStarted=true;
  const order=['image','math','project','text','lobby','chat','game'];
  for(const tool of order)warmTarget(links.find(a=>a.dataset.tool===tool));
 }
 function scheduleWarm(){
  if(!installed()||warmStarted)return;
  // Do not block rendering or navigation; Safari can ignore prefetch hints.
  if('requestIdleCallback' in window)window.requestIdleCallback(startWarm,{timeout:1500});else setTimeout(startWarm,750);
 }
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){scheduleWarm();drainWarm();}});
 window.addEventListener('online',()=>{scheduleWarm();drainWarm();});
 dock.addEventListener('focusin',e=>warmTarget(e.target.closest('a[data-tool]')));
 dock.addEventListener('pointerover',e=>warmTarget(e.target.closest('a[data-tool]')));

 function layout(){
  cancelAnimationFrame(animationFrame);
  if(!installed())return;
  animationFrame=requestAnimationFrame(()=>{move(selected);if(!ready){ready=true;dock.setAttribute('data-ready','');}});
 }
 function update(){
  syncTheme();root.toggleAttribute('data-nx-installed',installed());
  if(installed()){layout();scheduleWarm();}else{dock.removeAttribute('data-ready');ready=false;gesture=null;}
 }
 function resetNavigation(){clearTimeout(navTimer);navigating=false;status.hidden=true;dock.removeAttribute('data-navigating');for(const a of links)a.removeAttribute('data-pending');}
 function reset(){cancelDragFrame();tapTarget=null;gesture=null;dock.removeAttribute('data-dragging');for(const a of links)a.removeAttribute('data-pressed');move(current);}
 function withinDock(x,y){const r=dock.getBoundingClientRect();return x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;}
 function cancelGesture(){suppressClickUntil=performance.now()+800;reset();}
 function closest(x){return links.reduce((best,a)=>{const v=Math.abs(x-(dock.getBoundingClientRect().left+dock.clientLeft+a.offsetLeft+a.offsetWidth/2));return !best||v<best.distance?{a,distance:v}:best;},null)?.a;}
 function go(target){
  if(!installed()||!target||navigating||document.hidden)return;
  cancelDragFrame();dock.removeAttribute('data-dragging');for(const a of links)a.removeAttribute('data-pressed');
  if(target===current){move(current);return;}
  move(target);
  navigating=true;dock.setAttribute('data-navigating','');target.setAttribute('data-pending','');status.textContent='Открываем: '+(target.getAttribute('aria-label')||target.textContent.trim())+'…';status.hidden=false;
  // Keep aria-current on the actual page; the glass preview and label show the pending destination.
  try{location.assign(target.href);}catch{resetNavigation();}
  navTimer=setTimeout(()=>{if(navigating){resetNavigation();move(current);}},15000);
 }
 // Native anchor dragging cancels our pointer sequence on desktop.
 dock.addEventListener('dragstart',e=>{if(installed())e.preventDefault();});
 dock.addEventListener('pointerdown',e=>{
  if(!installed()||navigating||document.hidden||e.button!==0||!e.isPrimary)return;
  suppressClickUntil=0;tapTarget=null;
  const target=e.target.closest('a[data-tool]');if(!target)return;
  warmTarget(target);
  gesture={id:e.pointerId,x:e.clientX,y:e.clientY,start:target,drag:false,lastX:e.clientX,lastTime:performance.now(),velocity:0};
  target.setAttribute('data-pressed','');move(target,{stretch:1.055,scale:1.04,dragY:e.clientY});
 });
 dock.addEventListener('pointermove',e=>{
  if(!gesture||e.pointerId!==gesture.id)return;
  const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;
  if((Math.abs(dy)>14&&Math.abs(dy)>Math.abs(dx))||document.hidden){cancelGesture();return;}
  if(!gesture.drag&&Math.abs(dx)>8&&Math.abs(dx)>Math.abs(dy)*1.25){gesture.drag=true;dock.setAttribute('data-dragging','');try{dock.setPointerCapture(e.pointerId);}catch{}}
  if(gesture.drag){
   const now=performance.now(),dt=Math.max(8,now-gesture.lastTime);
   gesture.velocity=.65*gesture.velocity+.35*Math.abs(e.clientX-gesture.lastX)/dt;
   gesture.lastX=e.clientX;gesture.lastTime=now;
   const stretch=1+Math.min(.15,.025+gesture.velocity*.055);
   queueDrag({x:e.clientX,y:e.clientY,stretch});
   e.preventDefault();
  }
 });
 dock.addEventListener('pointerup',e=>{
  if(!gesture||e.pointerId!==gesture.id)return;
  const g=gesture;cancelDragFrame();gesture=null;dock.removeAttribute('data-dragging');for(const a of links)a.removeAttribute('data-pressed');
  if(document.hidden||!withinDock(e.clientX,e.clientY)||Math.abs(e.clientY-g.y)>Math.max(14,Math.abs(e.clientX-g.x))){cancelGesture();return;}
  if(g.drag){suppressClickUntil=performance.now()+500;const target=closest(e.clientX);go(target);e.preventDefault();}
  else if(Math.hypot(e.clientX-g.x,e.clientY-g.y)<=12&&e.target.closest('a[data-tool]')===g.start){tapTarget=g.start;tapTime=performance.now();move(g.start);}
  else cancelGesture();
 });
 dock.addEventListener('pointercancel',cancelGesture);
 dock.addEventListener('lostpointercapture',()=>{if(gesture)cancelGesture();});
 dock.addEventListener('pointerleave',()=>{if(gesture&&!gesture.drag)cancelGesture();});
 window.addEventListener('blur',cancelGesture);
 window.addEventListener('pagehide',cancelGesture);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelGesture();});
 dock.addEventListener('click',e=>{
  const target=e.target.closest('a[data-tool]');if(!target||!installed()||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
  e.preventDefault();if(document.hidden||navigating)return;
  if(e.detail!==0&&(performance.now()<suppressClickUntil||tapTarget!==target||performance.now()-tapTime>1000))return;
  tapTarget=null;go(target);
 });
 if(mode.addEventListener)mode.addEventListener('change',update);else if(mode.addListener)mode.addListener(update);
 window.addEventListener('resize',layout,{passive:true});
 window.addEventListener('pageshow',()=>{syncTheme();resetNavigation();cancelGesture();update();});
 if(systemTheme.addEventListener)systemTheme.addEventListener('change',syncTheme);else if(systemTheme.addListener)systemTheme.addListener(syncTheme);
 if(typeof ResizeObserver==='function')new ResizeObserver(layout).observe(dock);
 update();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();