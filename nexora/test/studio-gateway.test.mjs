import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createStudioGateway,unifiedNavigation,studioSource,allowedStudioRoute} from '../studio-gateway.js';

const services={image:'https://image.test',math:'https://math.test',text:'https://text.test',project:'https://project.test',lobby:'https://lobby.test',publicLobby:'https://public.test'};
test('all seven destinations use the lobby origin',()=>{
 const html=['image','math','project','lobby','chat','text','game'].map(k=>'<a data-tool="'+k+'" href="https://old.test/">x</a>').join('');
 const links=[...unifiedNavigation(html,services).matchAll(/href="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(links,['/studio/image/','/studio/math/','/studio/project/','/','/chat','/studio/text/','/game']);
 assert.equal(unifiedNavigation('<a href="https://evil.test/">x</a>',services),'<a href="https://evil.test/">x</a>');
});
test('prefix APIs, assets and analytics without changing shared dock or third-party links',()=>{
 const input='<script src="/assets/project-script-1.js?v=1"></script><script src="/nexora-app-dock.js?v=10"></script><a href="/auth/start">Login</a><script>fetch("/api/generation-jobs/"+id);fetch("/api/chat");</script>';
 const output=studioSource(input,'project',services,{html:true});
 assert.match(output,/\/studio\/project\/assets\/project-script-1\.js/);
 assert.match(output,/\/studio\/project\/api\/generation-jobs\//);
 assert.match(output,/\/studio\/project\/api\/chat/);
 assert.match(output,/href="https:\/\/project\.test\/auth\/start"/);
 assert.match(output,/src="\/nexora-app-dock\.js/);
 assert.equal(allowedStudioRoute('project','/api/nexora-chat/internal','POST'),false);
 assert.equal(allowedStudioRoute('image','/internal/alice/chat','POST'),false);
 assert.equal(allowedStudioRoute('project','/assets/../../server.js','GET'),false);
});
test('proxy forwards only permitted public endpoints, scoped cookies and job headers',async()=>{
 const calls=[];
 const handler=createStudioGateway(services,{fetcher:async(url,options)=>{
  calls.push({url,options});
  return new Response(JSON.stringify({ok:true}),{headers:{'content-type':'application/json','set-cookie':'projects_guest=abc; Path=/; HttpOnly; SameSite=Lax'}});
 }});
 const server=createServer(async(req,res)=>{const base='http://127.0.0.1:'+server.address().port;if(!await handler(req,res,new URL(req.url,base),base)){res.writeHead(404);res.end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  const result=await fetch(base+'/studio/project/api/chat',{method:'POST',headers:{'content-type':'application/json',origin:base,cookie:'nexora_admin=secret; nexora_session=secret; projects_guest=abc','x-nexora-job':'test'},body:'{}'});
  assert.equal(result.status,200);assert.equal(calls[0].url,'https://project.test/api/chat');assert.equal(calls[0].options.headers.Cookie,'projects_guest=abc');assert.equal(calls[0].options.headers['x-nexora-job'],'test');
  assert.match(result.headers.get('set-cookie'),/Path=\/studio\/project\//);
  assert.equal((await fetch(base+'/studio/project/internal/support-project/a')).status,404);
  assert.equal((await fetch(base+'/studio/math/api/solve',{method:'POST',headers:{'content-type':'application/json',origin:'https://evil.test'},body:'{}'})).status,403);
  assert.equal(calls.length,1);
 }finally{await new Promise(r=>server.close(r));}
});
