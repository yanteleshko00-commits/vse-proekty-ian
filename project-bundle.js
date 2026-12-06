import sharp from 'sharp';
export const PROJECT_BUNDLE_COST=9;
export const BUNDLE_FILES=['Презентация_проекта.pptx','Презентация_проекта.pdf','Индивидуальный_проект.docx','Проект_текст.pdf','Текст_защиты.pdf','Итоговый_продукт.pdf','Итоговый_продукт.png','Весь_проект.zip'];
export function completeBundle(result){return BUNDLE_FILES.every(name=>result?.files?.some(f=>f.name===name&&typeof f.base64==='string'&&f.base64.length>0));}
// Deliberately produce a new, raster-only preview on the server. No source text,
// editable objects, original bytes, hidden document metadata or ZIP are returned.
export async function makeBundlePreviews(result){
 const png=result.files.find(f=>f.name==='Итоговый_продукт.png');
 let product;
 try{product=await sharp(Buffer.from(png.base64,'base64')).resize(32,32,{fit:'inside'}).blur(3).png().toBuffer();}catch{}
 const project=result.project||{};
 const slide=project.slides?.[0]||{};
 const lengths=[String(project.title||'').length,String(slide.title||'').length,String(project.summary||'').length];
 async function sketch(kind){
  const landscape=kind==='slide', width=landscape?320:220,height=landscape?190:280;
  const bars=Array.from({length:landscape?5:11},(_,i)=>'<rect x="22" y="'+(52+i*(landscape?18:17))+'" width="'+Math.min(width-44,45+(lengths[i%3]+i*13)%115)+'" height="6" rx="3" fill="#6d7897"/>').join('');
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'"><rect width="100%" height="100%" rx="8" fill="#f3f5fa"/><rect x="22" y="20" width="'+(width-44)+'" height="15" rx="5" fill="#4a5780"/>'+bars+(landscape?'<rect x="205" y="55" width="92" height="105" rx="8" fill="#b5a6de"/>':'')+'</svg>';
  return sharp(Buffer.from(svg)).resize(32,32,{fit:'inside'}).blur(2).png().toBuffer();
 }
 const [slideImage,textImage,defenseImage]=await Promise.all([sketch('slide'),sketch('text'),sketch('defense')]);
 return BUNDLE_FILES.filter(name=>!name.endsWith('.zip')).map(name=>({name,mime:'image/png',base64:(name.startsWith('Итоговый')?(product||textImage):name.startsWith('Презентация')?slideImage:name.startsWith('Текст_защиты')?defenseImage:textImage).toString('base64')}));
}
export function bundleDelivery(job){
 if(job.bundlePaid!==false)return job.result;
 return {locked:true,cost:PROJECT_BUNDLE_COST,missing:job.bundleMissing??null,project:{title:job.result?.project?.title||'',slideCount:job.result?.project?.slideCount||0},files:[],previews:job.bundlePreviews||[],fileErrors:[],notice:'Материалы готовы. Для открытия полного комплекта необходимо 9 генераций.'};
}
