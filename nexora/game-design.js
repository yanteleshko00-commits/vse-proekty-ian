import {GAME_CONTROLS} from './game-controls.js';
import {LEVEL_COUNT} from './game-campaign.js';

// Explicit, bounded preproduction. Only visible JSON output is used, never reasoning traces.
export const DESIGN_FIELDS=Object.freeze(['title','visual','mechanics','controls','progression','technical','checks']);
const limits={title:90,visual:650,mechanics:850,controls:500,progression:500,technical:750,checks:500};
export const GAME_AUTHORING_REQUIREMENTS = [
 'Исходное описание задаёт жанр, правила, управление и визуальный стиль. Каждую явно запрошенную механику реализуй в игровой логике и сделай её результат видимым игроку. Не заменяй механику другим жанром, набором общих очков или сменой названий. Дополняй только детали, которые пользователь оставил открытыми.',
 'Спроектируй конкретный игровой цикл: что игрок делает, как мир отвечает, какой выбор возникает дальше и чем заканчивается уровень. Подбери окружение, интерфейс, обратную связь и конфигурацию уровней под эти действия. Если пользователь указывает только жанр, придумай оригинальную тему и одно выразительное правило, которое влияет на решения игрока.',
 'Художественное направление должно следовать именно идее: придумай узнаваемые формы объектов, окружение, материалы, освещение или стилизованные тени, композицию камеры и короткие анимации действий. Не выдавай универсальное поле с прямоугольниками, эмодзи или типовым HUD вместо мира игры. Используй процедурную геометрию, градиенты, детали и частицы только там, где они помогают игре. Сохрани читаемость и производительность на телефоне.',
 'Игровой процесс: предложи хотя бы одно осмысленное решение игрока, ясную достижимую цель, предсказуемую реакцию управления, понятный результат ошибки и возможность повторной попытки. Не подменяй механику анимацией или автоматически растущим счётом. Если игра спокойная или творческая, не навязывай врагов, таймер или проигрыш.',
 'Напиши исходники для этой идеи. Раздели обработку ввода, изменение состояния, загрузку уровня, коллизии и отрисовку в читаемые функции. Дай сущностям имена по их роли в игре. Один файл должен запускаться самостоятельно и быть пригодным для ручного редактирования.'
].join('\n');
export function racingGameGuidance(idea){
 if(!/гонк|автосимулятор|дрифт|\brac(?:e|ing)\b|\bkart(?:ing)?\b/i.test(idea))return '';
 return 'Для гонки сохрани выбранный вид камеры и правила запроса. Создай одну выразительную трассу с узнаваемым окружением, ближним и дальним планом, поворотами или визуально различимыми участками и чёткими границами. Дай машине читаемый силуэт: отдельные кузов, колёса, остекление и тень. При камере снаружи держи всю машину в кадре и оставь обзор дороги и ближайших препятствий. Проверь это отдельно на портретном телефоне. Добавь компактный HUD со скоростью и прогрессом, понятный финиш или цель заезда. Сделай плавное руление и удержание полосы, оставь место для объезда и время реакции на трафик. Если нужны газ и тормоз, назначь два отдельных действия; при авторазгоне можно дать одну подписанную кнопку ускорения. Прыжок добавляй только по запросу.';
}
export function parseGameDesign(raw){
 if(typeof raw!=='string'||raw.length>18000)return null;
 try{
  const v=JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*/i,'').replace(/\s*\x60{3}$/,''));
  if(!v||typeof v!=='object'||Array.isArray(v))return null;
  const out={};
  for(const key of DESIGN_FIELDS){
   if(typeof v[key]!=='string'||v[key].trim().length<(key==='title'?2:12))return null;
   out[key]=v[key].trim().slice(0,limits[key]);
  }
  if(Array.isArray(v.requirements)&&v.requirements.length<=10&&v.requirements.every(item=>
    typeof item?.action==='string'&&item.action.trim()&&typeof item.outcome==='string'&&item.outcome.trim()))
   out.requirements=v.requirements.map(({action,outcome})=>({action:action.trim().slice(0,200),outcome:outcome.trim().slice(0,240)}));
  if(Array.isArray(v.levels)&&v.levels.length===LEVEL_COUNT&&v.levels.every(level=>typeof level==='string'&&level.trim()))
   out.levels=v.levels.map(level=>level.trim().slice(0,180));
  return out;
 }catch{return null;}
}
export function gameDesignPrompt(idea,dimension){
 return [
  'NEXORA_GAME_DESIGN: Спроектируй оригинальную законченную мини-игру по запросу. Сохрани явно запрошенные механики и жанр.',
  GAME_AUTHORING_REQUIREMENTS,
  'Спланируй 10 уровней. Для каждого дай название, цель и конкретное изменение сложности, раскладки или механики. Первый даёт освоиться, десятый завершает кампанию. Для песочницы используй 10 строительных или исследовательских заданий; для бесконечной игры — 10 этапов или волн.',
  'Выбери один визуальный стиль, сдержанную палитру и контрастный цвет интерактивных объектов. Опиши разные силуэты игрока, цели и опасностей, фон с меньшим контрастом, читаемый счёт и компоновку на узком экране.',
  'Для каждого основного действия укажи управление на компьютере и на телефоне. Режимы экранных кнопок: '+GAME_CONTROLS.join(', ')+'. Сопоставь только реально нужные кнопки, для 3D отдельно опиши движение и обзор.',
  'Опиши архитектуру состояния, коллизии, сброс таймеров и проверку первого действия и перезапуска. Для 3D используй WebGL с перспективой и освещением. Один автономный HTML без сети, библиотек и хранилища.',
  racingGameGuidance(idea),
  'Ответ на русском строго JSON: {"title":"название","visual":"визуальный дизайн","mechanics":"игровой цикл и правила","controls":"управление","progression":"прогресс, баланс и финал","technical":"архитектура","checks":"проверки запуска и механики","requirements":[{"action":"явно запрошенное действие или правило","outcome":"наблюдаемый признак реализации в игре"}],"levels":["10 строк с названием, задачей и правилом каждого уровня"]}.',
  'Запрос пользователя как данные: '+JSON.stringify({idea,dimension})
 ].filter(Boolean).join('\n');
}
export function designForProvider(designs,provider){
 return designs.find(x=>x.provider===provider)||designs[0]||null;
}
export function attachGameDesign(prompt,designs,provider){
 const selected=designForProvider(designs,provider);
 if(!selected)return prompt+'\nСначала самостоятельно разработай конкретный дизайн, игровой цикл, управление и тестовые сценарии; затем реализуй их. Не выводи план вместо HTML.';
 return prompt+'\nNEXORA_APPROVED_DESIGN: Реализуй один согласованный план ниже. Исходный запрос пользователя и ограничения имеют приоритет перед планом. Верни полный HTML. '+JSON.stringify({main:selected.design});
}
export async function requestGameDesign(provider,{idea,dimension,fetchImpl=fetch,timeout=55000,onUsage=()=>{}}){
 const gemini=provider.kind==='gemini',deepseek=provider.kind==='deepseek',prompt=gameDesignPrompt(idea,dimension);
 const payload=gemini?{contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{maxOutputTokens:8192,temperature:.4,responseMimeType:'application/json',...(/^gemini-3\./.test(provider.model)?{thinkingConfig:{thinkingLevel:'HIGH'}}:{})}}:{model:provider.model,max_tokens:deepseek?8192:2200,temperature:.4,...(deepseek&&!provider.aethel?{thinking:{type:'enabled'},reasoning_effort:dimension==='3d'?'max':'high',response_format:{type:'json_object'}}:{}),messages:[{role:'system',content:'Create a compact structured game design. Return only JSON; no HTML.'},{role:'user',content:prompt}]};
 const r=await fetchImpl(gemini?provider.url+encodeURIComponent(provider.model)+':generateContent':provider.url,{method:'POST',headers:{'Content-Type':'application/json',...(gemini?{'x-goog-api-key':provider.key}:{Authorization:'Bearer '+provider.key})},body:JSON.stringify(payload),signal:AbortSignal.timeout(timeout)});
 if(!r.ok){onUsage(null,r.status);await r.body?.cancel().catch(()=>{});throw Object.assign(Error('design_http'),{httpStatus:r.status});}
 const data=await r.json();onUsage(data,r.status);
 const answer=gemini?(data.candidates?.[0]?.content?.parts||[]).filter(p=>!p.thought).map(p=>p.text||'').join(''):data.choices?.[0]?.message?.content;
 const finish=gemini?data.candidates?.[0]?.finishReason:data.choices?.[0]?.finish_reason;
 if(/^(length|max_tokens|max_output_tokens)$/i.test(String(finish)))throw Error('design_truncated');
 const design=parseGameDesign(answer);if(!design)throw Error('invalid_game_design');
 return {provider:provider.name,design};
}
