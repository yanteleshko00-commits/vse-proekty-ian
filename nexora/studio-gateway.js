// Fixed-destination same-origin gateway for the four public studios.
// Never forwards arbitrary URLs, internal/admin routes, or lobby credentials.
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
 if(method==='POST')return writes[k].includes(path)||path==='/api/visitors/ping';
 if(method!=='GET'&&method!=='HEAD')return false;
 return path==='/'||path==='/index.html'||path==='/health'||path==='/nexora-visitors.js'||(k==='project'&&(projectReads.includes(path)||projectJob.test(path)||asset.test(path)));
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
 return String(html).replace(/(<a\b[^>]*\bdata-tool=(["'])(image|math|project|lobby|chat|text|game)\2[^>]*\bhref=)(["'])[^"']*\4/g,(_m,a,_q,k,q)=>a+q+destinations[k]+q)
 .replace(/(\b(?:href|src|data-src)=)(["'])(https?:\/\/[^"']+)\2/g,(_m,a,q,v)=>a+q+safeLink(v,services)+q);
}
// Only known local API/static references are rewritten. Root shared branding/dock stay local.
export function studioSource(source,k,services,{html=false}={}){
 let out=String(source).replace(/(["'`])(\/(?!\/)(?:api\/[a-zA-Z0-9_./-]+|assets\/[a-zA-Z0-9_.-]+|health|nexora-visitors\.js|auth\/(?:start|logout)))(?=[?"'`])/g,(m,q,path)=>{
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
export function createStudioGateway(services,{fetcher=fetch}={}){
 return async function gateway(req,res,url,base){
  const match=/^\/studio\/(image|math|text|project)(\/.*)?$/.exec(url.pathname);
  if(!match)return false;
  const [,k,rawPath]=match,path=rawPath||'/';
  if(!rawPath){res.writeHead(308,{Location:prefix(k)+'/'+url.search,'Cache-Control':'no-store'});res.end();return true;}
  if(!allowedStudioRoute(k,path,req.method)||/%(?:2f|5c|00|2e)/i.test(req.url)||path.includes('\\')){answer(res,404,'not_found');return true;}
  const upstreamOrigin=services[k];
  if(!upstreamOrigin||new URL(upstreamOrigin).origin===new URL(base).origin){answer(res,503,'studio_unavailable');return true;}
  const incomingOrigin=req.headers.origin;
  if(req.method==='POST'&&(req.headers['sec-fetch-site']==='cross-site'||(incomingOrigin&&incomingOrigin!==new URL(base).origin))){answer(res,403,'cross_site_request');return true;}
  if(req.method==='POST'&&!String(req.headers['content-type']||'').toLowerCase().startsWith('application/json')){answer(res,415,'unsupported_media_type');return true;}
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),125000);
  const close=()=>{if(!res.writableEnded)controller.abort();};res.once('close',close);
  try{
   const headers={Accept:req.headers.accept||'*/*','Accept-Encoding':'identity'};
   for(const name of ['content-type','x-nexora-job','x-nexora-job-poll'])if(typeof req.headers[name]==='string')headers[name]=req.headers[name];
   if(incomingOrigin)headers.Origin=upstreamOrigin;
   const cookie=cookiesFor(k,req.headers.cookie);if(cookie)headers.Cookie=cookie;
   const body=req.method==='POST'?await readLimited(req,maxBody[k]):undefined;
   const upstream=await fetcher(upstreamOrigin+path+url.search,{method:req.method,headers,body,redirect:'manual',signal:controller.signal});
   if(upstream.status>=300&&upstream.status<400){await upstream.body?.cancel();answer(res,502,'unexpected_redirect');return true;}
   const out={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
   for(const key of responseHeaders){const value=upstream.headers.get(key);if(value)out[key]=value;}
   const setCookies=(upstream.headers.getSetCookie?.()||[]).map(v=>upstreamCookie(k,v)).filter(Boolean);
   if(setCookies.length)out['Set-Cookie']=setCookies;
   const isPage=path==='/'||path==='/index.html',isScript=path.endsWith('.js'),isCSS=path.endsWith('.css');
   if(req.method==='HEAD'){res.writeHead(upstream.status,out);res.end();return true;}
   if(isPage||isScript||isCSS){
    const type=upstream.headers.get('content-type')||'';
    const valid=isPage?/^text\/html\b/i.test(type):isScript?/javascript|ecmascript/i.test(type):/^text\/css\b/i.test(type);
    if(!upstream.ok||!valid){await upstream.body?.cancel();answer(res,502,'studio_unavailable');return true;}
    const raw=await readLimited(upstream.body,3*1024*1024);
    const changed=isCSS?raw:Buffer.from(studioSource(raw.toString('utf8'),k,services,{html:isPage}));
    if(isPage){
     // Preserve upstream restrictions; allow same-origin assistant frame after rebasing.
     if(out['content-security-policy'])out['content-security-policy']=out['content-security-policy'].replace(/frame-src\s+([^;]+)/,(_m,v)=>"frame-src 'self' "+v);
     else out['content-security-policy']="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-src 'self'; frame-ancestors 'none'; base-uri 'self'";
    }
    out['Content-Length']=changed.length;res.writeHead(upstream.status,out);res.end(changed);return true;
   }
   if(!/^application\/json\b/i.test(upstream.headers.get('content-type')||'')&&upstream.status!==204){await upstream.body?.cancel();answer(res,502,'invalid_upstream_response');return true;}
   res.writeHead(upstream.status,out);if(upstream.body)await pipeline(Readable.fromWeb(upstream.body),res);else res.end();return true;
  }catch(e){if(!res.headersSent&&!res.destroyed)answer(res,e.status===413?413:502,e.status===413?'request_too_large':'studio_unavailable');else if(!res.writableEnded)res.destroy();return true;}
  finally{clearTimeout(timer);res.off('close',close);}
 };
}
