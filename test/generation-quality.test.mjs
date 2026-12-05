import test from 'node:test';
import assert from 'node:assert/strict';
import { assessTextResult, normalizeTextRequest, buildTextPrompt } from '../nexora/text-engine.js';
import { parseMathResponse } from '../nexora/math-response.js';
import { presentationQueryKey } from '../presentation-query.js';
import sharp from 'sharp';
import { frameGeneratedImage, buildImagePrompt } from '../nexora-image-studio/image-framing.js';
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

test('a short rewrite can specify a 45-word target and preserves its source restrictions',()=>{
  const params=normalizeTextRequest({action:'rewrite',format:'email',source:'Выставка 15 мая в 17:30.',targetWords:45});
  assert.equal(params.targetWords,45);
  const prompt=buildTextPrompt(params);
  assert.match(prompt,/45 слов/);
  assert.match(prompt,/даты, время/);
  assert.match(prompt,/выдуманного человека или должности/);
});

test('math checks the denominator before accepting the cancelled equation root',()=>{
  const sample=answer=>JSON.stringify({answer,steps:[{text:'Раскладываем числитель на множители.'}]});
  const excluded='Реши (x²-9)/(x-3)=6';
  assert.throws(()=>parseMathResponse(sample('x = 3'),'algebra',excluded),{code:'incorrect_rational_solution'});
  assert.match(parseMathResponse(sample('Корней нет'),'algebra',excluded).verification,/знаменатель в ноль/);
  const permitted='(x²-9)/(x+3)=6';
  assert.match(parseMathResponse(sample('x = 9'),'algebra',permitted).verification,/ОДЗ: x ≠ -3/);
  assert.throws(()=>parseMathResponse(sample('Корней нет'),'algebra',permitted),{code:'incorrect_rational_solution'});
  assert.doesNotThrow(()=>parseMathResponse(sample('x = 3'),'algebra',excluded+' на выбранном промежутке'));
});

test('moderate ratio differences crop to the chosen format without enlarging the image',async()=>{
  const create=(width,height)=>sharp({create:{width,height,channels:3,background:'#999'}}).jpeg().toBuffer();
  const dataUrl=async (width,height)=>'data:image/jpeg;base64,'+(await create(width,height)).toString('base64');
  const source=await dataUrl(1216,832);
  const cropped=await frameGeneratedImage(source,imageResultMetadata(source,'wide'));
  assert.equal(cropped.metadata.width,1216);
  assert.equal(cropped.metadata.height,684);
  assert.equal(cropped.metadata.framing,'center_crop');
  assert.equal(cropped.metadata.ratioMatched,true);
  const tooFar=await dataUrl(400,400);
  const preserved=await frameGeneratedImage(tooFar,imageResultMetadata(tooFar,'vertical'));
  assert.equal(preserved.image,tooFar);
  assert.equal(preserved.metadata.ratioMatched,false);
  assert.match(buildImagePrompt({prompt:'Two pears',style:'Photo',ratio:'wide'}),/Canvas: 16:9/);
  assert.match(buildImagePrompt({prompt:'Change the cup',style:'Photo',ratio:'square',editing:true}),/preserve everything else/);
});
