import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
const cases={
 chat:['https://nexora-lobby.onrender.com','/api/nexora-chat',{model:'auto',messages:[{role:'user',content:'Сколько будет 17 + 25? Ответь одним числом.'}]}],
 math:['https://nexora-math-studio.onrender.com','/api/solve',{problem:'Реши уравнение 2x + 3 = 7 и выполни проверку.',kind:'algebra',grade:8,level:'basic'}],
 text:['https://nexora-text-studio.onrender.com','/api/generate',{action:'create',topic:'Почему полезно читать книги',format:'post',tone:'friendly',size:'short',language:'ru'}],
 image:['https://nexora-image-studio.onrender.com','/api/images/generate',{prompt:'A single red apple on a plain white background',ratio:'square',style:'realistic'}],
 game:['https://nexora-lobby.onrender.com','/api/game/code',{idea:'Игра 2D: поймай падающие звёзды, счёт и перезапуск, управление клавишами',dimension:'2d'}],
 project:['https://vse-proekty-ian-1.onrender.com','/api/generate-project/start',{topic:'Почему сменяются времена года',slidesCount:7}]
};
const name=process.argv[2];if(!Object.hasOwn(cases,name))throw Error('unknown case');
const [base,path,body]=cases[name],id=randomUUID(),cookie=new Map();
async function request(path,data,extra={},method='POST'){
 const headers={Accept:'application/json','Content-Type':'application/json',Origin:base,...extra};
 if(cookie.size)headers.Cookie=[...cookie].map(([k,v])=>k+'='+v).join('; ');
 const r=await fetch(base+path,{method,headers,body:method==='POST'?JSON.stringify(data):undefined,redirect:'error',signal:AbortSignal.timeout(60000)});
 for(const line of r.headers.getSetCookie()){const [pair]=line.split(';');const at=pair.indexOf('=');if(at>0)cookie.set(pair.slice(0,at),pair.slice(at+1));}
 const json=await r.json().catch(()=>({}));
 return {status:r.status,json};
}
const safe=v=>String(v||'').replace(/[^a-zA-Z0-9_ .А-Яа-яЁё-]/g,'').slice(0,80);
const report=(status,elapsed,details={})=>console.log(JSON.stringify({case:name,status,elapsedMs:elapsed,...details}));
try{
 const pageStart=performance.now();const home=await fetch(base+'/',{signal:AbortSignal.timeout(60000)});
 const html=await home.text();report('page',Math.round(performance.now()-pageStart),{http:home.status,bytes:Buffer.byteLength(html),updated:html.includes('nx-flat-workspace-20261203')});
 if(process.env.GITHUB_REF==='refs/heads/main'&&!html.includes('nx-flat-workspace-20261203')){
   let published=false;
   for(let i=0;i<12;i++){await delay(10000);const p=await fetch(base+'/',{signal:AbortSignal.timeout(20000)});if((await p.text()).includes('nx-flat-workspace-20261203')){published=true;break;}}
   if(!published)throw Error('new_ui_not_published');
 }
 const start=performance.now();let r;
 if(name==='game'){
  r=await request(path,{...body,requestId:id},{'X-NEXORA-Async':'1'});
 }else if(name==='project'){
  r=await request(path,{...body,requestId:id});
 }else{
  r=await request(path,body,{'X-NEXORA-Job':id});
 }
 report('accepted',Math.round(performance.now()-start),{http:r.status});
 const deadline=Date.now()+(name==='project'?420000:name==='game'?300000:210000);
 while((r.status===202||name==='project'&&r.json.status==='running')&&Date.now()<deadline){
  await delay(4000);
  r=name==='project'?await request('/api/generation-jobs/'+id,undefined,{},'GET'):name==='game'?await request(path,{jobId:id}):await request(path,{}, {'X-NEXORA-Job-Poll':id});
 }
 const j=r.json;let valid=false,details={http:r.status,provider:safe(j.provider),error:safe(j.error||j.code)};
 if(r.status===200){
  if(name==='chat')valid=j.ok===true&&typeof j.answer==='string'&&/\b42\b/.test(j.answer)&&j.provider!=='NEXORA';
  if(name==='math')valid=j.ok===true&&j.solution?.steps?.length>0&&/(?:x\s*=\s*2\b|^2$)/i.test(JSON.stringify(j.solution).replace(/\\\\/g,' '));
  if(name==='text')valid=j.ok===true&&typeof j.text==='string'&&j.text.length>=30&&/[а-яё]/i.test(j.text);
  if(name==='image'){const m=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(j.image||'');const bytes=m?Buffer.from(m[2],'base64'):Buffer.alloc(0);valid=bytes.length>1000&&!!j.metadata&&!!j.provider&&(m[1]==='png'?bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')):m[1]==='jpeg'?bytes[0]===255&&bytes[1]===216:bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP');details.bytes=bytes.length;}
  if(name==='game'){valid=j.ok===true&&j.source==='ai'&&typeof j.html==='string'&&/<html[\s>]/i.test(j.html)&&/<script[\s>]/i.test(j.html)&&j.review?.status==='passed';details.review=safe(j.review?.status);details.bytes=j.html?.length||0;}
  if(name==='project'){const files=j.result?.files||[];details.files=files.map(f=>safe(f.name));details.fileErrors=j.result?.fileErrors?.length||0;valid=j.status==='completed'&&files.some(f=>/\.pptx$/i.test(f.name)&&f.base64?.length>1000)&&files.some(f=>/\.docx$/i.test(f.name)&&f.base64?.length>1000)&&files.some(f=>/\.pdf$/i.test(f.name)&&f.base64?.length>1000);}
 }
 report(valid?'PASS':'FAIL',Math.round(performance.now()-start),details);
 if(!valid)process.exitCode=1;
}catch(e){report('FAIL',0,{error:safe(e.name),detail:e.message==='new_ui_not_published'?'new_ui_not_published':'request_failed'});process.exitCode=1;}
