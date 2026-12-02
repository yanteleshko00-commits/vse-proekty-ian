import test from 'node:test';
import assert from 'node:assert/strict';
import { assessTextResult } from '../nexora/text-engine.js';
import { parseMathResponse } from '../nexora/math-response.js';
import { presentationQueryKey } from '../presentation-query.js';
import { imageResultMetadata } from '../nexora-image-studio/image-result.js';

test('English text rejects a clearly Russian output while neutral snippets remain allowed',()=>{
  assert.equal(assessTextResult('Здесь приведён достаточно длинный пример ответа полностью на русском языке.',{language:'en'}).wrongLanguage,true);
  assert.equal(assessTextResult('The title should stay in English; здесь только короткая цитата.',{language:'en'}).wrongLanguage,false);
  assert.equal(assessTextResult('This is a full English paragraph that clearly does not follow the requested language.',{language:'ru'}).wrongLanguage,true);
  assert.equal(assessTextResult('NEXORA Studio',{language:'ru'}).wrongLanguage,false);
});
test('text counts words and warns about deviations without padding proofreading',()=>{
  const exact=Array.from({length:50},()=> 'слово').join(' ');
  assert.equal(assessTextResult(exact,{language:'ru',targetWords:50}).wordCountWithinTarget,true);
  assert.equal(assessTextResult(exact,{language:'ru',targetWords:70}).wordCountWithinTarget,false);
  assert.equal(assessTextResult(exact,{language:'ru',targetWords:70,action:'proofread'}).wordCountWithinTarget,null);
});
test('math independently verifies integer roots and rejects missing or wrong roots',()=>{
  const sample=(answer)=>JSON.stringify({answer,steps:[{text:'Используем теорему Виета.'}]});
  const problem='Реши квадратное уравнение: x² − 5x + 6 = 0';
  assert.match(parseMathResponse('<think>draft</think>'+sample('x₁ = 3; x₂ = 2'),'algebra',problem).verification,/при x = 2.*при x = 3/u);
  assert.throws(()=>parseMathResponse(sample('x1 = 2; x2 = 4'),'algebra',problem),{code:'incorrect_integer_quadratic'});
  assert.throws(()=>parseMathResponse(sample('x = 2'),'algebra',problem),{code:'incorrect_integer_quadratic'});
  assert.doesNotThrow(()=>parseMathResponse(sample('x = 2'),'algebra','x² − 5x + 6 = 0, x < 3'));
  assert.match(parseMathResponse(sample('x = 2'),'algebra','x² - 4x + 4 = 0').verification,/при x = 2/u);
  assert.throws(()=>parseMathResponse('{"needs_clarification":true}','other','условие'),/incomplete_ai_solution/);
});
test('presentation query duplicates cannot be fixed by slide numbers or word order',()=>{
  assert.equal(presentationQueryKey('Solar system classroom photo slide 1'),presentationQueryKey('classroom — solar system, distinct scene 9'));
  assert.notEqual(presentationQueryKey('Solar system classroom'),presentationQueryKey('Orbit of Saturn telescope'));
  assert.equal(presentationQueryKey('editorial stock photo, slide 3'), '');
});
test('image preview metadata checks actual container and requested orientation',()=>{
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9xQAAAAASUVORK5CYII=';
  const image='data:image/png;base64,'+png;
  assert.deepEqual(imageResultMetadata(image,'square'),{mime:'image/png',width:1,height:1,requestedRatio:'square',ratioMatched:true});
  assert.equal(imageResultMetadata(image,'wide').ratioMatched,false);
  assert.equal(imageResultMetadata(image.slice(0,-12),'square'),null);
  assert.equal(imageResultMetadata(image.replace('image/png','image/jpeg'),'square'),null);
  assert.equal(imageResultMetadata(image+'=','square'),null);
});
