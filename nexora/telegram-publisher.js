import {timingSafeEqual} from 'node:crypto';
import {createGithubPublisherAuth} from './telegram-github-auth.js';
const CHANNEL='@nexoratop';
const methods=new Set(['getMe','getChatMember','sendMessage']);
const tools=[
 {name:'channel_status',description:'Read-only: check bot identity and posting permission in @nexoratop.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,openWorldHint:true}},
 {name:'publish_channel_post',description:'Publish exact user-approved plain text to the public NEXALVI Telegram channel @nexoratop. Never call without explicit user authorization to publish this text.',inputSchema:{type:'object',properties:{text:{type:'string',minLength:1,maxLength:4096},confirmed:{type:'boolean',description:'True only after user approved publication'}},required:['text','confirmed'],additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:true}}
];
export function createTelegramPublisher({env=process.env,fetcher=fetch,now=Date.now}={}){
 let lastPost=-Infinity,busy=false;
 const authorizeGithub=createGithubPublisherAuth({fetcher,now});
 const token=String(env.TELEGRAM_BOT_TOKEN||'').trim(),key=String(env.NEXORA_TELEGRAM_MCP_KEY||'').trim();
 const configured=()=>/^\d+:[A-Za-z0-9_-]{20,}$/.test(token);
 async function telegram(method,body={}){
  if(!configured())throw Error('bot_not_configured');
  if(!methods.has(method))throw Error('invalid_method');
  let r;try{r=await fetcher('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(10000)});}catch{throw Error('telegram_network_error');}
  const data=await r.json().catch(()=>null);
  if(!r.ok||data?.ok!==true)throw Error('telegram_http_'+r.status);
  return data.result;
 }
 async function status(){
  const bot=await telegram('getMe');
  if(bot?.is_bot!==true||!Number.isSafeInteger(bot.id))throw Error('invalid_bot_response');
  const member=await telegram('getChatMember',{chat_id:CHANNEL,user_id:bot.id});
  return {channel:CHANNEL,bot:bot.username,canPost:member?.status==='administrator'&&member?.can_post_messages===true};
 }
 const result=(data,isError=false)=>({content:[{type:'text',text:JSON.stringify(data)}],...(isError?{isError:true}:{})});
 async function call(name,args){
  if(name==='channel_status')return result(await status());
  if(name!=='publish_channel_post')return result({error:'unknown_tool'},true);
  if(args?.confirmed!==true||typeof args.text!=='string'||!args.text.trim()||args.text.length>4096||Object.keys(args).some(k=>!['text','confirmed'].includes(k)))return result({error:'explicit_confirmation_and_valid_text_required'},true);
  if(busy||now()-lastPost<30000)return result({error:'publish_rate_limited'},true);
  busy=true;lastPost=now();
  try{
   const sent=await telegram('sendMessage',{chat_id:CHANNEL,text:args.text,link_preview_options:{is_disabled:true}});
   if(!Number.isSafeInteger(sent?.message_id)||sent.message_id<=0)throw Error('unconfirmed_send');
   return result({published:true,channel:CHANNEL,messageId:sent.message_id,url:'https://t.me/nexoratop/'+sent.message_id});
  }finally{busy=false;}
 }
 async function handle(req,res,url,{readJson,send}){
  if(!['/telegram-mcp','/telegram-github'].includes(url.pathname))return false;
  const github=url.pathname==='/telegram-github';
  const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  const reply=(status,data,extra={})=>{send(res,status,data===undefined?'':JSON.stringify(data),{...headers,...extra});return true;};
  if(!github&&key.length<32)return reply(503,{error:'publisher_not_configured'});
  const auth=String(req.headers.authorization||''),expected='Bearer '+key;
  if(github?!await authorizeGithub(auth):(Buffer.byteLength(auth)!==Buffer.byteLength(expected)||!timingSafeEqual(Buffer.from(auth),Buffer.from(expected))))return reply(401,{error:'unauthorized'},{'WWW-Authenticate':'Bearer'});
  if(req.headers.origin)return reply(403,{error:'origin_not_allowed'});
  if(req.method!=='POST')return reply(405,{error:'method_not_allowed'},{Allow:'POST'});
  if(!/^application\/json(?:;|$)/i.test(String(req.headers['content-type']||'')))return reply(415,{error:'json_required'});
  let msg;try{msg=await readJson(req,24000);}catch{return reply(400,{jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}});}
  if(!msg||Array.isArray(msg)||msg.jsonrpc!=='2.0'||typeof msg.method!=='string')return reply(400,{jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid request'}});
  if(!Object.hasOwn(msg,'id'))return reply(202);
  if(typeof msg.id!=='string'&&typeof msg.id!=='number')return reply(400,{jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid id'}});
  const done=data=>reply(200,{jsonrpc:'2.0',id:msg.id,result:data});
  if(msg.method==='initialize')return done({protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(msg.params?.protocolVersion)?msg.params.protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'nexora-telegram',version:'1.0.0'}});
  if(msg.method==='ping')return done({});
  if(msg.method==='tools/list')return done({tools});
  if(msg.method==='tools/call'){
   try{return done(await call(msg.params?.name,msg.params?.arguments||{}));}
   catch(e){return done(result({error:/^(bot_not_configured|telegram_network_error|telegram_http_\d+|invalid_bot_response|unconfirmed_send)$/.test(e.message)?e.message:'telegram_unavailable',note:'Publication not confirmed. Check the channel before retrying.'},true));}
  }
  return reply(200,{jsonrpc:'2.0',id:msg.id,error:{code:-32601,message:'Method not found'}});
 }
 return {handle,status,configured};
}
