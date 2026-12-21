// Remove presentation metadata, not meaningful references to a class in the topic.
const grade = String.raw`(?:\d{1,2}(?:[-‑–]?(?:й|го|ый|е|х))?)(?:\s*[-–]\s*\d{1,2}(?:[-‑–]?(?:й|го|х))?)?\s*класс(?:а|ов|е|ы)?`;
const gradeLabel = String.raw`(?:для\s+(?:(?:учеников|учащихся|школьников)\s+)?${grade}|уровень\s*[:—-]?\s*${grade})`;
const standalone = new RegExp(String.raw`^\s*[\[(]?\s*${gradeLabel}\s*[\])]?\s*[.!]?\s*$`,'iu');
const suffix = new RegExp(String.raw`(?:\s*[\[(]\s*${gradeLabel}\s*[\])]|\s*[—–|:]\s*${gradeLabel})\s*[.!]?\s*$`,'iu');
const generic = new RegExp(String.raw`^(?:(?:индивидуальный|учебный|школьный)\s+)?(?:проект|презентация|памятка|буклет|текст защиты)\s+${gradeLabel}\s*[.!]?\s*$`,'iu');
export function stripGradeLabel(text){
 if(typeof text!=='string')return text;
 if(standalone.test(text)||generic.test(text))return '';
 return text.replace(suffix,'').trim();
}
export function normalizeDefenseSpeech(value){
 if(typeof value!=='string')return '';
 return value.replace(/\r\n/g,'\n').split('\n').map(line=>{
  const s=line.trim();
  if(/^(?:#{1,6}\s*)?(?:текст (?:устной )?защиты|речь для защиты|выступление|сценарий выступления)\s*[:.]?$/iu.test(s))return '';
  return stripGradeLabel(s);
 }).join('\n').replace(/\n{3,}/g,'\n\n').trim();
}
export function defenseSpeechIssues(value){
 const speech=normalizeDefenseSpeech(value);
 const issues=[];
 const words=speech.match(/[\p{L}\p{N}]+(?:[-‑][\p{L}\p{N}]+)*/gu)||[];
 if(words.length<180||words.length>850)issues.push('Речь должна быть полноценным устным выступлением, а не кратким пересказом.');
 if(!/(?:здравствуйте|добрый день|доброе утро|уважаем(?:ые|ая|ый))/iu.test(speech.slice(0,250)))issues.push('Нет естественного приветствия.');
 if(!/(?:благодарю за внимание|спасибо за внимание|готов(?:а)? ответить на вопросы)/iu.test(speech.slice(-350)))issues.push('Нет завершения выступления.');
 if(/(?:настройках release|модель luna получает|после успешной оплаты|система генерирует слайды|html превращается в pdf|заявка попадает в очередь|файлы без блюра|бот отправляет материалы)/iu.test(speech))issues.push('В речи есть служебное описание генератора вместо защиты проекта.');
 if(/(?:^|\n)\s*(?:#{1,6}\s*)?(?:слайд\s+\d+|введение|теоретическая часть|практическая часть|заключение)\s*[:.]?\s*(?:\n|$)/iu.test(speech))issues.push('Речь содержит отдельные заголовки вместо связного выступления.');
 return issues;
}
