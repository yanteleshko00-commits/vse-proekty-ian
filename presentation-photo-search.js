import {imageSearchQueries,imageCandidateScore,isTrustedWikimediaImageUrl} from './presentation-design.js';

// File search treats every word as a requirement. Keep a descriptive
// query for ranking, but search for the actual subject, then broaden.
const filler=/^(?:large|small|panoramic|aerial|beautiful|dense|lush|green|remote|distant|pristine|vast|untouched|wooden|looking|golden|colorful|diverse|dramatic|people|young|modern|open|historic|empty|устройство|своими|такое|почему|можно|которые|который|когда|наших|исследование|развитие|значение|влияние|проблема|проект|пример|основные|выводы|заключение|актуальность)$/i;
export function subjects(input){
 const phrase=imageSearchQueries(input)[0]||'';
 const terms=[...new Set(phrase.split(' ').filter(x=>x&&!filler.test(x)))];
 return [...new Set([terms.slice(0,2).join(' '),terms[0],terms.slice(-2).join(' '),terms[1],phrase].filter(Boolean))];
}
export const userAgent='NEXORA-Presentations/2.0 (https://github.com/yanteleshko00-commits/vse-proekty-ian)';
export function safePhoto(url){
 if(!isTrustedWikimediaImageUrl(url))return false;
 const u=new URL(url);
 return !u.username&&!u.password&&!u.port&&!/\.(?:svg|pdf|tiff|webm|ogv)(?:\/|$)/i.test(u.pathname);
}
export function photoId(value){
 const u=new URL(value);
 return u.pathname.replace('/thumb/','/').replace(/\/\d+px-[^/]+$/,'');
}
// Read the photos on matching articles as well as file names. A filename
// can be a camera number while its article unambiguously names the subject.
export async function articlePhoto(query,used,deadline,acceptImage){
 const phrase=subjects(query)[0];
 if(!phrase||Date.now()>deadline-600)return null;
 const lang=/[а-яё]/i.test(phrase)?'ru':'en';
 const url=new URL('https://'+lang+'.wikipedia.org/w/api.php');
 url.search=new URLSearchParams({action:'query',generator:'search',gsrnamespace:'0',gsrsearch:phrase,
  gsrlimit:'10',prop:'pageimages',piprop:'name|thumbnail',pilicense:'free',pilimit:'10',pithumbsize:'1280',format:'json'});
 let data;
 try{
  const res=await fetch(url,{headers:{'User-Agent':userAgent},redirect:'error',signal:AbortSignal.timeout(Math.min(3400,deadline-Date.now()))});
  if(!res.ok)return null;
  data=await res.json();
 }catch{return null;}
 const pages=Object.values(data.query?.pages||{}).sort((a,b)=>a.index-b.index);
 for(const p of pages){
  if(Date.now()>deadline-400)return null;
  const {source,width,height}=p.thumbnail||{};
  if(!safePhoto(source)||!(/\.(jpe?g|png)$/i.test(p.pageimage||''))||Math.min(width||0,height||0)<320)continue;
  const id=photoId(source);
  if(used.has(id)||used.has(source)||imageCandidateScore(p.title+' '+p.pageimage,phrase)<0)continue;
  used.add(id);used.add(source);
  try{
   const downloaded=await acceptImage(source,deadline);
   return {downloaded,url:source,credit:String(p.pageimage).slice(0,175)+' — Wikimedia Commons'};
  }catch{}
 }
 return null;
}

// No network, fonts or third-party assets: an original vector landscape for
// nature topics when both photo providers have no suitable match.
export function natureScene(plan,index){
 if(index>1)return null;
 const subject=[plan.title,plan.slides[0]?.subtitle,plan.slides[index]?.title,plan.slides[index]?.imageQuery].join(' ');
 if(!/дикая природа|дикой природ|экосистем|заповедник|биоразнообраз|тайг[аиу]|\b(forests?|wilderness|wildlife|woodland|taiga|biodiversity|mountains?|rainforest)\b/i.test(subject))return null;
 const colors=index?['#749fc7','#f9d99d','#d9997e','#994e55','#642e4c','#2e2342']:['#45799a','#ffdf9a','#91b6b7','#367d83','#165769','#082e44'];
 const trees=(n,y,scale,c)=>Array.from({length:n},(_,i)=>{
  const x=i*1680/n-20,h=scale*(0.43+0.57*Math.abs(Math.sin(i*9.63+index)));
  const base=y+Math.cos(i/n*6.28+index)*42;
  return '<path transform="translate('+x+' '+base+') scale('+h+')" fill="'+c+'" d="M-3 15V0H-23L-11 -26H-19L-7 -50H-13L0 -100L13 -50H7L19 -26H11L23 0H3V15Z"/>';
 }).join('');
 const mountain=index?'M0 450L440 135L630 285L940 55L1260 345L1600 140V900H0Z':'M0 345L460 85L820 440L1150 245L1600 445V900H0Z';
 let svg='<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="'+colors[0]+'"/><stop offset="0.62" stop-color="'+colors[1]+'"/></linearGradient></defs><rect width="1600" height="900" fill="url(#sky)"/><circle cx="'+(index?638:1220)+'" cy="210" r="115" fill="#fff3cd"/><path d="'+mountain+'" fill="'+colors[2]+'"/>';
 svg+='<path d="M0 480 Q490 265 870 490T1600 345V900H0Z" fill="'+colors[3]+'"/><path d="M0 540Q940 490 1600 560V900H0Z" fill="#b9dddb"/>';
 svg+='<path d="M805 534Q1300 580 774 678Q412 719 1080 900H720Q370 710 730 653Q1150 571 805 534" fill="#fff3cd"/>';
 svg+=trees(86,584,1.35,colors[4])+'<path d="M0 551 Q450 490 810 585 T1600 525 V900 H0Z" fill="'+colors[4]+'"/>';
 svg+=trees(35,832,3.35,colors[5])+'<path d="M0 769Q804 798 1600 763V910H0Z" fill="'+colors[5]+'"/>';
 svg+='<path d="M790 150q20 -8 39 15q14 -28 42 -27M722 199q15 -6 26 9q13 -19 32 -17M883 210q13 -2 23 10q8 -20 25 -17" fill="none" stroke="'+colors[5]+'" stroke-width="5" stroke-linecap="round"/></svg>';
 return Buffer.from(svg);
}
