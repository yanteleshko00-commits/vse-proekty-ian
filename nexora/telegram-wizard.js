// In-chat wizard. Every choice is tied to a single step and cannot be replayed.
import {randomBytes} from 'node:crypto';
const pick=(key,label,options)=>({key,label,options});
const entry=(key,label,max,optional=false)=>({key,label,max,optional});
const choices=(...pairs)=>pairs.map(([label,value])=>({label,value}));
const slides=pick('slidesCount','Сколько слайдов нужно?',choices(['7',7],['10',10],['12',12],['15',15],['20',20]));
const design=pick('style','Какое оформление предпочитаете?',choices(['Современное','современный минимализм'],['Учебное','строгий учебный стиль'],['Яркое','яркое оформление'],['На выбор ИИ','']));
const requirements=entry('extraRequirements','Есть дополнительные требования? Напишите их или нажмите «Пропустить».',1200,true);
const author=[entry('firstName','Имя автора (необязательно).',60,true),entry('lastName','Фамилия автора (необязательно).',60,true),entry('className','Класс или группа (необязательно).',30,true),entry('school','Школа / организация (необязательно).',100,true)];
const questions={
 chat:[entry('prompt','Задайте вопрос ИИ.',3000)],
 text:[entry('prompt','На какую тему написать текст?',1500),pick('format','Какой текст нужен?',choices(['Сочинение','essay'],['Статья','article'],['Доклад','report'],['Пост','post'],['Рассказ','story'],['Свободный формат','free'])),pick('size','Какой объём?',choices(['Короткий','short'],['Средний','medium'],['Подробный','long'])),pick('tone','Какой стиль?',choices(['Нейтральный','neutral'],['Официальный','formal'],['Дружелюбный','friendly'],['Творческий','creative'],['Учебный','academic'])),pick('language','На каком языке?',choices(['Русский','ru'],['English','en'])),entry('requirements','Особые пожелания к тексту?',1300,true)],
 math:[entry('prompt','Напишите условие математической задачи.',4000),pick('grade','Выберите класс.',choices(...[5,6,7,8,9,10,11].map(n=>[String(n),n]))),pick('kind','Раздел математики?',choices(['Автоматически','auto'],['Алгебра','algebra'],['Геометрия','geometry'],['Вероятность и статистика','probability_statistics'])),pick('level','Уровень объяснения?',choices(['Понятно и по шагам','basic'],['Углублённо','advanced']))],
 image:[entry('prompt','Опишите изображение, которое хотите получить.',1200),pick('style','Какой стиль?',choices(['Фотореализм','realistic'],['Иллюстрация','illustration'],['Аниме','anime'],['Кино','cinematic'])),pick('ratio','Какой формат изображения?',choices(['Квадрат 1:1','square'],['Портрет 3:4','portrait'],['Альбом 4:3','landscape'],['Вертикальный 9:16','vertical'],['Широкий 16:9','wide']))],
 project:[entry('prompt','Какая тема школьного проекта?',180),...author,slides,pick('productType','Какой итоговый продукт?',choices(['Автоматически',''],['Памятка','Памятка'],['Буклет','Буклет'],['Чек-лист','Чек-лист'],['Мини-гайд','Мини-гайд'],['Карточки','Карточки'],['Инструкция','Инструкция'])),design,requirements],
 presentation:[entry('prompt','Какая тема презентации?',180),...author,slides,design,requirements],
 game:[entry('prompt','Опишите игру: жанр, сюжет и механика.',500),pick('dimension','Какой вид игры?',choices(['2D','2d'],['3D','3d'],['На выбор ИИ','auto']))]
};
const keyNames={prompt:'Тема / запрос',format:'Формат',size:'Объём',tone:'Стиль',language:'Язык',requirements:'Пожелания',grade:'Класс',kind:'Раздел',level:'Объяснение',style:'Оформление',ratio:'Пропорции',firstName:'Имя',lastName:'Фамилия',className:'Класс',school:'Школа',slidesCount:'Слайды',productType:'Продукт',extraRequirements:'Требования',dimension:'Тип игры'};
const button=(text,callback_data)=>({text,callback_data});
const token=()=>randomBytes(6).toString('hex');
const MAX_PENDING=5000;
export function createTelegramWizard({sendText,now=Date.now}){
 const states=new Map();
 function get(chat){
  const s=states.get(chat);
  if(s&&s.expires<=now()){states.delete(chat);return null;}
  return s||null;
 }
 function forget(chat){states.delete(chat);}
 function remember(chat,s){
  if(states.size>=MAX_PENDING&&!states.has(chat))states.delete(states.keys().next().value);
  s.expires=now()+1800000;states.set(chat,s);
 }
 function controls(s,back=true){
  return [[...(back?[button('⬅️ Назад','wiz_'+s.token+'_back')]:[]),button('❌ Отмена','gen_cancel')]];
 }
 async function screen(chat,s){
  s.token=token();remember(chat,s);
  const qs=questions[s.kind],q=qs[s.index];
  if(!q){
   const lines=qs.map(q=>{const value=s.answers[q.key];const name=q.options?.find(o=>o.value===value)?.label||value;return name===undefined||name===''?null:keyNames[q.key]+': '+String(name).slice(0,200);}).filter(Boolean);
   await sendText(chat,'✅ Проверьте параметры\n\n'+lines.join('\n')+'\n\nГенерация начнётся только после подтверждения.',[[button('✨ Создать','wiz_'+s.token+'_go')],...controls(s)]);
   return;
  }
  const rows=[];
  if(q.options)for(let i=0;i<q.options.length;i+=2)rows.push(q.options.slice(i,i+2).map((o,j)=>button(o.label,'wiz_'+s.token+'_'+(i+j))));
  if(q.optional)rows.push([button('Пропустить','wiz_'+s.token+'_skip')]);
  await sendText(chat,'Шаг '+(s.index+1)+' из '+qs.length+'\n\n'+q.label,[...rows,...controls(s,s.index>0)]);
 }
 async function start(chat,kind,prompt=''){
  if(!Object.hasOwn(questions,kind))return false;
  const s={kind,index:0,answers:{}};
  if(prompt){const q=questions[kind][0];if(prompt.length<2||prompt.length>q.max){await sendText(chat,'Введите запрос от 2 до '+q.max+' символов.');}else{s.answers.prompt=prompt;s.index=1;}}
  await screen(chat,s);return true;
 }
 async function handle(chat,{text='',callback}){
  const s=get(chat);
  if(!s){
   if(typeof callback==='string'&&callback.startsWith('wiz_')){await sendText(chat,'Это меню устарело. Откройте генераторы снова.',[[button('✨ Генераторы','studio')]]);return {handled:true};}
   return {handled:false};
  }
  const q=questions[s.kind][s.index];
  if(callback){
   if(!callback.startsWith('wiz_'))return {handled:false};
   const m=callback.match(/^wiz_([a-f0-9]{12})_(back|go|skip|\d{1,2})$/);
   if(!m||m[1]!==s.token){await sendText(chat,'Эта кнопка относится к предыдущему шагу. Используйте последнее сообщение.');return {handled:true};}
   const action=m[2];
   if(action==='back'&&s.index>0){delete s.answers[questions[s.kind][--s.index].key];await screen(chat,s);return {handled:true};}
   if(action==='go'&&!q){forget(chat);return {handled:true,request:{kind:s.kind,params:{...s.answers}}};}
   if(action==='skip'&&q?.optional){s.answers[q.key]='';}
   else if(q?.options&&/^\d+$/.test(action)&&q.options[Number(action)])s.answers[q.key]=q.options[Number(action)].value;
   else return {handled:true};
  }else{
   if(typeof text!=='string'||!text.trim()||text.startsWith('/'))return {handled:false};
   if(!q||q.options){await sendText(chat,'Выберите вариант кнопкой в последнем сообщении.');return {handled:true};}
   const v=text.trim();
   if(v.length>(q.max||0)||v.length<(q.optional?1:2)){await sendText(chat,'Допустимая длина: '+(q.optional?1:2)+'–'+q.max+' символов.');return {handled:true};}
   s.answers[q.key]=v;
  }
  s.index++;await screen(chat,s);return {handled:true};
 }
 return {start,handle,forget};
}
