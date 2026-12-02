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
  set('x',x+'px');set('y',target.offsetTop+'px');set('w',target.offsetWidth+'px');set('h',target.offsetHeight+'px');set('stretch',String(reduce.matches?1:stretch));set('scale',String(reduce.matches?1:scale));wakeGPU();
 }


 // GPU optical coating only: the real page backdrop remains the CSS glass layer.
 const transparency=window.matchMedia('(prefers-reduced-transparency: reduce)');
 const darkGlass=window.matchMedia('(prefers-color-scheme: dark)');
 let gpu=null,gpuFailed=false,gpuFrame=0,gpuUntil=0;
 function stopGPU(){cancelAnimationFrame(gpuFrame);gpuFrame=0;dock.removeAttribute('data-nx-webgl');if(gpu)gpu.canvas.hidden=true;}
 function setupGPU(){
  if(!installed()||reduce.matches||transparency.matches||gpuFailed)return;
  if(gpu){gpu.canvas.hidden=false;return;}
  const canvas=document.createElement('canvas');canvas.className='nx-dock-webgl';canvas.setAttribute('aria-hidden','true');
  let gl;
  try{
   gl=canvas.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:false,depth:false,stencil:false,powerPreference:'low-power'});
   if(!gl)throw Error('WebGL unavailable');
   const compile=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){gl.deleteShader(s);throw Error('Glass shader compilation failed');}return s;};
   const vs=compile(gl.VERTEX_SHADER,'attribute vec2 aPos;void main(){gl_Position=vec4(aPos,0.,1.);}');
   const fs=compile(gl.FRAGMENT_SHADER,`
precision mediump float;
uniform vec2 uSize,uPointer;
uniform vec4 uLens;
uniform float uTime,uDark,uPress;
float capsule(vec2 p,vec2 c,vec2 halfSize){
 float r=min(halfSize.x,halfSize.y);
 vec2 q=abs(p-c)-(halfSize-vec2(r));
 return length(max(q,0.))+min(max(q.x,q.y),0.)-r;
}
vec2 normalAt(vec2 p,vec2 c,vec2 halfSize){
 float x=capsule(p+vec2(.65,0.),c,halfSize)-capsule(p-vec2(.65,0.),c,halfSize);
 float y=capsule(p+vec2(0.,.65),c,halfSize)-capsule(p-vec2(0.,.65),c,halfSize);
 return normalize(vec2(x,y)+vec2(.0001));
}
void main(){
 vec2 p=vec2(gl_FragCoord.x,uSize.y-gl_FragCoord.y);
 vec2 c=uSize*.5;
 vec2 lensCenter=uLens.xy+uLens.zw*.5;
 float d=capsule(p,c,c-vec2(1.));
 float l=capsule(p,lensCenter,max(vec2(1.),uLens.zw*.5-vec2(1.)));
 vec2 n=normalAt(p,c,c-vec2(1.));
 vec2 ln=normalAt(p,lensCenter,max(vec2(1.),uLens.zw*.5-vec2(1.)));
 vec2 light=normalize(vec2((uPointer.x-c.x)/max(c.x,1.),-.9)+vec2(.001));
 float fresnel=pow(max(0.,dot(n,light)),3.);
 float lensFresnel=pow(max(0.,dot(ln,light)),4.);
 float rim=exp(-abs(d)*.60)*(.07+.40*fresnel);
 float lensRim=exp(-abs(l)*.75)*(.10+.48*lensFresnel);
 float bloom=exp(-dot((p-uPointer)/vec2(65.,24.),(p-uPointer)/vec2(65.,24.)))*(.025+.065*uPress);
 float ripple=exp(-abs(l+3.)*.55)*(.04+.035*sin(uTime*2.7+p.x*.027));
 float mask=1.-smoothstep(-.5,1.5,d);
 float lensMask=1.-smoothstep(0.,2.,l);
 float alpha=clamp((rim+lensRim+ripple+bloom*lensMask)*mask,0.,.58);
 vec3 tint=mix(vec3(.94,.98,1.),vec3(.70,.82,1.),uDark*.38);
 gl_FragColor=vec4(tint,alpha);
}`);
   const program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
   gl.deleteShader(vs);gl.deleteShader(fs);
   if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Glass shader link failed');
   gl.useProgram(program);
   const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),gl.STATIC_DRAW);
   const pos=gl.getAttribLocation(program,'aPos');gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
   const uniforms=Object.fromEntries(['uSize','uPointer','uLens','uTime','uDark','uPress'].map(key=>[key,gl.getUniformLocation(program,key)]));
   gpu={canvas,gl,uniforms};dock.prepend(canvas);
   canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();stopGPU();gpuFailed=true;canvas.remove();gpu=null;},{once:true});
  }catch{gpuFailed=true;stopGPU();canvas.remove();try{gl?.getExtension('WEBGL_lose_context')?.loseContext();}catch{}}
 }
 function drawGPU(now){
  gpuFrame=0;
  if(!gpu||!installed()||reduce.matches||transparency.matches||document.hidden||dock.getClientRects().length===0){stopGPU();return;}
  const {canvas,gl,uniforms:u}=gpu;
  try{
   const width=dock.clientWidth,height=dock.clientHeight;
   if(!width||!height){stopGPU();return;}
   // Cap backing pixels for older phones and avoid reallocating during every animation frame.
   const ratio=Math.min(1.5,devicePixelRatio||1,Math.sqrt(100000/(width*height)));
   const w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio));
   if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
   const style=getComputedStyle(dock,'::after'),matrix=style.transform==='none'?null:new DOMMatrixReadOnly(style.transform);
   const lw=parseFloat(style.width)||0,lh=parseFloat(style.height)||0;
   const sx=matrix?Math.abs(matrix.a):1,sy=matrix?Math.abs(matrix.d):1;
   const x=(matrix?.e||0)+(lw-lw*sx)*.5,y=(matrix?.f||0)+(lh-lh*sy)*.5;
   const px=Number.parseFloat(dock.style.getPropertyValue('--nx-light-x')||'50'),py=Number.parseFloat(dock.style.getPropertyValue('--nx-light-y')||'18');
   gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
   gl.uniform2f(u.uSize,w,h);gl.uniform2f(u.uPointer,px*w/100,py*h/100);
   gl.uniform4f(u.uLens,x*ratio,y*ratio,lw*sx*ratio,lh*sy*ratio);
   gl.uniform1f(u.uTime,(now%60000)/1000);gl.uniform1f(u.uDark,darkGlass.matches?1:0);gl.uniform1f(u.uPress,gesture?1:0);
   gl.drawArrays(gl.TRIANGLES,0,6);
   if(gl.isContextLost()){stopGPU();return;}
   dock.setAttribute('data-nx-webgl','');
   if(now<gpuUntil)gpuFrame=requestAnimationFrame(drawGPU);
  }catch{gpuFailed=true;stopGPU();canvas.remove();gpu=null;}
 }
 function wakeGPU(){
  if(!installed()||reduce.matches||transparency.matches||document.hidden)return;
  setupGPU();if(!gpu)return;
  gpuUntil=performance.now()+650;
  if(!gpuFrame)gpuFrame=requestAnimationFrame(drawGPU);
 }
 function gpuPreferenceChanged(){if(!installed()||reduce.matches||transparency.matches||document.hidden)stopGPU();else wakeGPU();}
 for(const pref of [reduce,transparency,darkGlass]){if(pref.addEventListener)pref.addEventListener('change',gpuPreferenceChanged);else if(pref.addListener)pref.addListener(gpuPreferenceChanged);}
 document.addEventListener('visibilitychange',gpuPreferenceChanged);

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
  if(installed()){setupRefraction();layout();scheduleWarm();}else{stopGPU();dock.removeAttribute('data-ready');dock.removeAttribute('data-nx-refraction');ready=false;gesture=null;}
 }
 function resetNavigation(){navigating=false;dock.removeAttribute('data-navigating');for(const a of links)a.removeAttribute('data-pending');}
 function reset(){gesture=null;dock.removeAttribute('data-dragging');for(const a of links)a.removeAttribute('data-pressed');move(current);}
 function closest(x){return links.reduce((best,a)=>{const b=a.getBoundingClientRect(),v=Math.abs(x-b.left-b.width/2);return !best||v<best.distance?{a,distance:v}:best;},null)?.a;}
 function go(target){
  if(!installed()||!target||navigating)return;
  dock.removeAttribute('data-dragging');for(const a of links)a.removeAttribute('data-pressed');move(current);
  if(target===current)return;
  navigating=true;dock.setAttribute('data-navigating','');target.setAttribute('data-pending','');
  // Keep the actual page selected until the new document commits. No artificial navigation delay.
  try{location.assign(target.href);}catch{resetNavigation();}
  setTimeout(()=>{if(navigating&&document.visibilityState==='visible')resetNavigation();},15000);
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
 window.addEventListener('pageshow',()=>{resetNavigation();reset();update();});
 if(typeof ResizeObserver==='function')new ResizeObserver(layout).observe(dock);
 update();
})();