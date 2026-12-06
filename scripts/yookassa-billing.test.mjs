import test from 'node:test';
import assert from 'node:assert/strict';
import {createBilling,plans,verifyBillingReadiness} from '../nexora/yookassa-billing.js';
const user='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',order='33333333-3333-4333-8333-333333333333',id='44444444-4444-4444-8444-444444444444';
const authOrigin='https://auth.example';
function fixture(mode='test',overrides={}){
 const env={YOOKASSA_MODE:mode,YOOKASSA_SHOP_ID:'12345',YOOKASSA_SECRET_KEY:mode+'_fake',PAYMENT_WEBHOOK_SECRET:'x'.repeat(32),YOOKASSA_RETURN_ORIGIN:'https://project.example',YOOKASSA_LIVE_APPROVED:'1',...overrides};
 let payment, calls=[], grants=[];
 const billing=createBilling({env,authOrigin,fetchImpl:async(url,options)=>{
  calls.push({url,options});
  if(url===authOrigin+'/v1/internal/payments/grant'){grants.push(JSON.parse(options.body));return Response.json({ok:true,duplicate:grants.length>1});}
  if(options.method==='POST'){const d=JSON.parse(options.body);payment={id,status:'pending',paid:false,amount:d.amount,metadata:d.metadata,test:mode==='test',recipient:{account_id:'12345'},confirmation:{confirmation_url:'https://yoomoney.ru/checkout/test'}};}
  return Response.json(payment);
 }});
 return {billing,calls,grants,complete:()=>{payment.status='succeeded';payment.paid=true;},mutate:fn=>fn(payment)};
}
test('disabled by default and rejects wrong key mode',async()=>{
 for(const env of [{YOOKASSA_MODE:undefined},{YOOKASSA_SECRET_KEY:'live_fake'},{PAYMENT_WEBHOOK_SECRET:''}]){
 const f=fixture('test',env);assert.equal(f.billing.enabled,false);await assert.rejects(f.billing.create(user,'mini',order),{status:503});assert.equal(f.calls.length,0);}
 assert.equal(fixture('live',{YOOKASSA_LIVE_APPROVED:'0'}).billing.enabled,false);
});
test('server fixes exact package price and stable request idempotence',async()=>{
 for(const [name,p] of Object.entries(plans)){const f=fixture();await f.billing.create(user,name,order);await f.billing.create(user,name,order);const [a,b]=f.calls;assert.equal(a.options.headers['Idempotence-Key'],b.options.headers['Idempotence-Key']);assert.deepEqual(JSON.parse(a.options.body).amount,{value:p.amount,currency:'RUB'});}
 const f=fixture();await assert.rejects(f.billing.create(user,'constructor',order),{status:400});assert.equal(f.calls.length,0);
});
test('test payment cannot add usable credits',async()=>{
 const f=fixture();await f.billing.create(user,'pro',order);f.complete();await f.billing.webhook({type:'notification',event:'payment.succeeded',object:{id}});const r=await f.billing.status(user,id);assert.equal(r.credited,false);assert.equal(r.test,true);assert.equal(f.grants.length,0);
});
test('fake success notification cannot grant; verified repeated live delivery uses same grant id',async()=>{
 const f=fixture('live');await f.billing.create(user,'max',order);const body={type:'notification',event:'payment.succeeded',object:{id,status:'succeeded',paid:true}};await assert.rejects(f.billing.webhook(body),{status:503});assert.equal(f.grants.length,0);f.complete();await f.billing.webhook(body);await f.billing.webhook(body);assert.deepEqual(f.grants[0],f.grants[1]);assert.equal(f.grants[0].amountRub,499);
});
test('wrong account and tampered metadata are not credited',async()=>{
 const f=fixture('live');await f.billing.create(user,'mini',order);f.complete();await assert.rejects(f.billing.status(other,id),{status:404});f.mutate(p=>p.metadata.userId=other);await f.billing.webhook({type:'notification',event:'payment.succeeded',object:{id}});assert.equal(f.grants.length,0);
});
test('wrong amount, test flag or merchant never grants',async()=>{
 for(const mutate of [p=>p.amount.value='1.00',p=>p.test=true,p=>p.recipient.account_id='999']){
 const f=fixture('live');await f.billing.create(user,'mini',order);f.complete();f.mutate(mutate);await assert.rejects(f.billing.status(user,id),{status:404});assert.equal(f.grants.length,0);}
});
test('untrusted confirmation URL rejected',async()=>{
 const env={YOOKASSA_MODE:'test',YOOKASSA_SHOP_ID:'12345',YOOKASSA_SECRET_KEY:'test_fake',PAYMENT_WEBHOOK_SECRET:'x'.repeat(32),YOOKASSA_RETURN_ORIGIN:'https://project.example'};
 const b=createBilling({env,authOrigin,fetchImpl:async(_url,opt)=>{const d=JSON.parse(opt.body);return Response.json({id,status:'pending',paid:false,amount:d.amount,metadata:d.metadata,test:true,recipient:{account_id:'12345'},confirmation:{confirmation_url:'https://evil.example'}});}});await assert.rejects(b.create(user,'mini',order),{status:502});
});

