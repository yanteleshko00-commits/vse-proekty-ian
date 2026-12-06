// Semantic brief and portable, script-free HTML deck. No external resources.
const str = v => typeof v === 'string' ? v.trim() : '';
const list = v => Array.isArray(v) ? v.map(str).filter(Boolean) : [];
const join = (...v) => v.flat().map(str).filter(Boolean).join('\n');

// Auto mode uses actual distinct sections, not a fixed 12-slide template.
export function adaptiveSlideCount(content) {
  const theory = Array.isArray(content?.theory) ? content.theory.filter(x=>str(x?.heading)&&str(x?.text)).length : 0;
  const practice = content?.practice || {};
  const details = [practice.materials,practice.result,practice.limitations].filter(str).length;
  return Math.max(7,Math.min(16,6+theory+details+Number(Boolean(str(content?.relevance)))));
}

export function buildMeaningPlan(topic, content, count) {
  if (!Number.isInteger(count) || count < 6 || count > 99) throw new RangeError('Invalid content slide count');
  const p = content.practice || {};
  const anchor = (role, evidence) => ({role, evidence: str(evidence)});
  const problem = anchor('problem', join(content.problem, content.relevance));
  const goal = anchor('goal', join(content.goal, list(content.tasks)));
  const theory = (Array.isArray(content.theory) ? content.theory : []).map(x => anchor('theory', join(x?.heading, x?.text))).filter(x => x.evidence);
  const practice = anchor('practice', join(p.method, p.materials, list(p.steps), p.result, p.limitations));
  const core = theory.length ? theory : [anchor('theory', join(content.mainPoints || [], content.problem, content.relevance))];
  const middle = [];
  if (count >= 7 && str(content.relevance)) middle.push(anchor('relevance', content.relevance));
  const optional = [...core, ...list(content.mainPoints).map(x => anchor('theory', x)),
    ...[p.materials,p.result,p.limitations].filter(str).map(x => anchor('practice-detail', x))];
  const available = count - 5 - middle.length;
  for (let i=0; i<available; i++) {
    const item = optional[i % optional.length] || core[0];
    middle.push({...item, angle: i >= optional.length ? 'Раскрой другой подтверждённый аспект; не повторяй тезис и не выдумывай данные.' : 'Один конкретный тезис из этих сведений.'});
  }
  return [anchor('cover', join(topic, content.goal)),problem,...middle.filter(x=>x.role==='relevance'),goal,
    ...middle.filter(x=>x.role!=='relevance'&&x.role!=='practice-detail'),practice,
    ...middle.filter(x=>x.role==='practice-detail'),anchor('conclusion',content.conclusion)];
}

export function meaningPlanIssues(raw, brief) {
  if (!Array.isArray(brief) || !Array.isArray(raw?.slides)) return [];
  return brief.flatMap((item,i) => raw.slides[i]?.role === item.role ? [] : ['слайд '+(i+1)+': роль должна быть '+item.role]);
}

// Check the same bytes, not a similarly named image or an internet substitute.
export function assertProductSlide(plan) {
  const product = plan?.product?.imageBytes;
  const slides = (plan?.slides || []).filter(s=>s.isProductSlide);
  if (!Buffer.isBuffer(product) || !product.length || slides.length!==1 ||
      !Buffer.isBuffer(slides[0].imageBytes) || !product.equals(slides[0].imageBytes)) {
    throw new Error('В презентации отсутствует точное изображение итогового продукта.');
  }
}

