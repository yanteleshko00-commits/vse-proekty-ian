// Fixed-destination same-origin gateway for the four public studios.
// Never forwards arbitrary URLs, internal/admin routes, or lobby credentials.
import {createHmac} from 'node:crypto';
import {injectGenerationBalance} from './generation-balance.js';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

const kinds=['image','math','text','project'];
const prefix=k=>'/studio/'+k;
const destinations={image:'/studio/image/',math:'/studio/math/',project:'/studio/project/',lobby:'/',chat:'/chat',text:'/studio/text/',game:'/game'};
const legacy={
 image:['https://nexora-image-studio.onrender.com','https://nexora-image-studio-yan12312.msk1.amvera.tech'],
 math:['https://nexora-math-studio.onrender.com','https://nexora-math-studio-yan12312.msk1.amvera.tech'],
 text:['https://nexora-text-studio.onrender.com'],
 project:['https://vse-proekty-ian-1.onrender.com','https://vse-proekty-ian.onrender.com'],
 lobby:['https://nexora-lobby.onrender.com','https://nexora-lobby-yan12312.msk1.amvera.tech']
};
const writes={image:['/api/images/generate'],math:['/api/solve'],text:['/api/generate'],project:['/api/chat','/api/generate-image','/api/generate-project/start','/api/generate-project','/api/edit-project','/api/suggest-topics']};
const projectReads=['/api/me','/api/health','/api/keep-alive','/api/image-source-health','/api/image-providers-health'];
const asset=/^\/assets\/(?:project-script-[1-8]\.js|project-style-(?:[1-9]|1[0-3])\.css|project-core\.css|project-actions\.js|nexora-design\.css|nx-lobby-liquid\.(?:css|js)|argosha-mobile\.(?:css|js))$/;
const projectJob=/^\/api\/generation-jobs\/[0-9a-f-]{36}$/i;
const cookieNames={image:new Set(['nexora_image_session']),math:new Set(),text:new Set(),project:new Set(['projects_guest','projects_ian_session'])};
const maxBody={image:14*1024*1024,math:10500000,text:10500000,project:4*1024*1024};

