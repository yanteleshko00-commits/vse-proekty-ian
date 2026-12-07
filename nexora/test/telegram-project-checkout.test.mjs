import test from 'node:test';
import assert from 'node:assert/strict';
import {createTelegramProjectCheckout} from '../telegram-project-checkout.js';
const order={id:'11111111-1111-4111-8111-111111111111',userId:'22222222-2222-4222-8222-222222222222',projectId:'33333333-3333-4333-8333-333333333333'};
const id='44444444-4444-4444-8444-444444444444';
const env={NEXORA_TELEGRAM_PROJECT_CHECKOUT:'1',NEXORA_TELEGRAM_CHECKOUT_BOT:'TestNexoraBot',YOOKASSA_SHOP_ID:'12345',YOOKASSA_SECRET_KEY:'test_fake',YOOKASSA_MODE:'test',PAYMENT_WEBHOOK_SECRET:'test-only-secret-longer-than-32-characters'};
function setup(e=env){
 let saved,requests=[];
 const checkout=createTelegramProjectCheckout({env:e,fetcher:async(url,opt)=>{
  requests.push({url,opt});
  if(opt.method==='POST'){const b=JSON.parse(opt.body);saved={id,amount:b.amount,recipient:{account_id:'12345'},metadata:b.metadata,test:e.YOOKASSA_MODE==='test',status:'pending',paid:false,confirmation:{confirmation_url:'https://yoomoney.ru/pay'}};}
  return {ok:true,json:async()=>saved};
 }});
 return {checkout,requests,get payment(){return saved;}};
}
test('disabled by default and never charges',async()=>{const x=setup({...env,NEXORA_TELEGRAM_PROJECT_CHECKOUT:'0'});await assert.rejects(x.checkout.create(order));assert.equal(x.requests.length,0);});
test('exact price, redirect, stable idempotency, test money never unlocks',async()=>{const x=setup();const p=await x.checkout.create(order);assert.equal(p.confirmationUrl,'https://yoomoney.ru/pay');const b=JSON.parse(x.requests[0].opt.body);assert.deepEqual(b.amount,{value:'299.00',currency:'RUB'});assert.match(b.confirmation.return_url,/t\.me\/TestNexoraBot/);const sig=x.requests[0].opt.headers['Idempotence-Key'];await x.checkout.create(order);assert.equal(x.requests[1].opt.headers['Idempotence-Key'],sig);x.payment.status='succeeded';x.payment.paid=true;assert.equal((await x.checkout.create({...order,paymentId:id})).paid,false);assert.equal(x.requests[2].opt.method,'GET');});
test('live money unlocks only the exact unrefunded order',async()=>{const x=setup({...env,YOOKASSA_MODE:'live',YOOKASSA_SECRET_KEY:'live_fake',YOOKASSA_LIVE_APPROVED:'1'});await x.checkout.create(order);x.payment.status='succeeded';x.payment.paid=true;assert.equal((await x.checkout.status({...order,paymentId:id})).paid,true);await assert.rejects(x.checkout.status({...order,projectId:id,paymentId:id}),{status:403});x.payment.refunded_amount={value:'299.00',currency:'RUB'};assert.equal((await x.checkout.status({...order,paymentId:id})).paid,false);x.payment.amount.value='99.00';await assert.rejects(x.checkout.status({...order,paymentId:id}),{status:403});});
test('rejects foreign redirect',async()=>{const x=setup();await x.checkout.create(order);x.payment.confirmation.confirmation_url='https://yoomoney.ru.evil.example/pay';await assert.rejects(x.checkout.status({...order,paymentId:id}),{status:502});});
