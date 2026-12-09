// Paid content never enters the locked documents as text, notes, or original media.
const esc=v=>String(v??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));
const color=(v,f)=>/^[a-f0-9]{6}$/i.test(v||'')?'#'+v:f;
function lines(value,width=65,max=11){
 const out=[];let row='';
 for(const word of String(value||'').split(/\s+/)){
  if(row&&row.length+word.length>width){out.push(row);row='';}
  row+=(row?' ':'')+word;
 }
 if(row)out.push(row);
 return out.slice(0,max);
}
export function lockedSlideSvg(slide,theme,index){
 const bg=color(theme?.bg,'#f3f6fc'),ink=color(theme?.ink,'#18243a'),accent=color(theme?.accent,'#315edb');
 const content=[slide.subtitle,slide.body,...(slide.bullets||[]),...(slide.cards||[]).map(c=>c.title+' '+c.text),...(slide.steps||[]),slide.quote,slide.statistic,slide.statisticLabel].filter(Boolean).join(' ');
 const rows=lines(content,65,10).map((v,i)=>'<text x="64" y="'+(165+i*31)+'" font-size="24">'+esc(v)+'</text>').join('');
 return '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><rect width="960" height="540" fill="'+bg+'"/><rect width="14" height="540" fill="'+accent+'"/><g font-family="DejaVu Sans,sans-serif" fill="'+ink+'"><text x="64" y="80" font-size="34" font-weight="bold">'+esc(String(slide.title||'').slice(0,55))+'</text>'+rows+'<text x="850" y="510" font-size="20">'+(index+1)+'</text></g></svg>';
}
export async function lockedRaster(sharp,bytes,width,height){
 // Deliberately discard resolution before blurring, rather than overlay an
 // editable blur on the original. No original text or image is embedded.
 return sharp(bytes).resize({width:Math.max(1,Math.round(width/16)),height:Math.max(1,Math.round(height/16)),fit:'fill'}).blur(2).png().toBuffer().then(b=>sharp(b).resize(width,height,{fit:'fill'}).blur(7).png().toBuffer());
}
export async function lockedDeckPlan(plan,sharp){
 if(plan?.slides?.length!==12)throw Error('Expected twelve slides');
 const slides=[];
 for(const [i,s] of plan.slides.entries()){
  if(i<2){
   // Use actual renderer and actual content for precisely the first two pages.
   // Do not embed slide notes, which can contain later material.
   const {notes,imageUrl,imageCredit,...visible}=s;
   slides.push(visible);
  }else{
   const raster=await lockedRaster(sharp,Buffer.from(lockedSlideSvg(s,plan.theme,i)),960,540);
   slides.push({type:'text',telegramLockedRaster:raster});
  }
 }
 return {title:plan.title,summary:plan.summary,theme:plan.theme,slides};
}
export function lockedName(name,mode){
 const safe=String(name||'material').replace(/[\\/\x00-\x1f]/g,'_').slice(0,100);
 const i=safe.lastIndexOf('.'),stem=i>0?safe.slice(0,i):safe,ext=i>0?safe.slice(i):'';
 return stem.replace(/_(?:no_)?blur$/i,'')+'_'+mode+ext;
}
