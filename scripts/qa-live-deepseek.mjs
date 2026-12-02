import {randomUUID} from 'node:crypto';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const render='https://nexora-lobby.onrender.com',amvera='https://nexora-lobby-yan12312.msk1.amvera.tech';
function client(base){
 let cookies=new Map();
 return async(path,body,headers={})=>{
  const r=await fetch(base+path,{method:body===undefined?'GET':'POST',redirect:'error',headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(cookies.size?{Cookie:[...cookies].map(([k,v])=>k+'='+v).join('; ')}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(85000)});
  for(const raw of r.headers.getSetCookie()){const first=raw.split(';')[0],i=first.indexOf('=');if(i>0)cookies.set(first.slice(0,i),first.slice(i+1));}
  return {status:r.status,j:await r.json().catch(()=>({}))};
 };
}
const report=(name,result)=>console.log('LIVE_QA '+JSON.stringify({name,...result}));
async function test(name,fn){try{report(name,await fn());}catch(e){report(name,{passed:false,error:e.name+': '+e.message.slice(0,200)});}}
async function textTest(base,path,body,check){const r=await client(base)(path,body);return {http:r.status,provider:r.j.provider||null,passed:r.status===200&&check(r.j),deepseek:r.j.provider==='DeepSeek',reason:r.j.error||undefined};}
const chat={model:'deepseek',messages:[{role:'user',content:'Сколько будет 17 + 25? Ответь одним предложением.'}]};
const math={problem:'Реши уравнение x² − 5x + 6 = 0.',kind:'algebra',grade:9,level:'basic',attachments:[]};
const writing={action:'create',topic:'Напиши три предложения о пользе чтения.',format:'post',tone:'friendly',size:'short',language:'ru'};
const argosha={context:'text',messages:[{role:'user',content:'Назови три преимущества чтения книг.'}]};
async function game(base){const call=client(base);let r=await call('/api/game/code',{idea:'Мини-игра 2D: нажимай на появляющийся круг и набирай очки за 20 секунд.',dimension:'2d',requestId:randomUUID()},{'X-NEXORA-Async':'1'});const id=r.j.jobId;for(let i=0;r.status===202&&id&&i<70;i++){await sleep(4500);r=await call('/api/game/code',{jobId:id});}return {http:r.status,provider:r.j.provider||null,passed:r.status===200&&r.j.ok===true&&typeof r.j.html==='string'&&r.j.html.length>300,deepseek:r.j.provider==='DeepSeek'||(r.j.alternative?.provider==='DeepSeek'&&typeof r.j.alternative.html==='string'),alternative:r.j.alternative?.provider||null,review:r.j.review?.status,characters:r.j.html?.length,reason:r.j.error||undefined};}
async function project(base){const call=client(base);const warm=await call('/api/chat',{question:'Сколько будет 17 + 25? Ответь коротко.'});report(base+' project assistant',{http:warm.status,provider:warm.j.provider||null,passed:warm.status===200&&/42/.test(warm.j.answer||''),deepseek:warm.j.provider==='DeepSeek'});let r=await call('/api/generate-project/start',{topic:'Польза чтения книг для школьников',slidesCount:7,productType:'памятка'});let id=r.j.jobId;for(let i=0;r.j.status==='running'&&id&&i<65;i++){await sleep(5000);r=await call('/api/generation-jobs/'+id);}return {http:r.status,passed:r.j.status==='completed'&&Array.isArray(r.j.result?.files)&&r.j.result.files.length>0,stage:r.j.stage||null,progress:r.j.progress,files:r.j.result?.files?.map(x=>x.name||x.filename||'file'),reason:r.j.error?'generation_error':undefined,deepseek:null};}
await Promise.all([
 test('Render chat',()=>textTest(render,'/api/nexora-chat',chat,j=>/42/.test(j.answer||''))),
 test('Render Math',()=>textTest('https://nexora-math-studio.onrender.com','/api/solve',math,j=>j.ok&&/2/.test(j.solution?.answer||'')&&/3/.test(j.solution?.answer||''))),
 test('Render Text',()=>textTest('https://nexora-text-studio.onrender.com','/api/generate',writing,j=>j.ok&&j.text?.length>30)),
 test('Render Argosha',()=>textTest(render,'/api/argosha',argosha,j=>!j.limited&&j.reply?.length>30)),
 test('Render Game',()=>game(render)),
 test('Render Project',()=>project('https://vse-proekty-ian.onrender.com')),
 test('Render Project 1',()=>project('https://vse-proekty-ian-1.onrender.com')),
 test('Amvera chat',()=>textTest(amvera,'/api/nexora-chat',chat,j=>/42/.test(j.answer||''))),
 test('Amvera Math',()=>textTest('https://nexora-math-studio-yan12312.msk1.amvera.tech','/api/solve',math,j=>j.ok&&/2/.test(j.solution?.answer||'')&&/3/.test(j.solution?.answer||''))),
 test('Amvera Argosha',()=>textTest(amvera,'/api/argosha',argosha,j=>!j.limited&&j.reply?.length>30)),
 test('Amvera Text via lobby',()=>textTest(amvera,'/studio/text/api/generate',writing,j=>j.ok&&j.text?.length>30)),
 test('Amvera Game',()=>game(amvera))
]);