const escape = v => str(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const color = (v,fallback) => /^[0-9a-f]{6}$/i.test(v || '') ? '#'+v : fallback;
const htmlList = (v,tag='ul') => list(v).length ? '<'+tag+'>'+list(v).map(x=>'<li>'+escape(x)+'</li>').join('')+'</'+tag+'>' : '';
const para = v => str(v) ? '<p>'+escape(v)+'</p>' : '';
function image(s) {
  if (!Buffer.isBuffer(s.imageBytes) || !s.imageBytes.length) return '';
  const mime = ['image/png','image/jpeg','image/webp'].includes(s.imageMime) ? s.imageMime : '';
  return mime ? '<figure><img alt="'+escape(s.title)+'" src="data:'+mime+';base64,'+s.imageBytes.toString('base64')+'"></figure>' : '';
}
function content(s) {
  const intro=para(s.body || s.subtitle);
  if(s.type==='comparison') return '<div class="columns">'+[[s.leftTitle,s.leftItems],[s.rightTitle,s.rightItems]].map(([t,l])=>'<article><h3>'+escape(t)+'</h3>'+htmlList(l)+'</article>').join('')+'</div>';
  if(s.type==='cards') return intro+'<div class="cards">'+(s.cards||[]).map(c=>'<article><h3>'+escape(c.title)+'</h3>'+para(c.value)+para(c.text)+'</article>').join('')+'</div>';
  if(s.type==='process') return intro+htmlList(s.steps?.length?s.steps:s.bullets,'ol');
  if(s.type==='table') return intro+'<table>'+(s.table||[]).map((row,i)=>'<tr>'+row.map(c=>'<'+(i?'td':'th')+'>'+escape(c)+'</'+(i?'td':'th')+'>').join('')+'</tr>').join('')+'</table>';
  if(s.type==='stat') return '<strong class="stat">'+escape(s.statistic)+'</strong>'+para(s.statisticLabel)+intro+htmlList(s.bullets);
  if(s.type==='quote') return '<blockquote>'+escape(s.quote||s.body||s.title)+'</blockquote>'+para(s.subtitle);
  return intro+htmlList(s.bullets);
}

export function createPresentationHtml(plan) {
  const theme=plan.theme||{};
  const slides=plan.slides.map((s,i)=>{
    const photo=image(s);
    const cover=i===0||s.type==='cover';
    const kind=cover?'cover':s.isProductSlide?'product':photo?'with-photo':'text-only';
    return '<section class="slide '+kind+(i%2?' reverse':'')+'">'+
      '<div class="page-content">'+(cover?photo:'')+
      '<header><span>'+escape(s.isProductSlide?'ПРАКТИЧЕСКИЙ РЕЗУЛЬТАТ':cover?'ИНДИВИДУАЛЬНЫЙ ПРОЕКТ':s.role==='conclusion'?'ВЫВОД':'')+'</span><h1>'+escape(s.title||plan.title)+'</h1></header>'+
      '<main>'+(!cover&&photo?photo:'')+'<div class="copy">'+(cover?para(s.subtitle||s.body||plan.summary):content(s))+'</div></main></div>'+
      '<footer>'+String(i+1).padStart(2,'0')+' / '+String(plan.slides.length).padStart(2,'0')+'</footer></section>';
  }).join('\n');
  return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; img-src data:; style-src &apos;unsafe-inline&apos;"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+escape(plan.title)+'</title><style>'+
  ':root{--accent:'+color(theme.accent,'#315EDB')+';--ink:'+color(theme.ink,'#17243A')+';--paper:'+color(theme.bg,'#F4F6FA')+';--surface:'+color(theme.surface,'#FFFFFF')+'}'+
  '@page{size:960px 540px;margin:0}*{box-sizing:border-box}body{margin:0;background:#d9dce2;font-family:"DejaVu Sans",Arial,sans-serif;color:var(--ink)}'+
  '.slide{width:960px;height:540px;position:relative;background:var(--paper);overflow:hidden;break-after:page;padding:35px 48px 45px;border-left:7px solid var(--accent);--scale:1}'+
  '.slide:last-child{break-after:auto}.page-content{height:100%;display:flex;flex-direction:column;gap:14px;min-height:0}header{flex:none}header span{font-size:11px;font-weight:bold;letter-spacing:1.6px;color:var(--accent)}h1{font-size:calc(34px * var(--scale));line-height:1.13;margin:6px 0 0;overflow-wrap:anywhere}'+
  'main{display:flex;gap:27px;align-items:center;flex:1;min-height:0}.copy{min-width:0;flex:1;font-size:calc(22px * var(--scale));line-height:1.35;overflow-wrap:anywhere}.text-only .copy{max-width:820px}.reverse.with-photo figure{order:2}'+
  'p{margin:0 0 12px}p:last-child{margin-bottom:0}ul,ol{padding-left:1.3em;margin:12px 0}li{margin:7px 0}li::marker{color:var(--accent);font-weight:bold}'+
  'figure{margin:0;flex:0 0 43%;height:100%;min-height:0;border-radius:10px;overflow:hidden;background:var(--surface)}img{width:100%;height:100%;object-fit:cover}.product figure{flex-basis:58%}.product img{object-fit:contain}.product .copy{font-size:calc(18px * var(--scale))}'+
  '.cards,.columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.with-photo .cards,.with-photo .columns{grid-template-columns:1fr}article{padding:12px 15px;background:var(--surface);border-radius:8px}article p,article li{font-size:.77em}h3{margin:0 0 5px;color:var(--accent);font-size:.86em}'+
  'blockquote{font-size:1.3em;line-height:1.3;margin:0;border-left:4px solid var(--accent);padding-left:20px}.stat{display:block;color:var(--accent);font-size:2.5em}table{width:100%;border-collapse:collapse;font-size:.73em}th,td{padding:9px;text-align:left;border-bottom:1px solid #aeb8c7}th{background:var(--accent);color:white}'+
  'footer{position:absolute;bottom:15px;right:48px;font-size:10px;opacity:.75}.cover{background:var(--accent);color:white;border:0;padding:52px 63px}.cover header span{color:white}.cover h1{font-size:calc(53px * var(--scale));max-width:810px}.cover .page-content{justify-content:center;position:static}.cover main{flex:none}.cover .copy{font-size:calc(25px * var(--scale));max-width:750px}.cover figure{position:absolute;inset:0;width:100%;height:100%;border-radius:0;z-index:0}.cover figure:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(10,20,35,.90),rgba(10,20,35,.48))}.cover header,.cover main,.cover footer{position:relative;z-index:1}.cover footer{position:absolute}'+
  '@media screen{.slide{margin:12px auto;box-shadow:0 6px 30px #0002}}@media print{body{background:white}.slide{margin:0;box-shadow:none;-webkit-print-color-adjust:exact;print-color-adjust:exact}}'+
  '</style></head><body>'+slides+'</body></html>';
}

export async function renderPresentationHtmlPdf(plan) {
  const {chromium}=await import('playwright');
  const browser=await chromium.launch({headless:true,timeout:10000,args:['--disable-dev-shm-usage']});
  try {
    const page=await browser.newPage({viewport:{width:960,height:540}});
    await page.route('**/*',route=>route.abort());
    await page.setContent(createPresentationHtml(plan),{waitUntil:'load',timeout:12000});
    await page.emulateMedia({media:'print'});
    const check=await page.evaluate(()=>{
      const slides=[...document.querySelectorAll('.slide')];
      const bad=[];
      for(const [i,s] of slides.entries()){
        const main=s.querySelector('main'),copy=s.querySelector('.copy'),head=s.querySelector('header');
        const overflow=()=>{
          const a=main.getBoundingClientRect(), b=copy.getBoundingClientRect(), h=head.getBoundingClientRect(),r=s.getBoundingClientRect();
          return b.top<a.top-2||b.bottom>a.bottom+2||copy.scrollWidth>copy.clientWidth+2||h.bottom>a.top+2||a.bottom>r.bottom-30||
            [...s.querySelectorAll('img')].some(img=>!img.complete||img.naturalWidth===0);
        };
        for(let scale=1;overflow()&&scale>.72;){scale-=.06;s.style.setProperty('--scale',String(scale));}
        if(overflow())bad.push(i+1);
      }
      return {count:slides.length,bad};
    });
    if(check.count!==plan.slides.length||check.bad.length)throw Error('HTML geometry check: '+JSON.stringify(check));
    const buffer=await page.pdf({preferCSSPageSize:true,printBackground:true});
    const bytes=Buffer.from(buffer);
    const pages=(bytes.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;
    if(pages!==plan.slides.length)throw Error('PDF page count mismatch: '+pages);
    return bytes;
  } finally {await browser.close();}
}