export function allowedStudioRoute(k,path,method){
 if(!kinds.includes(k))return false;
 if(method==='POST')return writes[k].includes(path)||path==='/api/visitors/ping'||(k==='project'&&projectJob.test(path));
 if(method!=='GET'&&method!=='HEAD')return false;
 return path==='/'||path==='/index.html'||path==='/health'||path==='/nexora-visitors.js'||path==='/nexora-winter.js'||(k==='project'&&(projectReads.includes(path)||projectJob.test(path)||asset.test(path)));
}
function safeLink(value,services){
 let url;try{url=new URL(value);}catch{return value;}
 if(url.username||url.password)return value;
 for(const k of [...kinds,'lobby']){
  const origins=new Set([services[k],...(legacy[k]||[]),...(k==='lobby'?[services.publicLobby]:[])]);
  if(!origins.has(url.origin))continue;
  if(k!=='lobby'&&['/','/index.html'].includes(url.pathname))return destinations[k]+url.search+url.hash;
  if(k==='lobby'&&(/^\/(?:chat|game)\/?$/.test(url.pathname)||url.pathname==='/'||url.pathname.startsWith('/docs/')||url.pathname==='/argosha/embed'))return url.pathname+url.search+url.hash;
 }
 return value;
}
export function unifiedNavigation(html,services){
 return String(html).replace(/<a\b[^>]*\bdata-tool=["']game["'][^>]*>[\s\S]*?<\/a>/g,m=>/Game Studio|<span>Игры<\/span>/.test(m)?'<a data-tool="earn" href="/earn" aria-label="Начать зарабатывать" title="Начать зарабатывать"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V5m0 14h16M7 15l5-5 3 3 5-7m-5 0h5v5" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Доход</span></a>':m).replace(/(<a\b[^>]*\bdata-tool=(["'])(image|math|project|lobby|chat|text|game)\2[^>]*\bhref=)(["'])[^"']*\4/g,(_m,a,_q,k,q)=>a+q+destinations[k]+q)
 .replace(/(\b(?:href|src|data-src)=)(["'])(https?:\/\/[^"']+)\2/g,(_m,a,q,v)=>a+q+safeLink(v,services)+q);
}
// Only known local API/static references are rewritten. Root shared branding/dock stay local.
export function studioSource(source,k,services,{html=false}={}){
 let out=String(source).replace(/(["'`])(\/(?!\/)(?:api\/[a-zA-Z0-9_./-]+|assets\/[a-zA-Z0-9_.-]+|health|nexora-(?:visitors|winter)\.js|auth\/(?:start|logout)))(?=[?"'`])/g,(m,q,path)=>{
  if(path.startsWith('/auth/'))return q+services[k]+path;
  if(allowedStudioRoute(k,path,'GET')||allowedStudioRoute(k,path,'POST')||(k==='project'&&path==='/api/generation-jobs/'))return q+prefix(k)+path;
  return m;
 });
 if(html)out=unifiedNavigation(out,services);
 return out;
}
function cookiesFor(k,raw){
 return String(raw||'').split(';').map(s=>s.trim()).filter(s=>cookieNames[k].has(s.split('=')[0])).join('; ');
}
function upstreamCookie(k,value){
 const name=value.split('=')[0];
 if(!cookieNames[k].has(name))return null;
 return value.replace(/;\s*(?:Domain|Path)=[^;]*/gi,'')+'; Path='+prefix(k)+'/';
}
function answer(res,status,error){
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(status===503?{'Retry-After':'5'}:{})});
 res.end(JSON.stringify({error,message:'Не удалось открыть сервис NEXORA. Повторите попытку.'}));
}
async function readLimited(body,limit){
 const chunks=[];let total=0;
 for await(const part of body){const b=Buffer.from(part);total+=b.length;if(total>limit)throw Object.assign(Error('limit'),{status:413});chunks.push(b);}
 return Buffer.concat(chunks,total);
}
const responseHeaders=['content-type','content-security-policy','referrer-policy','x-frame-options','content-disposition','retry-after'];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function waitingPage(res,k){
 const names={image:'Изображения',math:'Математика',text:'Текст',project:'Проекты'};
 res.writeHead(503,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Retry-After':'5','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"});
 res.end('<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="8"><title>NEXORA · Подключение студии</title><style>:root{color-scheme:light dark}body{font:16px system-ui,-apple-system,sans-serif;margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;box-sizing:border-box;background:#f8f7fc;color:#211b37}main{max-width:420px;text-align:center}svg{width:88px;height:88px;border-radius:22px;filter:drop-shadow(0 10px 24px #7656cf44)}a{display:inline-block;padding:12px 10px;color:inherit}p{line-height:1.55;opacity:.72}h1{font-size:clamp(25px,6vw,32px);letter-spacing:-.04em;margin:24px 0 8px}.progress{height:4px;width:144px;margin:24px auto;overflow:hidden;border-radius:8px;background:#a890cf55}.progress:after{content:"";display:block;width:45%;height:100%;border-radius:8px;background:#9471f0;animation:travel 1.5s ease-in-out infinite alternate}@keyframes travel{to{transform:translateX(122%)}}@media(prefers-color-scheme:dark){body{background:#171523;color:#f6f1ff}}@media(prefers-reduced-motion:reduce){.progress:after{animation:none;width:100%}}</style></head><body><main><svg viewBox="0 0 128 128" role="img" aria-label="NEXORA"><rect width="128" height="128" rx="28" fill="#17132d"/><path d="M39 88V40M89 40V88" fill="none" stroke="#7656cf" stroke-width="17" stroke-linecap="round"/><path d="M39 40L89 88" fill="none" stroke="#c4a7ff" stroke-width="17" stroke-linecap="round"/></svg><h1>Открываем '+names[k]+'</h1><div class="progress" role="status" aria-label="Подключение"></div><p>Студия запускается. Страница обновится автоматически через 8 секунд. Генерация ещё не началась.</p><a href="'+prefix(k)+'/">Повторить сейчас</a><a href="/">В лобби</a></main></body></html>');
}
// Mint only short-lived, studio-specific server-to-server credentials. Never
// forward the browser's lobby cookie or trust client-supplied identity headers.
export function studioAccountHeaders(k,account,env=process.env,clock=Date.now){
 if(!account?.id||!account?.sessionId)return null;
 if(k==='project'){
  const secret=String(env.NEXORA_CHAT_INTERNAL_TOKEN||'').trim();
  return secret.length>=32?{'x-nexora-chat-token':secret,'x-nexora-user-id':account.id,'x-nexora-session-id':account.sessionId}:null;
 }
 if(!['image','math','text'].includes(k))return null;
 const secret=String(k==='image'?(env.NEXORA_STUDIO_AUTH_TOKEN||env.NEXORA_IMAGE_RELAY_TOKEN||''):k==='math'?env.MATH_BRIDGE_TOKEN||'':env.TEXT_BRIDGE_TOKEN||'').trim();
 if(secret.length<32)return null;
 const expiry=clock()+300000;
 const value=Buffer.from(JSON.stringify({userId:account.id,sessionId:account.sessionId,...(k==='image'?{expiresAt:expiry}:{exp:expiry})})).toString('base64url');
 const sig=createHmac('sha256',secret).update((k==='image'?'image-studio-session-v1:':k+':session:')+value).digest('base64url');
 return {Cookie:(k==='image'?'nexora_image_session':'nx_'+k+'_session')+'='+value+'.'+sig};
}
function accountPage(html,k,account){
 const target='/auth/start?next='+encodeURIComponent(prefix(k)+'/');
 return String(html).replace(/(<a\b[^>]*\bclass=["'][^"']*\bnx-signin\b[^"']*["'][^>]*\bhref=)(["'])[^"']*\2([^>]*>)[\s\S]*?<\/a>/g,(_m,a,q,b)=>a+q+(account?.sessionId?'/':target)+q+(account?.sessionId?b.replace(/Войти в (?:NEXORA|NEXORA)/,'Аккаунт NEXORA'):b)+(account?.sessionId?'Аккаунт':'Войти')+'</a>');
}
export function createStudioGateway(services,{fetcher=fetch,wait=sleep,readAccount=null,verifyAccount=null,requireAccount=false,env=process.env}={}){
 return async function gateway(req,res,url,base){
  const match=/^\/studio\/(image|math|text|project)(\/.*)?$/.exec(url.pathname);
  if(!match)return false;
  const [,k,rawPath]=match,path=rawPath||'/';
  if(!rawPath){res.writeHead(308,{Location:prefix(k)+'/'+url.search,'Cache-Control':'no-store'});res.end();return true;}
  if(!allowedStudioRoute(k,path,req.method)||/%(?:2f|5c|00|2e)/i.test(req.url)||path.includes('\\')){answer(res,404,'not_found');return true;}
  const isPage=path==='/'||path==='/index.html';
  const pageGet=isPage&&req.method==='GET';
  const unavailable=(reason,status=502)=>{console.warn('[studio-gateway]',JSON.stringify({studio:k,path:isPage?'page':path,reason,status}));return pageGet?waitingPage(res,k):answer(res,status,reason);};
  const upstreamOrigin=services[k];
  if(!upstreamOrigin||new URL(upstreamOrigin).origin===new URL(base).origin){unavailable('studio_unavailable',503);return true;}
  const account=readAccount?.(req)||null;
  const needsIdentity=(req.method==='POST'&&writes[k].includes(path))||(k==='project'&&(path==='/api/me'||projectJob.test(path)));
  if(requireAccount&&needsIdentity){
   if(!account?.sessionId){res.writeHead(401,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify({error:'not_signed_in',message:'Войдите в NEXORA ID перед генерацией.',login:'/auth/start?next='+encodeURIComponent(prefix(k)+'/')}));return true;}
   try{await verifyAccount?.(account);}catch(e){answer(res,e.status===401?401:503,'session_unavailable');return true;}
   if(!studioAccountHeaders(k,account,env)){answer(res,503,'studio_auth_unavailable');return true;}
  }
  const incomingOrigin=req.headers.origin;
  if(req.method==='POST'&&(req.headers['sec-fetch-site']==='cross-site'||(incomingOrigin&&incomingOrigin!==new URL(base).origin))){answer(res,403,'cross_site_request');return true;}
  if(req.method==='POST'&&!String(req.headers['content-type']||'').toLowerCase().startsWith('application/json')){answer(res,415,'unsupported_media_type');return true;}
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),125000);
  const close=()=>{if(!res.writableEnded)controller.abort();};res.once('close',close);
  try{
   const headers={Accept:req.headers.accept||'*/*','Accept-Encoding':'identity'};
   if(isPage&&requireAccount)headers['x-nexora-gateway-view']='1';
   for(const name of ['content-type','x-nexora-job','x-nexora-job-poll'])if(typeof req.headers[name]==='string')headers[name]=req.headers[name];
   if(incomingOrigin)headers.Origin=upstreamOrigin;
   if(requireAccount){const identity=studioAccountHeaders(k,account,env);if(identity)Object.assign(headers,identity);}
   else{const cookie=cookiesFor(k,req.headers.cookie);if(cookie)headers.Cookie=cookie;}
   const body=req.method==='POST'?await readLimited(req,maxBody[k]):undefined;
   let upstream;
   // Only retry page navigation; never repeat a paid POST automatically.
   for(let attempt=0;attempt<(pageGet?3:1);attempt++){
    try{
     const signal=pageGet?AbortSignal.any([controller.signal,AbortSignal.timeout(16000)]):controller.signal;
     upstream=await fetcher(upstreamOrigin+path+url.search,{method:req.method,headers,body,redirect:'manual',signal});
     const type=upstream.headers.get('content-type')||'';
     if(!pageGet||(upstream.ok&&/^text\/html\b/i.test(type)))break;
     console.warn('[studio-gateway]',JSON.stringify({studio:k,attempt:attempt+1,status:upstream.status,type:type.slice(0,100)}));
     await upstream.body?.cancel();upstream=null;
    }catch(error){if(!pageGet)throw error;console.warn('[studio-gateway]',JSON.stringify({studio:k,attempt:attempt+1,reason:error.name}));}
    if(controller.signal.aborted)return true;
    if(attempt<2)await wait(1500*(attempt+1));
   }
   if(!upstream){unavailable('studio_warming',503);return true;}
   if(upstream.status>=300&&upstream.status<400){await upstream.body?.cancel();answer(res,502,'unexpected_redirect');return true;}
   const out={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
   for(const key of responseHeaders){const value=upstream.headers.get(key);if(value)out[key]=value;}
   const setCookies=(upstream.headers.getSetCookie?.()||[]).map(v=>upstreamCookie(k,v)).filter(Boolean);
   if(setCookies.length&&!requireAccount)out['Set-Cookie']=setCookies;
   const isScript=path.endsWith('.js'),isCSS=path.endsWith('.css');
   if(req.method==='HEAD'){res.writeHead(upstream.status,out);res.end();return true;}
   if(isPage||isScript||isCSS){
    const type=upstream.headers.get('content-type')||'';
    const valid=isPage?/^text\/html\b/i.test(type):isScript?/javascript|ecmascript/i.test(type):/^text\/css\b/i.test(type);
    if(!upstream.ok||!valid){await upstream.body?.cancel();unavailable('studio_unavailable');return true;}
    const raw=await readLimited(upstream.body,3*1024*1024);
    let changed=isCSS?raw:Buffer.from(studioSource(raw.toString('utf8'),k,services,{html:isPage}));
    if(isPage&&requireAccount)changed=Buffer.from(accountPage(changed.toString('utf8'),k,account));
    if(isPage)changed=Buffer.from(injectGenerationBalance(changed.toString('utf8')));
    if(isPage){
     // Preserve upstream restrictions; allow same-origin assistant frame after rebasing.
     if(out['content-security-policy'])out['content-security-policy']=out['content-security-policy'].replace(/frame-src\s+([^;]+)/,(_m,v)=>"frame-src 'self' "+v);
     else out['content-security-policy']="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-src 'self'; frame-ancestors 'none'; base-uri 'self'";
    }
    out['Content-Length']=changed.length;res.writeHead(upstream.status,out);res.end(changed);return true;
   }
   if(!/^application\/json\b/i.test(upstream.headers.get('content-type')||'')&&upstream.status!==204){await upstream.body?.cancel();answer(res,502,'invalid_upstream_response');return true;}
   res.writeHead(upstream.status,out);if(upstream.body)await pipeline(Readable.fromWeb(upstream.body),res);else res.end();return true;
  }catch(e){if(!res.headersSent&&!res.destroyed)unavailable(e.status===413?'request_too_large':'studio_unavailable',e.status===413?413:502);else if(!res.writableEnded)res.destroy();return true;}
  finally{clearTimeout(timer);res.off('close',close);}
 };
}