import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../public/earn.html',import.meta.url),'utf8');
const js=readFileSync(new URL('../public/quests.js',import.meta.url),'utf8');
const server=readFileSync(new URL('../server.js',import.meta.url),'utf8');
test('Telegram opens directly without waiting for reward API',()=>{
 assert.match(html,/<a id="telegram"[^>]+href="https:\/\/t\.me\/nexoratop"[^>]+target="_blank"[^>]+rel="noopener noreferrer"/);
 assert.doesNotMatch(html,/<form[^>]+action="\/api\/quests\/telegram"/);
 assert.doesNotMatch(js,/\$\('telegram'\)\.disabled/);
 assert.match(js,/keepalive:true/);
 assert.doesNotMatch(js,/preventDefault\(\).*telegram/);
});
test('Telegram reward keeps authenticated POST and returns JSON to the client',()=>{
 assert.match(js,/request\('\/api\/quests\/telegram',\{method:'POST',headers:\{Accept:'application\/json'\}/);
 assert.match(server,/if\(!account\?\.sessionId\)return accountRequired\(res\)/);
 assert.match(server,/action==='telegram'&&!String\(req\.headers\.accept\|\|''\)\.includes\('application\/json'\)/);
});
