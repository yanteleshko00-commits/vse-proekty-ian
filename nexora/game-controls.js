// Shared by the code generator, reviewer and isolated browser probe.
export const SPACE_ACTIONS = Object.freeze(['jump','shoot','interact','boost','brake','drift']);
export const GAME_CONTROLS = Object.freeze(['horizontal','vertical','pedals',...SPACE_ACTIONS,'look','pointer','native']);
const touchTargets='canvas,button,[role="button"],input[type="button"],input[type="submit"],input[type="reset"],[data-nx-game-touch],[data-nx-game-field]';
const textControls='textarea,input:not([type="button"],[type="submit"],[type="reset"]),[contenteditable]:not([contenteditable="false"])';
export const GAME_TOUCH_CSS = `
:is(${touchTargets}) {
 -webkit-touch-callout:none!important;
 -webkit-tap-highlight-color:transparent;
 -webkit-user-select:none!important;
 user-select:none!important;
}
:is(canvas,[data-nx-game-touch]){touch-action:none}
:is([data-nx-game-touch],[data-nx-game-field]) :is(${textControls}){
 -webkit-touch-callout:default!important;
 -webkit-user-select:text!important;
 user-select:text!important;
}
`;
export const GAME_TOUCH_GUARD = `
for(const name of ['contextmenu','selectstart','dragstart']){
 document.addEventListener(name,event=>{
  const target=event.target;
  if(!target.closest?.(${JSON.stringify(touchTargets)})||target.isContentEditable||
     target.closest(${JSON.stringify(textControls)}))return;
  event.preventDefault();
 },true);
}
`;
export const GAME_PLAYER_REQUIREMENTS = [
 'Перед стартом покажи цель игры и краткое управление на русском. Пометь видимый текст цели и управления общим атрибутом data-nx-game-help. Подпиши именно те действия, которые работают в этой игре, отдельно для клавиатуры и телефона.',
 'Пометь видимую кнопку «Играть» атрибутом data-nx-game-start, а кнопку «Заново», доступную во время игры и после финала, атрибутом data-nx-game-restart. Перезапуск сбрасывает счёт, таймеры, положение и ввод.',
 'В <head> добавь <meta name="nexora-controls" content="horizontal boost"> и перечисли через пробел только реализованные действия. horizontal — ←/→; vertical — ↑/↓; pedals — ↑ газ и ↓ тормоз, вместо vertical. Ровно один из '+SPACE_ACTIONS.join(', ')+' допустим на Space, если эта клавиша используется. look — обзор; pointer — прямое нажатие или перетаскивание цели. Не объявляй jump для рывка, ускорения или торможения и не назначай два противоположных действия одной кнопке.',
 'Используй одну панель управления. При стандартных командах Game Studio показывает свои кнопки. Пометь всю панель для автономного HTML атрибутом data-nx-game-touch: внутри Studio она скрывается. Только если нужны специальные кнопки или жесты, добавь native к профилю и используй свою панель data-nx-game-touch в обоих режимах; подпиши каждое действие отдельно.',
 'Движение слушает Arrow-клавиши с key и code, а на ПК также WASD через event.code. При look свайп только поворачивает камеру. Для обычных команд NEXORA преобразует свайпы по сцене в стрелки; при native игра сама обрабатывает касания. Для автономного HTML обеспечь сенсорное управление. Мост выставляет window.__NEXORA_GAME_BRIDGE__.',
 'На игровых кнопках и поле отключи выделение текста и меню долгого нажатия: user-select:none, -webkit-user-select:none, -webkit-touch-callout:none. Удержание остаётся игровым действием. Очищай удерживаемый ввод при pointercancel и lostpointercapture.',
 'Добавь viewport width=device-width, initial-scale=1. Пометь игровое поле на DOM атрибутом data-nx-game-field. Встрой компактный HUD в поле: оставь место игровому объекту и кнопкам на телефоне от 320 px. Подгоняй CSS и размеры буфера canvas по ширине и доступной высоте с сохранением пропорций и правильными координатами касаний. Обновляй viewport и проекцию после resize. Сенсорные цели от 44 px.'
].join('\n');
