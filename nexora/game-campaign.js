// Shared by the AI prompts and the isolated browser check.
export const LEVEL_COUNT = 10;

export const OFFLINE_HUD = '<section class="campaign-hud"><strong id="level" data-nx-level="1">Уровень 1 / 10</strong><span id="objective"></span><button id="advance" type="button" hidden>Далее</button><span id="outcome" role="status"></span></section>';
export const OFFLINE_STYLE = '.campaign-hud{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:10px;margin-bottom:10px;border:1px solid #536a7c;border-radius:12px;background:#203044}.campaign-hud strong{color:#fdd893}.campaign-hud button{margin-left:auto;min-height:44px;background:#a0e3c9;color:#12252b}.campaign-hud [hidden],.campaign-hud span:empty{display:none}.campaign-hud span{font-size:.875rem}';
export const OFFLINE_CAMPAIGN = String.raw`
const CAMPAIGN_SIZE=${LEVEL_COUNT};
function mountCampaign(load){
 const current=document.getElementById("level"),goal=document.getElementById("objective");
 const next=document.getElementById("advance"),outcome=document.getElementById("outcome");
 let level=1;
 function start(index=1){
  level=index;
  current.dataset.nxLevel=level;
  current.textContent="Уровень "+level+" / "+CAMPAIGN_SIZE;
  next.hidden=true;outcome.textContent="";
  goal.textContent=load(level);
 }
 function finish(won){
  const final=won&&level===CAMPAIGN_SIZE;
  outcome.textContent=final?"Все 10 уровней пройдены":won?"Уровень пройден":"Попробуйте ещё раз";
  next.textContent=final?"Начать заново":won?"Следующий уровень":"Повторить";
  next.onclick=()=>start(final?1:won?level+1:level);
  next.hidden=false;
 }
 return {start,finish};
}
`;
export const CAMPAIGN_REQUIREMENTS = [
 'Сделай ровно 10 проходимых уровней с общей целью кампании. Переиспользуй игровой движок и меняй параметры каждого уровня. Дай короткий первый уровень, постепенно меняй раскладку, препятствия, цели или доступные механики и заверши кампанию после 10-го уровня. Для песочницы подойдут 10 заданий в доступном для исследования мире. Для бесконечного жанра используй 10 волн или этапов.',
 'Показывай текущий уровень N / 10 и его конкретную цель. После победы открывай следующий уровень кнопкой «Далее» или автоматически; после поражения дай повторить текущий уровень. «Заново» запускает кампанию с первого уровня. После уровня 10 покажи общий результат и возможность сыграть снова.',
 'В HTML добавь <script type="application/json" id="nx-levels"> с массивом из 10 объектов с непустыми полями title, goal, rule. Название и правило каждого уровня должны быть уникальны; rule описывает изменение в игровом коде. Видимый индикатор уровня должен иметь атрибут data-nx-level с числом от 1 до 10 и текстом уровня и текущей цели.',
 'Реализуй одну функцию загрузки уровня, которая применяет его параметры, сбрасывает состояние раунда и обновляет HUD. Используй её для нормального продвижения и обработчика document.addEventListener("nexora-game-check-level", event => loadLevel(event.detail.level)). Обработчик нужен для прогона всех 10 уровней в песочнице и должен синхронно обновить data-nx-level при загрузке.',
 'Соблюдай общий визуальный стиль от первого до десятого уровня. Используй читаемые силуэты, свет, фактуру или слои окружения по жанру, заметную реакцию на действие и компактный HUD. Различай главы цветом окружения и композицией сцены; опасности отличаются формой и контрастом, а не только цветом. Помести очки и интерфейс поверх или рядом с полем, сохрани видимость цели и игрока на телефоне. Текст интерфейса от 14 px, цели касания от 44 px.'
].join('\n');

export const CAMPAIGN_PROBE = String.raw`
function qaLevelIndicator(level){
 return [...document.querySelectorAll('[data-nx-level="'+level+'"]')].some(element=>
  qaVisible(element)&&element.textContent.trim().length>0);
}
function qaCampaignIssue(){
 let levels;
 try{levels=JSON.parse(document.querySelector('script[type="application/json"]#nx-levels')?.textContent||'null');}catch{}
 const fields=['title','goal','rule'];
 if(!Array.isArray(levels)||levels.length!==levelCount||
    levels.some(stage=>!stage||fields.some(field=>typeof stage[field]!=='string'||!stage[field].trim()))||
    ['title','rule'].some(field=>new Set(levels.map(stage=>stage[field].trim())).size!==levelCount))
  return 'Нужны 10 уровней с уникальными названиями и правилами в nx-levels.';
 if(!qaLevelIndicator(1))return 'После старта должен быть видим уровень 1 из 10 и его цель.';
 for(let level=2;level<=levelCount;level++){
  document.dispatchEvent(new CustomEvent('nexora-game-check-level',{detail:{level}}));
  if(!qaLevelIndicator(level))return 'Уровень '+level+' не загрузился или его цель не отображается.';
  if(document.documentElement.scrollWidth>innerWidth+2)return 'Уровень '+level+' не умещается по ширине экрана.';
 }
 document.dispatchEvent(new CustomEvent('nexora-game-check-level',{detail:{level:1}}));
 return qaLevelIndicator(1)?null:'Не удалось вернуться к первому уровню.';
}
`;