test('live purchases are restricted to the designated owner',()=>{
 assert.equal(fixture('live').billing.canPurchase(user),false);
 const b=fixture('live',{YOOKASSA_PILOT_USER_ID:user}).billing;
 assert.equal(b.canPurchase(user),true);assert.equal(b.canPurchase(other),false);
});
test('public rollout allows every valid account only with explicit flag and live approval',()=>{
 const env={YOOKASSA_PUBLIC_PURCHASES:'1',YOOKASSA_PILOT_USER_ID:user};
 const b=fixture('live',env).billing;
 assert.equal(b.canPurchase(user),true);assert.equal(b.canPurchase(other),true);
 assert.equal(b.canPurchase(''),false);assert.equal(b.canPurchase(null),false);
 assert.equal(fixture('live',{...env,YOOKASSA_LIVE_APPROVED:'0'}).billing.canPurchase(other),false);
 assert.equal(fixture('live',{...env,YOOKASSA_PUBLIC_PURCHASES:'0'}).billing.canPurchase(other),false);
});
test('live preflight is read-only on provider and rejects unavailable grant authorization',async()=>{
 const env={YOOKASSA_MODE:'live',YOOKASSA_LIVE_APPROVED:'1',YOOKASSA_SHOP_ID:'12345',YOOKASSA_SECRET_KEY:'live_fake',PAYMENT_WEBHOOK_SECRET:'x'.repeat(32),YOOKASSA_RETURN_ORIGIN:'https://project.example',YOOKASSA_PILOT_USER_ID:user};
 let calls=[],authOK=false;
 const b=createBilling({env,authOrigin,fetchImpl:async(url,opt)=>{calls.push([url,opt.method,opt.body]);return url.startsWith(authOrigin)?Response.json({error:authOK?'invalid_payment_event':'payment_webhook_authentication_failed'},{status:authOK?400:401}):Response.json({items:[]});}});
 await assert.rejects(b.preflight(),{status:503});authOK=true;await b.preflight();
 assert.equal(calls[0][1],'GET');assert.equal(calls[0][2],undefined);assert.equal(calls[1][2],'{}');
});

test('startup readiness probes credentials without enabling checkout or creating payment',async()=>{
 const env={YOOKASSA_MODE:'disabled',YOOKASSA_READINESS_CHECK:'1',YOOKASSA_SHOP_ID:'12345',YOOKASSA_SECRET_KEY:'live_fake',PAYMENT_WEBHOOK_SECRET:'x'.repeat(32),YOOKASSA_RETURN_ORIGIN:'https://project.example'};
 const calls=[],logs=[];
 const fetchImpl=async(url,opt)=>{calls.push([url,opt.method,opt.body]);return url.startsWith(authOrigin)?Response.json({error:'invalid_payment_event'},{status:400}):Response.json({items:[]});};
 assert.equal(await verifyBillingReadiness({env,authOrigin,fetchImpl,log:x=>logs.push(x)}),true);
 assert.equal(createBilling({env,authOrigin}).enabled,false);
 assert.equal(calls.length,2);assert.equal(calls[0][1],'GET');assert.equal(calls[1][2],'{}');
 assert.equal(logs.join(' ').includes('live_fake'),false);
 assert.equal(await verifyBillingReadiness({env:{...env,YOOKASSA_READINESS_CHECK:'0'},authOrigin,fetchImpl}),null);
 assert.equal(calls.length,2);
});

