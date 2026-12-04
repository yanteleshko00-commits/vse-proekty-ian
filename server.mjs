import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

const app=express();
app.disable('x-powered-by');
app.use(express.json({limit:'64kb'}));
const OWNER='yanteleshko00-commits';
const allowed=new Set(['vse-proekty-ian','ecosystem-auth-service','my-site']);
const key=process.env.MCP_ACCESS_KEY || '';
const token=process.env.GITHUB_TOKEN || '';
const ready=()=>key.length>=32 && /^github_pat_[A-Za-z0-9_]+$/.test(token);
const same=(a,b)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length && timingSafeEqual(x,y);};
const safePath=(p)=>{if(!p)return ''; const parts=p.split('/');if(parts.some(x=>!x||x==='.'||x==='..'||/^[.](env|git)([.]|$)/i.test(x)||/[\\\x00-\x1f]/.test(x)||/^(id_rsa|id_ed25519|credentials\.json)$/i.test(x)||/\.(pem|key|p12)$/i.test(x)))throw Error('Path not allowed');return parts.map(encodeURIComponent).join('/');};
async function gh(path, params={}){
 const url=new URL('https://api.github.com'+path);
 for(const [k,v] of Object.entries(params))if(v!==undefined)url.searchParams.set(k,v);
 const res=await fetch(url,{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'NEXORA-readonly-mcp'},redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error('GitHub API status '+res.status);
 const raw=await res.text();if(raw.length>2500000)throw Error('GitHub response too large');return JSON.parse(raw);
}
const base=(repo)=>{if(!allowed.has(repo))throw Error('Repository not allowed');return '/repos/'+OWNER+'/'+repo;};
const result=(v)=>({content:[{type:'text',text:typeof v==='string'?v:JSON.stringify(v)}]});
const wrap=(f)=>async(args)=>{try{return result(await f(args));}catch(e){return {isError:true,content:[{type:'text',text:/^(GitHub API status \d+|Path not allowed|Repository not allowed|GitHub response too large|File too large or not text|Not a directory)$/.test(e.message)?e.message:'Request failed'}]};}};
function makeServer(){
 const s=new McpServer({name:'nexora-github-readonly',version:'1.0.0'});
 const repo=z.enum([...allowed]);const ref=z.string().max(200).optional();
 const annotations={readOnlyHint:true,destructiveHint:false,openWorldHint:true,idempotentHint:true};
 s.registerTool('list_repositories',{description:'List allowed repositories accessible to the configured GitHub token.',inputSchema:{},annotations},wrap(async()=>{const out=[];for(const name of allowed){try{const r=await gh(base(name));out.push({name:r.full_name,default_branch:r.default_branch,description:r.description});}catch{}}return out;}));
 s.registerTool('list_directory',{description:'List files and folders in an allowed GitHub repository.',inputSchema:{repo,path:z.string().max(500).optional(),ref},annotations},wrap(async(a)=>{const r=await gh(base(a.repo)+'/contents/'+safePath(a.path||''),{ref:a.ref});if(!Array.isArray(r))throw Error('Not a directory');return r.slice(0,500).filter(x=>{try{safePath(x.path);return true;}catch{return false;}}).map(x=>({path:x.path,type:x.type,size:x.size}));}));
 s.registerTool('read_file',{description:'Read a UTF-8 source file, up to 100 KB, from an allowed GitHub repository.',inputSchema:{repo,path:z.string().min(1).max(500),ref},annotations},wrap(async(a)=>{const r=await gh(base(a.repo)+'/contents/'+safePath(a.path),{ref:a.ref});if(r.type!=='file'||r.size>100000||r.encoding!=='base64')throw Error('File too large or not text');const b=Buffer.from(r.content,'base64');if(b.includes(0)||b.length>100000)throw Error('File too large or not text');return {path:r.path,sha:r.sha,text:b.toString('utf8')};}));
 s.registerTool('list_pull_requests',{description:'List recent pull requests in an allowed repository.',inputSchema:{repo,state:z.enum(['open','closed','all']).optional()},annotations},wrap(async(a)=>(await gh(base(a.repo)+'/pulls',{state:a.state||'open',per_page:20})).map(x=>({number:x.number,title:x.title,state:x.state,url:x.html_url,head:x.head?.ref,base:x.base?.ref}))));
 return s;
}
app.get('/healthz',(_req,res)=>res.json({status:'ok',configured:ready()}));
app.get('/',(_req,res)=>res.json({service:'NEXORA GitHub read-only MCP',endpoint:'/mcp'}));
app.all('/mcp',async(req,res)=>{
 res.set('Cache-Control','no-store');
 if(req.headers.origin && req.headers.origin!=='https://claude.ai')return res.status(403).json({error:'Origin not allowed'});
 if(!ready())return res.status(503).json({error:'Service not configured'});
 const supplied=req.get('X-Nexora-Key')||'';
 if(!same(supplied,key))return res.status(403).json({error:'Forbidden'});
 if(req.method!=='POST')return res.status(405).set('Allow','POST').json({jsonrpc:'2.0',error:{code:-32000,message:'Method not allowed'},id:null});
 const s=makeServer();const t=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
 res.on('close',()=>{void t.close().catch(()=>{});void s.close().catch(()=>{});});
 try{await s.connect(t);await t.handleRequest(req,res,req.body);}catch{if(!res.headersSent)res.status(500).json({jsonrpc:'2.0',error:{code:-32603,message:'Internal error'},id:null});}
});
app.use((_err,_req,res,_next)=>res.status(400).json({error:'Invalid request'}));
app.listen(Number(process.env.PORT)||10000,'0.0.0.0',()=>console.log('NEXORA MCP listening'));
