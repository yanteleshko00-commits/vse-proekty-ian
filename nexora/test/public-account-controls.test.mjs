import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {publicAccountsEnabled,renderAccountControls} from '../public-account-controls.js';
const original=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
test('customer accounts only enabled on explicitly configured Render deployment',()=>{
 assert.equal(publicAccountsEnabled({RENDER:'true',NEXORA_PUBLIC_ACCOUNTS:'1'}),true);
 assert.equal(publicAccountsEnabled({RENDER:'true'}),false);
 assert.equal(publicAccountsEnabled({NEXORA_PUBLIC_ACCOUNTS:'1'}),false);
 assert.equal(renderAccountControls(original,false),original);
});
test('lobby renders customer OAuth navigation without old admin-only modal',()=>{
 const html=renderAccountControls(original,true);
 assert.match(html,/id="public-login-link" href="\/auth\/start"/);
 assert.match(html,/id="register-link" href="\/auth\/start\?mode=register"/);
 assert.doesNotMatch(html,/id="auth-backdrop"|id="registration-closed"|Вход для администратора|\/api\/admin-ticket|Подтвердить код/);
 assert.match(html,/id="logout-form"/);
 assert.match(html,/id="argosha-launcher"/);
 assert.match(html,/id="modal-close"/);
 assert.match(html,/nx-account-signed-in/);
});
