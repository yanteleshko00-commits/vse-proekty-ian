(()=>{'use strict';
 const section=document.getElementById('nx-product-glass'),select=document.getElementById('productType');
 if(!section||!select)return;
 const track=section.querySelector('.nx-product-track'),mode=matchMedia('(display-mode: standalone)'),reduce=matchMedia('(prefers-reduced-motion: reduce)');
 const paths=['M12 3v18M3 12h18M5 5l14 14M19 5 5 19','M6 3h12v18H6zM9 8h6M9 12h6M9 16h4','M3 5h6v15H3zM9 5l6-2v15l-6 2M15 3l6 2v15l-6-2','M5 5h14v14H5zM8 9l2 2 4-4M8 15h8','M4 5h7v15H4zM13 5h7v15h-7zM7 9h1M16 9h1','M5 7h14v13H5zM3 4h14M8 11h8M8 15h6','M6 3h12v18H6zM9 8h6M9 12h6M9 16h6'];
 const buttons=[...select.options].map((option,i)=>{
  const b=document.createElement('button');b.type='button';b.dataset.value=option.value;b.setAttribute('aria-pressed','false');
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',paths[i]||paths[1]);svg.append(path);
  const label=document.createElement('span');label.textContent=option.value||'Авто';b.append(svg,label);track.append(b);return b;
 });
 const installed=()=>window.top===window&&(mode.matches||navigator.standalone===true);
 let frame=0,gesture=null,suppressUntil=0;
 function move(b,scale=1){if(!b||section.hidden)return;
  track.style.setProperty('--nx-product-x',b.offsetLeft+'px');track.style.setProperty('--nx-product-y',b.offsetTop+'px');track.style.setProperty('--nx-product-w',b.offsetWidth+'px');track.style.setProperty('--nx-product-h',b.offsetHeight+'px');track.style.setProperty('--nx-product-scale',String(reduce.matches?1:scale));track.setAttribute('data-ready','');
 }
 function sync(){const b=buttons.find(b=>b.dataset.value===select.value)||buttons[0];for(const item of buttons)item.setAttribute('aria-pressed',String(item===b));cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>move(b));}
 function choose(b){if(!b)return;if(select.value!==b.dataset.value){select.value=b.dataset.value;select.dispatchEvent(new Event('input',{bubbles:true}));select.dispatchEvent(new Event('change',{bubbles:true}));}sync();}
 function update(){section.hidden=!installed();if(!section.hidden)sync();}
 function closest(x,y){return buttons.reduce((best,b)=>{const r=b.getBoundingClientRect(),d=Math.hypot(x-r.left-r.width/2,y-r.top-r.height/2);return !best||d<best.d?{b,d}:best;},null)?.b;}
 track.addEventListener('click',e=>{const b=e.target.closest('button[data-value]');if(b&&performance.now()>=suppressUntil)choose(b);});
 track.addEventListener('pointerdown',e=>{const b=e.target.closest('button[data-value]');if(!b||!e.isPrimary||e.button!==0||document.hidden)return;suppressUntil=0;gesture={id:e.pointerId,x:e.clientX,y:e.clientY,drag:false};move(b,1.035);});
 track.addEventListener('pointermove',e=>{if(!gesture||gesture.id!==e.pointerId)return;const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;if(!gesture.drag&&Math.abs(dy)>12&&Math.abs(dy)>Math.abs(dx)){gesture=null;sync();return;}if(!gesture.drag&&Math.abs(dx)>8){gesture.drag=true;track.setAttribute('data-dragging','');try{track.setPointerCapture(e.pointerId);}catch{}}if(gesture.drag){const b=closest(e.clientX,e.clientY);if(b){const r=b.getBoundingClientRect();track.style.setProperty('--nx-product-light',Math.max(0,Math.min(100,(e.clientX-r.left)/r.width*100))+'%');move(b,1.06);}e.preventDefault();}});
 function cancel(){suppressUntil=performance.now()+800;gesture=null;track.removeAttribute('data-dragging');track.style.removeProperty('--nx-product-light');sync();}
 track.addEventListener('pointerup',e=>{if(!gesture||gesture.id!==e.pointerId)return;const bounds=track.getBoundingClientRect();if(document.hidden||e.clientX<bounds.left||e.clientX>bounds.right||e.clientY<bounds.top||e.clientY>bounds.bottom){cancel();return;}const dragging=gesture.drag;gesture=null;track.removeAttribute('data-dragging');track.style.removeProperty('--nx-product-light');if(dragging){suppressUntil=performance.now()+500;choose(closest(e.clientX,e.clientY));e.preventDefault();}else sync();});
 window.addEventListener('blur',cancel);window.addEventListener('pagehide',cancel);document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();});track.addEventListener('pointercancel',cancel);track.addEventListener('lostpointercapture',()=>{if(gesture)cancel();});
 select.addEventListener('input',sync);select.addEventListener('change',sync);
 if(mode.addEventListener)mode.addEventListener('change',update);else mode.addListener(update);
 window.addEventListener('resize',sync,{passive:true});window.addEventListener('pageshow',update);
 if(typeof ResizeObserver==='function')new ResizeObserver(sync).observe(track);
 update();
})();
