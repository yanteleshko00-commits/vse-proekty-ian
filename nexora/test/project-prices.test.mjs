import test from 'node:test';
import assert from 'node:assert/strict';
import {projectPrices} from '../project-prices.js';
import {plans} from '../yookassa-billing.js';
import {readFileSync} from 'node:fs';
test('separate project prices preserve generation package prices',()=>{
 assert.deepEqual(projectPrices,{web:300,telegram:299});
 assert.deepEqual(Object.values(plans).map(p=>p.amount),['99.00','299.00','499.00']);
 for(const file of ['../../public/index.html','../public/index.html']) assert.ok(readFileSync(new URL(file,import.meta.url),'utf8').includes('300 ₽'));
});
