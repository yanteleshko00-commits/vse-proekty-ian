import test from 'node:test';
import assert from 'node:assert/strict';
import {createTelegramPublisher} from '../telegram-publisher.js';
test('Telegram MCP is closed to unauthorized callers; posting is explicit and channel-scoped',async()=>{
 const token='12345:'+ 'x'.repeat(35),key='k'.repeat(48),calls=[];
 const publisher=createTelegramPublisher({env:{TELEGRAM_BOT_TOKEN:token,NEXORA_TELEGRAM_MCP_KEY:key},now:()=>100000,fetcher:async(url,opts)=>{
  const method=url.split('/').pop(),body=JSON.parse(opts.body);calls.push({method,body});
  return {ok:true,status:200,json:async()=>({ok:true,result:method==='getMe'?{id:123,is_bot:true,username:'test_bot'}:method==='getChatMember'?{status:'administrator',can_post_messages:true}:{message_id:7}})};
 }});
 async function request(method,params,auth='Bearer '+key){
  let out;await publisher.handle({method:'POST',headers:{authorization:auth,'content-type':'application/json'}},{},new URL('https://example.test/telegram-mcp'),{readJson:async()=>({jsonrpc:'2.0',id:1,method,params}),send:(_res,status,body)=>{out={status,body:JSON.parse(body)}}});return out;
 }
 assert.equal((await request('tools/list',{},'')).status,401);
 assert.equal(calls.length,0);
 assert.equal((await request('tools/list')).body.result.tools.length,2);
 const status=await request('tools/call',{name:'channel_status',arguments:{}});assert.equal(JSON.parse(status.body.result.content[0].text).canPost,true);
 assert.equal(calls.length,2);
 for(const args of [{text:'Hello'},{text:'Hello',confirmed:true,chat_id:'@other'}]){
  assert.equal((await request('tools/call',{name:'publish_channel_post',arguments:args})).body.result.isError,true);
 }
 assert.equal(calls.length,2);
 const published=await request('tools/call',{name:'publish_channel_post',arguments:{text:'Hello',confirmed:true}});
 assert.equal(JSON.parse(published.body.result.content[0].text).url,'https://t.me/nexoratop/7');
 assert.equal(calls[2].body.chat_id,'@nexoratop');
 assert.equal((await request('tools/call',{name:'publish_channel_post',arguments:{text:'Again',confirmed:true}})).body.result.isError,true);
 assert.equal(calls.length,3);
});
