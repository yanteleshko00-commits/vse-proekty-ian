(()=>{'use strict';
 const root=document.documentElement,mode=window.matchMedia('(display-mode: standalone)'),reduce=window.matchMedia('(prefers-reduced-motion: reduce)');
 const dock=document.querySelector('.nx-pwa-dock');
 if(!dock)return;
 const links=[...dock.querySelectorAll('a[data-tool]')],current=links.find(a=>a.hasAttribute('aria-current'))||links[3];
 let selected=current,gesture=null,navigating=false,suppressClickUntil=0,ready=false,animationFrame=0;
 const installed=()=>window.top===window&&(mode.matches||navigator.standalone===true);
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
  const url=new URL(target.href,location.href);if(!/^https?:$/.test(url.protocol))return;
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
  if(!mayWarm())return;
  while(warmActive<2&&warmQueue.length){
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
 // SVG backdrop displacement is progressive enhancement: WebKit and Firefox use layered CSS glass.
 function setupRefraction(){
  if(!installed()||reduce.matches||!window.CSS?.supports('backdrop-filter','url("#nx-dock-refraction")')||!/Chrom(e|ium)\//.test(navigator.userAgent)||/Mobile|Android|iPhone|iPad/.test(navigator.userAgent))return;
  if(window.matchMedia('(prefers-reduced-transparency: reduce)').matches)return;
  if(!document.getElementById('nx-dock-refraction')){
   const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
   svg.setAttribute('width','0');svg.setAttribute('height','0');svg.setAttribute('aria-hidden','true');svg.style.position='absolute';svg.style.pointerEvents='none';
   const defs=document.createElementNS(ns,'defs'),filter=document.createElementNS(ns,'filter');
   filter.setAttribute('id','nx-dock-refraction');filter.setAttribute('color-interpolation-filters','sRGB');
   // Smooth inward displacement along the rounded glass rim, rather than a noisy ripple.
   const canvas=document.createElement('canvas'),w=240,h=60;canvas.width=w;canvas.height=h;
   const ctx=canvas.getContext('2d');if(!ctx)return;
   const image=ctx.createImageData(w,h),radius=h/2;
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const dx=x+.5-Math.max(radius,Math.min(w-radius,x+.5)),dy=y+.5-radius;
    const d=Math.hypot(dx,dy),edge=Math.max(0,Math.min(1,(d-radius+12)/12)),k=edge*edge*edge,i=(y*w+x)*4;
    image.data[i]=128-Math.round(92*k*dx/Math.max(1,d));image.data[i+1]=128-Math.round(92*k*dy/Math.max(1,d));image.data[i+2]=128;image.data[i+3]=255;
   }
   ctx.putImageData(image,0,0);
   const noise=document.createElementNS(ns,'feImage');noise.setAttribute('href',canvas.toDataURL('image/png'));noise.setAttribute('preserveAspectRatio','none');noise.setAttribute('result','glassMap');
   const bend=document.createElementNS(ns,'feDisplacementMap');bend.setAttribute('in','SourceGraphic');bend.setAttribute('in2','glassMap');bend.setAttribute('scale','12');bend.setAttribute('xChannelSelector','R');bend.setAttribute('yChannelSelector','G');
   filter.append(noise,bend);defs.append(filter);svg.append(defs);document.body.append(svg);
  }
  dock.setAttribute('data-nx-refraction','');
 }
 function update(){
  root.toggleAttribute('data-nx-installed',installed());
  if(installed()){setupRefraction();layout();scheduleWarm();}else{dock.removeAttribute('data-ready');dock.removeAttribute('data-nx-refraction');ready=false;gesture=null;}
 }
 function reset(){gesture=null;dock.removeAttribute('data-dragging');for(const a of links)a.removeAttribute('data-pressed');move(current);}
 function closest(x){return links.reduce((best,a)=>{const b=a.getBoundingClientRect(),v=Math.abs(x-b.left-b.width/2);return !best||v<best.distance?{a,distance:v}:best;},null)?.a;}
 function go(target){
  if(!installed()||!target||navigating)return;
  dock.removeAttribute('data-dragging');for(const a of links)a.removeAttribute('data-pressed');move(target);
  if(target===current){move(current);return;}
  navigating=true;
  const finish=()=>{location.assign(target.href);};
  if(reduce.matches)finish();else setTimeout(finish,100);
 }
 dock.addEventListener('pointerdown',e=>{
  if(!installed()||navigating||e.button!==0||!e.isPrimary)return;
  const target=e.target.closest('a[data-tool]');if(!target)return;
  warmTarget(target);
  gesture={id:e.pointerId,x:e.clientX,y:e.clientY,start:target,drag:false,lastX:e.clientX,lastTime:performance.now(),velocity:0};
  target.setAttribute('data-pressed','');move(target,{stretch:1.055,scale:1.04,dragY:e.clientY});
 });
 dock.addEventListener('pointermove',e=>{
  if(!gesture||e.pointerId!==gesture.id)return;
  const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;
  if(!gesture.drag&&Math.abs(dy)>12&&Math.abs(dy)>Math.abs(dx)){suppressClickUntil=performance.now()+500;reset();return;}
  if(!gesture.drag&&Math.abs(dx)>8){gesture.drag=true;dock.setAttribute('data-dragging','');try{dock.setPointerCapture(e.pointerId);}catch{}}
  if(gesture.drag){
   const now=performance.now(),dt=Math.max(8,now-gesture.lastTime);
   gesture.velocity=.65*gesture.velocity+.35*Math.abs(e.clientX-gesture.lastX)/dt;
   gesture.lastX=e.clientX;gesture.lastTime=now;
   const stretch=1+Math.min(.15,.025+gesture.velocity*.055);
   const target=closest(e.clientX);
   if(target){for(const a of links)a.toggleAttribute('data-pressed',a===target);move(target,{stretch,scale:1.03,dragX:e.clientX,dragY:e.clientY});}
   e.preventDefault();
  }
 });
 dock.addEventListener('pointerup',e=>{
  if(!gesture||e.pointerId!==gesture.id)return;
  const g=gesture;gesture=null;dock.removeAttribute('data-dragging');for(const a of links)a.removeAttribute('data-pressed');
  if(g.drag){suppressClickUntil=performance.now()+500;const target=closest(e.clientX);go(target);e.preventDefault();}
  else move(g.start);
 });
 dock.addEventListener('pointercancel',reset);
 dock.addEventListener('lostpointercapture',()=>{if(gesture)reset();});
 dock.addEventListener('pointerleave',()=>{if(gesture&&!gesture.drag)reset();});
 dock.addEventListener('click',e=>{
  const target=e.target.closest('a[data-tool]');if(!target||!installed()||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
  e.preventDefault();if(performance.now()<suppressClickUntil||navigating)return;go(target);
 });
 if(mode.addEventListener)mode.addEventListener('change',update);else if(mode.addListener)mode.addListener(update);
 window.addEventListener('resize',layout,{passive:true});
 window.addEventListener('pageshow',()=>{navigating=false;reset();update();});
 if(typeof ResizeObserver==='function')new ResizeObserver(layout).observe(dock);
 update();
})();