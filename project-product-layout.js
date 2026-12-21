import sharp from 'sharp';

const escape = text => String(text ?? '').replace(/[&<>"']/g, ch =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[ch]);
const color = (value, fallback) => /^[\da-f]{6}$/i.test(value || '') ? '#' + value : fallback;
const has = value => typeof value === 'string' && value.trim();

function linesFor(text, width, size, bold) {
  const capacity = Math.max(8, Math.floor(width / (size * (bold ? .74 : .68))));
  const lines = [];
  let line = '';
  for (const word of String(text ?? '').trim().split(/\s+/).filter(Boolean)) {
    if (line && line.length + word.length + 1 > capacity) {
      lines.push(line);
      line = '';
    }
    const chunks = word.match(new RegExp('.{1,' + capacity + '}', 'gu')) || [];
    lines.push(...chunks.slice(0, -1));
    line = line ? line + ' ' + chunks.at(-1) : chunks.at(-1);
  }
  if (line) lines.push(line);
  return lines;
}

export function productIsBooklet(product) {
  return /буклет/i.test(product?.format || '');
}

export function productPageSize(product) {
  return productIsBooklet(product) ? {width:1754,height:1240} : {width:1240,height:1754};
}

export async function renderProductImageFallback(product, theme) {
  const booklet = productIsBooklet(product);
  const {width,height} = productPageSize(product);
  const accent = color(theme?.accent, '#315EDB');
  const soft = color(theme?.accent2, '#AFC5FF');
  const navy = '#111E33', ink = '#18243A', muted = '#4F6075', paper = '#F5F5EF';
  const output = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`];
  const rect = (x, y, w, h, fill, r = 0) => output.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`);
  const line = (x, y, end, fill) => rect(x, y, end - x, 2, fill);
  const textBox = (text,x,y,w,h,size,fill=ink,bold=false) => {
    if (!has(text)) return;
    let lines = linesFor(text,w,size,bold);
    while (lines.length * size * 1.24 > h && size > 1) lines = linesFor(text,w,--size,bold);
    output.push(`<text x="${x}" y="${y + size}" font-family="DejaVu Sans, sans-serif" font-size="${size}" font-weight="${bold ? 700 : 400}" fill="${fill}">`+
      lines.map((value,i)=>`<tspan x="${x}" dy="${i ? size * 1.24 : 0}">${escape(value)}</tspan>`).join('')+'</text>');
  };
  const accentMark = (x,y) => {rect(x,y,52,5,accent,2);rect(x+58,y,16,5,soft,2);};
  const cover = (w,h) => {
    rect(0,0,w,h,navy);
    const cx=w*.79, cy=h*.76, r=Math.min(w,h)*.42;
    const topic=[product.title,product.subtitle,...(product.sections||[]).map(item=>item.heading)].join(' ');
    const water=/вод[аыуеой]|кран|водоём|океан|река/i.test(topic);
    const motif=water
      ? `<path d="M ${cx} ${cy-r} C ${cx-r*.3} ${cy-r*.38} ${cx-r*.74} ${cy+.1*r} ${cx-r*.74} ${cy+.38*r} A ${r*.74} ${r*.74} 0 0 0 ${cx+r*.74} ${cy+.38*r} C ${cx+r*.74} ${cy+.1*r} ${cx+r*.3} ${cy-r*.38} ${cx} ${cy-r} Z" fill="${accent}" fill-opacity=".29" stroke="${soft}" stroke-opacity=".63"/><path d="M ${cx-r*.53} ${cy+.38*r} Q ${cx-r*.17} ${cy+.9*r} ${cx+r*.27} ${cy+.67*r}" fill="none" stroke="${soft}" stroke-opacity=".44" stroke-width="3"/>`
      : `<g transform="rotate(-27 ${cx} ${cy})" fill="none" stroke="${soft}" stroke-opacity=".44">
        <ellipse cx="${cx}" cy="${cy}" rx="${r}" ry="${r*.43}"/>
        <ellipse cx="${cx}" cy="${cy}" rx="${r*1.25}" ry="${r*.63}"/>
        <ellipse cx="${cx}" cy="${cy}" rx="${r*1.5}" ry="${r*.83}"/></g>
        <circle cx="${cx-r*.71}" cy="${cy+r*.48}" r="${r*.11}" fill="${soft}"/>
        <circle cx="${cx+r*.43}" cy="${cy-r*.62}" r="${r*.06}" fill="#FFFFFF"/>`;
    output.push(`<defs><clipPath id="cover"><rect width="${w}" height="${h}"/></clipPath></defs>
      <g clip-path="url(#cover)">${motif}</g>`);
    accentMark(49,56);
    textBox(product.format,49,78,w-98,48,25,'#DBE8FF',true);
    textBox(product.title,49,booklet?185:135,booklet?w-98:w*.68,booklet?370:157,booklet?61:64,'#FFFFFF',true);
    textBox(product.subtitle,51,booklet?580:301,booklet?w-102:w*.64,booklet?140:74,booklet?29:27,'#DDE8F6');
    textBox(product.audience,49,h-79,booklet?w-98:w*.31,44,21,'#DDE8F6',true);
  };
  const section = (item,x,y,w,h) => {
    rect(x,y,w,h,'#FFFFFF',22);
    rect(x+22,y+23,10,37,accent,4);
    textBox(item.heading,x+46,y+18,w-70,62,29,ink,true);
    textBox(item.body,x+27,y+94,w-54,h-109,24,muted);
  };
  const list = (title, items, x, y, w, h, numbered) => {
    if (!items.length) return;
    textBox(title,x,y,w,42,27,ink,true);
    const row=(h-55)/items.length;
    items.forEach((value,i)=>{
      const top=y+53+i*row;
      if (i) line(x,top-5,x+w,'#DFE4E8');
      if (numbered) textBox(String(i+1),x+2,top+8,26,row-14,22,ink,true);
      else output.push(`<rect x="${x+4}" y="${top+13}" width="19" height="19" rx="4" fill="none" stroke="${accent}" stroke-width="2"/>`);
      textBox(value,x+39,top+6,w-39,row-14,23,ink);
    });
  };
  const takeaway = (x,y,w,h) => {
    if (!has(product.takeaway)) return;
    rect(x,y,w,h,navy,23);
    textBox('Главное',x+27,y+16,w-54,38,25,'#DBE8FF',true);
    textBox(product.takeaway,x+27,y+65,w-54,h-76,26,'#FFFFFF');
  };
  const sections=(product.sections||[]).slice(0,3);
  const steps=(product.steps||[]).slice(0,3);
  const checklist=(product.checklist||[]).slice(0,3);
  rect(0,0,width,height,paper);
  if (booklet) {
    const fold1=584, fold2=1169;
    cover(fold1,height);
    rect(fold1,0,2,height,'#CCD4DC');
    rect(fold2,0,2,height,'#CCD4DC');
    accentMark(fold1+36,54);
    const slot = Math.min(344, 1104 / Math.max(sections.length,1));
    sections.forEach((item,i)=>section(item,fold1+30,91+i*slot,524,slot-20));
    const x=fold2+37, w=511;
    accentMark(x,54);
    list('Как применять',steps,x,91,w,365,true);
    list('Что проверить',checklist,x,steps.length?483:91,w,380,false);
    takeaway(x,946,w,222);
  } else {
    cover(width,449);
    const gap=20, x=52, w=width-2*x;
    const lead = sections.length===3 && !/карточк/i.test(product.format);
    if(lead) section(sections[0],x,485,w,217);
    const cards=lead?sections.slice(1):sections;
    const cardWidth=(w-gap*(cards.length-1))/Math.max(cards.length,1);
    cards.forEach((item,i)=>section(item,x+i*(cardWidth+gap),lead?723:485,cardWidth,lead?271:356));
    const listTop=lead?1043:903;
    const both=steps.length && checklist.length;
    const listWidth=both?(w-64)/2:w;
    list('Как применять',steps,x+2,listTop,listWidth,400,true);
    list('Что проверить',checklist,both?x+listWidth+62:x+2,listTop,listWidth,400,false);
    takeaway(x,1495,w,204);
  }
  output.push('</svg>');
  return sharp(Buffer.from(output.join(''))).png().toBuffer();
}
