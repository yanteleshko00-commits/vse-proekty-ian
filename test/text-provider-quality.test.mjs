import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

test('text bridge uses a bounded fallback when provider output ignores language or length',async(t)=>{
  const token='offline-fixture-token-not-a-real-secret';
  const config={
    TEXT_BRIDGE_TOKEN:token, OPENROUTER_API_KEY:'fake', GROQ_API_KEY:'fake',
    TEXT_OPENROUTER_MODEL:'offline-fixture',TEXT_OPENROUTER_FALLBACK_MODEL:'offline-fixture',
    DEEPSEEK_API_KEY:'', MUSE_API_KEY:'', MUSE_AI_API_KEY:''
  };
  const previous=Object.fromEntries(Object.keys(config).map(key=>[key,process.env[key]]));
  Object.assign(process.env,config);
  t.after(()=>{for(const [key,value] of Object.entries(previous))if(value===undefined)delete process.env[key];else process.env[key]=value;});
  const {textBridge}=await import('../nexora/text-bridge.js');
  const longEnglish=('Strong arguments start with evidence that readers can evaluate. '+
    'Clear explanations connect a claim with a specific example. '+
    'Use a relevant fact to establish a foundation. '+
    'Explain why the fact supports your position. '+
    'Finally, acknowledge one limitation and describe a sensible next step. Keep the wording accessible.');
  const alternateRussian='Подготовка аргумента начинается с надёжного источника и проверки приведённых фактов.';
  const moderateDraft=longEnglish.split(' ').slice(0,39).join(' ')+'.';
  const cases=[
    {targetWords:50, first:alternateRussian,second:longEnglish,expected:longEnglish},
    {targetWords:50, first:'Clear writing connects every claim with reliable evidence.',second:longEnglish,expected:longEnglish},
    {targetWords:50, first:moderateDraft,second:longEnglish,expected:longEnglish},
    {targetWords:120, first:longEnglish,second:'This shorter answer offers even less detail about the topic.',expected:longEnglish}
  ];
  for(const [index,entry] of cases.entries()){
    const calls=[];
    const mock=t.mock.method(globalThis,'fetch',async(url)=>{
      calls.push(url);
      assert.match(url,/^https:\/\/(?:openrouter\.ai|api\.groq\.com)\//);
      return Response.json({choices:[{finish_reason:'stop',message:{content:calls.length===1?entry.first:entry.second}}]});
    });
    const req=Readable.from([Buffer.from(JSON.stringify({topic:'How to write a persuasive essay',language:'en',targetWords:entry.targetWords}))]);
    req.headers={'content-type':'application/json','x-nexora-text-key':token};
    let status, result;
    await textBridge(req,{writeHead(code){status=code},end(body){result=JSON.parse(body)}});
    mock.mock.restore();
    assert.equal(status,200);
    assert.equal(result.text,entry.expected);
    assert.equal(result.wordCountWithinTarget,index<3);
    assert.equal(calls.length,2);
  }
});
