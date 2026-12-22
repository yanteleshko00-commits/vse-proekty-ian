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
const compact=process.env.NEXORA_AMVERA_BOT==='1';
// JPEG can be embedded directly by PDFKit, avoiding full RGBA page decodes.
const pageImage=(pipeline,compactOutput)=>compactOutput?pipeline.flatten({background:'#ffffff'}).jpeg({quality:90,chromaSubsampling:'4:4:4'}).toBuffer():pipeline.png().toBuffer();
export async function lockedRaster(sharp,bytes,width,height,compactOutput=false){
 // Deliberately discard resolution before blurring, rather than overlay an
 // editable blur on the original. No original text or image is embedded.
 const reduced=await sharp(bytes).resize({width:Math.max(1,Math.round(width/28)),height:Math.max(1,Math.round(height/28)),fit:'fill'}).blur(2).removeAlpha().png().toBuffer();
 const blurred=await sharp(reduced).resize(width,height,{fit:'fill'}).blur(12).png().toBuffer();
 // A visible label is baked into the already destructively blurred pixels.
 const font=Math.max(8,Math.min(32,Math.floor(width/22))),y=Math.floor(height/2),h=Math.min(height,font*3);
 const label=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'"><rect x="0" y="'+Math.max(0,y-h/2)+'" width="'+width+'" height="'+h+'" fill="#f0f3f7" fill-opacity=".83"/><text x="'+width/2+'" y="'+y+'" dominant-baseline="middle" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-size="'+font+'" font-weight="bold" fill="#42516b">Откроется после оплаты</text></svg>');
 return pageImage(sharp(blurred).composite([{input:label}]),compactOutput);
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
   let source=Buffer.from(lockedSlideSvg(s,plan.theme,i));
   if(Buffer.isBuffer(s.imageBytes)){
    // Composite before destructive blur. The source photo must never enter preview media.
    const picture=await sharp(s.imageBytes).resize(322,340,{fit:'cover'}).png().toBuffer();
    source=await sharp(source).composite([{input:picture,top:112,left:604}]).png().toBuffer();
   }
   const raster=await lockedRaster(sharp,source,960,540,compact);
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

// A real readable beginning followed by raster-only locked pages. Portrait
// pages are paginated before rendering, so text is not silently truncated.
export const telegramPaper={width:960,height:1358};
function wrapPaper(value,capacity=61){
 const out=[];
 for(const paragraph of String(value||'').split(/\n/)){
  let line='';
  for(const word of paragraph.trim().split(/\s+/).filter(Boolean)){
   for(const part of word.match(new RegExp('.{1,'+capacity+'}','gu'))||[]){
    if(line&&line.length+part.length+1>capacity){out.push(line);line='';}
    line+=(line?' ':'')+part;
   }
  }
  if(line)out.push(line);
 }
 return out;
}
export function paginatePreview(title,sections,{linesPerPage=28}={}){
 const pages=[];
 for(const section of sections){
  const body=(section.rows||[]).flatMap(row=>[...wrapPaper(row),'']).filter((row,i,arr)=>row||i<arr.length-1);
  if(!body.length)continue;
  for(let i=0;i<body.length;i+=linesPerPage)pages.push({title,heading:section.title+(i?' (продолжение)':''),rows:body.slice(i,i+linesPerPage)});
 }
 // Even a one-page short speech or report must retain a protected portion.
 if(pages.length===1&&pages[0].rows.length>1){
  const page=pages[0],mid=Math.ceil(page.rows.length/2);
  pages.splice(0,1,{...page,rows:page.rows.slice(0,mid)},{...page,heading:page.heading+' (продолжение)',rows:page.rows.slice(mid)});
 }
 return pages;
}
export function previewPageSvg(page,index){
 const {width,height}=telegramPaper;
 const title=wrapPaper(page.title,45).slice(0,3);
 const heading=wrapPaper(page.heading,43).slice(0,2);
 const titleText=title.map((v,i)=>'<text x="78" y="'+(106+i*33)+'" font-size="27" font-weight="bold">'+esc(v)+'</text>').join('');
 const headingText=heading.map((v,i)=>'<text x="78" y="'+(245+i*36)+'" font-size="30" font-weight="bold">'+esc(v)+'</text>').join('');
 const rows=page.rows.map((v,i)=>'<text x="78" y="'+(332+i*32)+'" font-size="23">'+esc(v)+'</text>').join('');
 return '<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'"><rect width="100%" height="100%" fill="#FFFFFF"/><rect x="78" y="57" width="74" height="6" fill="#315EDB"/><g font-family="DejaVu Sans,sans-serif" fill="#18243A">'+titleText+headingText+rows+'<text x="78" y="1292" font-size="18" fill="#63718A">'+(index+1)+'</text></g></svg>';
}
export async function previewPaperImages(sharp,pages,openPages=1,compactOutput=false){
 if(pages.length<2)throw Error('Preview must retain a locked page');
 const clear=Math.max(1,Math.min(openPages,pages.length-1));
 const images=[];
 for(const [i,page] of pages.entries()){
  const svg=Buffer.from(previewPageSvg(page,i));
  images.push(i<clear?await pageImage(sharp(svg),compactOutput):await lockedRaster(sharp,svg,telegramPaper.width,telegramPaper.height,compactOutput));
 }
 return images;
}
// Keep the actual full product layout, with only the first booklet panel or
// the upper 40% of a single sheet visible. Hidden pixels are never embedded.
export async function previewProductImage(sharp,bytes,booklet=false){
 const {width,height}=await sharp(bytes).metadata();
 if(!width||!height||width<3||height<3)throw Error('Invalid product image');
 const horizontal=booklet&&width>height;
 const visible=horizontal?Math.floor(width/3):Math.floor(height*.4);
 const clearRect={left:0,top:0,width:horizontal?visible:width,height:horizontal?height:visible};
 const hiddenRect={left:horizontal?visible:0,top:horizontal?0:visible,width:horizontal?width-visible:width,height:horizontal?height:height-visible};
 const clear=await sharp(bytes).extract(clearRect).png().toBuffer();
 const hiddenSource=await sharp(bytes).extract(hiddenRect).png().toBuffer();
 const hidden=await lockedRaster(sharp,hiddenSource,hiddenRect.width,hiddenRect.height);
 return sharp({create:{width,height,channels:3,background:'#FFFFFF'}}).composite([{input:clear,left:0,top:0},{input:hidden,left:hiddenRect.left,top:hiddenRect.top}]).png().toBuffer();
}