test('readiness independently diagnoses both services without logging secrets or response bodies',async()=>{
 const env={YOOKASSA_MODE:'disabled',YOOKASSA_READINESS_CHECK:'1',YOOKASSA_SHOP_ID:'12345',YOOKASSA_SECRET_KEY:'live_fake',PAYMENT_WEBHOOK_SECRET:'x'.repeat(32),YOOKASSA_RETURN_ORIGIN:'https://project.example'};
 for(const [providerStatus,grantStatus,expected] of [[401,400,['provider=http_401','grant=ok']],[200,401,['provider=ok','grant=http_401']],[403,503,['provider=http_403','grant=http_503']]]){
  const calls=[],logs=[];
  const fetchImpl=async(url,opt)=>{calls.push([url,opt.method,opt.body]);return url.startsWith(authOrigin)?Response.json({error:grantStatus===400?'invalid_payment_event':'private_error_body'},{status:grantStatus}):Response.json({items:[],secret:'private_error_body'},{status:providerStatus});};
  assert.equal(await verifyBillingReadiness({env,authOrigin,fetchImpl,log:x=>logs.push(x)}),false);
  assert.equal(calls.length,2);
  assert.equal(calls[0][1],'GET');assert.equal(calls[1][2],'{}');
  for(const marker of expected)assert.ok(logs.some(x=>x.includes(marker)));
  assert.ok(!logs.join(' ').includes('private_error_body'));
  assert.ok(!logs.join(' ').includes(env.YOOKASSA_SECRET_KEY));
  assert.ok(!logs.join(' ').includes(env.PAYMENT_WEBHOOK_SECRET));
 }
});

test('guest project job owner stays identical across start and subsequent poll',async()=>{
 const {createProjectSecurity}=await import('../project-security.js');
 const sec=createProjectSecurity({authPublicUrl:'https://auth.example',oauthClientId:'project',sessionSecret:'test-only-secret'.repeat(4),sessionCookieName:'project_session',sessionTTL:3600,projectServiceKey:'test-only'.repeat(5),asyncRoute:fn=>fn});
 const cookies=[];
 const request={ip:'127.0.0.1',headers:{},get:()=>undefined,res:{cookie:(name,value)=>cookies.push({name,value})}};
 const owner=await sec.projectWorkAccount(request);
 const work=await sec.beginProjectWork(request);
 try{
  assert.equal(work.id,owner.user.id);
  assert.equal(cookies.length,1);
  const poll={...request,headers:{cookie:cookies[0].name+'='+encodeURIComponent(cookies[0].value)}};
  assert.equal((await sec.projectWorkAccount(poll)).user.id,work.id);
  const stranger={...request,headers:{}};
  assert.notEqual((await sec.projectWorkAccount(stranger)).user.id,work.id);
 }finally{await sec.endProjectWork(work,'failure');}
});

test('admin payment lookup is read-only and rejects forged buyer metadata',async()=>{
 const f=fixture('live');await f.billing.create(user,'pro',order);
 const pending=await f.billing.adminPayments(id);
 assert.equal(pending.items[0].userId,user);assert.equal(pending.items[0].paid,false);assert.equal(pending.items[0].status,'pending');assert.equal(pending.items[0].amount,'299.00');
 f.complete();f.mutate(p=>p.refunded_amount={value:'299.00',currency:'RUB'});
 const paid=await f.billing.adminPayments(id);
 assert.equal(paid.items[0].paid,true);assert.equal(paid.items[0].refundedAmount,'299.00');assert.equal(f.grants.length,0);
 assert.equal(Object.hasOwn(paid.items[0],'metadata'),false);
 f.mutate(p=>p.metadata.userId=other);
 await assert.rejects(f.billing.adminPayments(id),{status:404});assert.equal(f.grants.length,0);
});
