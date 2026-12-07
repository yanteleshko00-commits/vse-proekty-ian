const text = value => typeof value === 'string' ? value.trim() : '';
const list = value => Array.isArray(value) ? value.map(text).filter(Boolean) : [];
const theory = content => Array.isArray(content.theory) ? content.theory : [];
export const extendedProductFormats = Object.freeze(['Анкета','Справочник','Аналитический отчёт','Сценарий мероприятия','Бизнес-план','Экскурсионный маршрут','Сборник','Интерактивный плакат','Информационный сайт']);
const productFormats = ['Памятка','Буклет','Чек-лист','Мини-гайд','Карточки','Инструкция',...extendedProductFormats];

export function supportedProductFormat(value) {
  return productFormats.find(format => format.toLocaleLowerCase('ru') === text(value).toLocaleLowerCase('ru'));
}

export function productFromProject(topic, content) {
  const practice = content.practice || {};
  const sections = [
    ...theory(content).map(item => ({heading:text(item?.heading),body:text(item?.text)})),
    {heading:'Метод работы',body:text(practice.method)},
    {heading:'Условия и материалы',body:text(practice.materials)},
    {heading:'Цель проекта',body:text(content.goal)},
    {heading:'Что важно выяснить',body:text(content.problem)}
  ].filter(item=>item.heading&&item.body);
  return {
    title:topic,subtitle:text(content.goal)||text(content.relevance),sections,
    steps:list(practice.steps),
    checklist:[text(practice.limitations), ...list(content.tasks)].filter(Boolean),
    takeaway:text(content.conclusion)
  };
}

export function presentationFromProject(topic, content, requestedCount) {
  const practice = content.practice || {};
  const slides = [{type:'cover',title:topic,subtitle:text(content.goal)||text(content.relevance)}];
  const seen = new Set([topic.toLocaleLowerCase('ru')]);
  const bodies = new Set();
  function add(title, body, items = [], type = 'image') {
    const key = text(title).toLocaleLowerCase('ru');
    body = text(body);
    const signature = (body+' '+items.join(' ')).trim().toLocaleLowerCase('ru');
    if (!key || signature.length < 24 || seen.has(key) || bodies.has(signature)) return;
    seen.add(key);
    bodies.add(signature);
    const slide={type,title,body};
    if (type === 'process') slide.steps = items;
    else slide.bullets = items;
    slides.push(slide);
  }
  add('Вопрос исследования',content.problem);
  add('Зачем изучать эту тему',content.relevance);
  add('Что предстоит выяснить',content.goal,list(content.tasks).slice(0,4));
  for (const section of theory(content)) add(section?.heading,section?.text);
  const steps=list(practice.steps);
  add('Как выполнить практическую часть',practice.method,steps.slice(0,5),steps.length>=2?'process':'image');
  add('Материалы и условия работы',practice.materials);
  add('Что можно установить',practice.result);
  add('Ограничения исследования',practice.limitations);
  add('Что предстоит проверить',content.hypothesis);
  const points=list(content.mainPoints);
  if(points.length) add('Ключевые наблюдения',points[0],points.slice(1,4));
  const closure = text(content.conclusion);
  const selected=slides.slice(0,closure&&requestedCount>1?requestedCount-1:requestedCount);
  if(closure && !bodies.has(closure.toLocaleLowerCase('ru')) && !seen.has('главное о теме')){
    selected.push({type:'quote',title:'Главное о теме',quote:closure});
  }else if(slides[selected.length]){
    selected.push(slides[selected.length]);
  }
  if (selected.length<6) return null;
  return {title:topic,summary:text(content.relevance)||text(content.goal),slides:selected,
    sources:content.sources,practicalPart:[practice.method,practice.result,practice.limitations].map(text).filter(Boolean).join(' ')};
}
