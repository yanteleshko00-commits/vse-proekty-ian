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
  const navy = '#111E33', ink = '#18243A', muted = '#4F6075', paper = '#FBFAF7';
  const green = '#28664F';
  const output = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`];
  const rect = (x, y, w, h, fill, r = 0) => output.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`);
  const line = (x, y, end, fill) => rect(x, y, end - x, 2, fill);
  const textBox = (text,x,y,w,h,size,fill=ink,bold=false) => {
    if (!has(text)) return;
    let lines = linesFor(text,w,size,bold);
    while (lines.length * size * 1.24 > h && size > 13) lines = linesFor(text,w,--size,bold);
    if(lines.length * size * 1.24 > h) throw new Error('Текст итогового продукта не помещается: '+String(text).slice(0,60));
    output.push(`<text x="${x}" y="${y + size}" font-family="DejaVu Sans, sans-serif" font-size="${size}" font-weight="${bold ? 700 : 400}" fill="${fill}">`+
      lines.map((value,i)=>`<tspan x="${x}" dy="${i ? size * 1.24 : 0}">${escape(value)}</tspan>`).join('')+'</text>');
  };
  const accentMark = (x,y) => {rect(x,y,52,5,accent,2);rect(x+58,y,16,5,soft,2);};
  const cover = (w,h) => {
    rect(0,0,w,h,navy);
    const cx=w*.79, cy=h*.76, r=Math.min(w,h)*.42;
    const topic=[product.title,product.subtitle,...(product.sections||[]).map(item=>item.heading)].join(' ');
    const water=/вод[аыуеой]|кран|водоём|океан|река/i.test(topic);
    const space=/планет|солнечн|космос|астроном|гравитац|тяжест/i.test(topic);
    const ecology=/эколог|природ|растен|лес|биолог|почв|климат/i.test(topic);
    const science=/физик|хими|энерги|электр|математ|технолог/i.test(topic);
    const health=/здоров|питан|спорт|гигиен|медицин/i.test(topic);
    const design = space?'space':water?'water':ecology?'eco':health?'health':science?'science':'general';
    const photo=product.coverArt;
    if(Buffer.isBuffer(photo) && photo.length){
      output.push('<image x="0" y="'+(booklet?Math.round(h*.36):0)+'" width="'+w+'" height="'+(booklet?Math.round(h*.64):h)+'" href="data:image/jpeg;base64,'+photo.toString('base64')+'" preserveAspectRatio="xMidYMid slice"/>');
      output.push('<defs><linearGradient id="coverShade" x1="0" y1="0" x2="'+(booklet?'0':'1')+'" y2="'+(booklet?'1':'0')+'"><stop stop-color="#111E33"/><stop offset="1" stop-color="#111E33" stop-opacity=".05"/></linearGradient></defs>');
      rect(0,0,w,h,'url(#coverShade)');
    }
    const planets=()=> {
      const sizes=[13,21,28,19,59,46,34,32], colors=['#B8ACA1','#E2B676','#438BC6','#BE643C','#D0A27B','#C5AE72','#86C7D6','#3D75C0'];
      const y=booklet?h*.61:h*.62;
      return '<g opacity=".95">'+Array.from({length:28},(_,i)=>'<circle cx="'+((i*137+29)%w)+'" cy="'+((i*83+21)%h)+'" r="'+(i%4===0?2.6:1.1)+'" fill="#FFFFFF" opacity=".55"/>').join('')+
        '<circle cx="'+w*.02+'" cy="'+y+'" r="'+(w*.22)+'" fill="#E8AE43"/>'+
        sizes.map((v,i)=>{const x=w*(.16+i*.106),py=y+Math.sin(i*.8)*h*.13,rr=v*(booklet?.86:1.15);return '<circle cx="'+x+'" cy="'+py+'" r="'+rr+'" fill="'+colors[i]+'"/>'+ (i===5?'<ellipse cx="'+x+'" cy="'+py+'" rx="'+rr*1.6+'" ry="'+rr*.32+'" fill="none" stroke="#E7CC93" stroke-width="5" transform="rotate(-22 '+x+' '+py+')"/>':'');}).join('')+'</g>';
    };
    const custom = design==='space'?planets():design==='eco'?'<g fill="none" stroke="#94CDA7" stroke-width="8" opacity=".8"><path d="M '+cx+' '+(cy+r*.6)+' Q '+(cx-r*.9)+' '+(cy-r*.4)+' '+(cx+r*.2)+' '+(cy-r*.9)+' Q '+(cx+r*.75)+' '+(cy+r*.1)+' '+cx+' '+(cy+r*.6)+' Z"/><path d="M '+(cx-r*.2)+' '+(cy+r*.8)+' L '+(cx+r*.2)+' '+(cy-r*.9)+'"/></g>':design==='health'?'<g fill="none" stroke="#E3B6B7" stroke-width="9" opacity=".85"><path d="M '+cx+' '+(cy+r*.6)+' C '+(cx-r*1.8)+' '+(cy-r*.6)+' '+(cx-r*.4)+' '+(cy-r*1.3)+' '+cx+' '+(cy-r*.4)+' C '+(cx+r*.4)+' '+(cy-r*1.3)+' '+(cx+r*1.8)+' '+(cy-r*.6)+' '+cx+' '+(cy+r*.6)+' Z"/></g>':'';
    const motif=custom|| (water
      ? `<path d="M ${cx} ${cy-r} C ${cx-r*.3} ${cy-r*.38} ${cx-r*.74} ${cy+.1*r} ${cx-r*.74} ${cy+.38*r} A ${r*.74} ${r*.74} 0 0 0 ${cx+r*.74} ${cy+.38*r} C ${cx+r*.74} ${cy+.1*r} ${cx+r*.3} ${cy-r*.38} ${cx} ${cy-r} Z" fill="${accent}" fill-opacity=".29" stroke="${soft}" stroke-opacity=".63"/><path d="M ${cx-r*.53} ${cy+.38*r} Q ${cx-r*.17} ${cy+.9*r} ${cx+r*.27} ${cy+.67*r}" fill="none" stroke="${soft}" stroke-opacity=".44" stroke-width="3"/>`
      : `<g transform="rotate(-27 ${cx} ${cy})" fill="none" stroke="${soft}" stroke-opacity=".44">
        <ellipse cx="${cx}" cy="${cy}" rx="${r}" ry="${r*.43}"/>
        <ellipse cx="${cx}" cy="${cy}" rx="${r*1.25}" ry="${r*.63}"/>
        <ellipse cx="${cx}" cy="${cy}" rx="${r*1.5}" ry="${r*.83}"/></g>
        <circle cx="${cx-r*.71}" cy="${cy+r*.48}" r="${r*.11}" fill="${soft}"/>
        <circle cx="${cx+r*.43}" cy="${cy-r*.62}" r="${r*.06}" fill="#FFFFFF"/>`);
    output.push(`<defs><clipPath id="cover"><rect width="${w}" height="${h}"/></clipPath></defs>
      <g clip-path="url(#cover)">${Buffer.isBuffer(photo)&&photo.length?"":motif}</g>`);
    accentMark(49,56);
    textBox(product.format,49,78,w-98,48,25,'#DBE8FF',true);
    textBox(product.title,49,booklet?125:100,booklet?w-98:w*.68,booklet?245:175,booklet?59:64,'#FFFFFF',true);
    textBox(product.subtitle,51,booklet?390:290,booklet?w-102:w*.64,booklet?105:78,booklet?29:27,'#F9D58B',true);
    if(booklet&&has(product.formula)){rect(32,h-270,w-64,175,navy,14);textBox(product.formula,53,h-257,w-106,52,40,'#FFFFFF',true);textBox(product.formulaLegend,53,h-197,w-106,102,21,'#DBE8FF');}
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
  const table=(data,x,y,w,h)=>{
    if(!data?.headers?.length||!data?.rows?.length)return;
    const cols=data.headers.length, cw=w/cols, head=64, rh=(h-head)/data.rows.length;
    rect(x,y,w,h,'#FFFFFF',4);
    data.headers.forEach((v,i)=>{rect(x+i*cw,y,cw,head,accent);textBox(v,x+i*cw+7,y+3,cw-14,head-6,19,'#FFFFFF',true);});
    data.rows.forEach((row,i)=>row.forEach((v,j)=>{const xx=x+j*cw,yy=y+head+i*rh;rect(xx,yy,cw,rh,i%2?'#E9EFF4':'#F8FAFC');textBox(v,xx+7,yy+3,cw-14,rh-6,19,ink);line(xx,yy+rh-1,xx+cw,'#B8C6D1');}));
  };
  const sources=(x,y,w,h)=>{
    const rows=(product.sources||[]).filter(has).slice(0,3);
    if(!rows.length)return;
    rect(x,y,w,h,'#EAF1E9',12);
    textBox('Источники',x+18,y+12,w-36,40,26,green,true);
    textBox(rows.map((s,i)=>(i+1)+'. '+s).join('  •  '),x+18,y+59,w-36,h-68,21,ink);
  };
  const sections=(product.sections||[]).slice(0,3);
  const steps=(product.steps||[]).slice(0,4);
  const checklist=(product.checklist||[]).slice(0,4);
  rect(0,0,width,height,paper);
  if (booklet) {
    const fold1=584, fold2=1169;
    cover(fold1,height);
    rect(fold1,0,2,height,'#CCD4DC');
    rect(fold2,0,2,height,'#CCD4DC');
    accentMark(fold1+36,40);
    const hasTable=!!product.table?.rows?.length;
    const centerSections=sections.slice(0,2);
    const slot=hasTable?264:Math.floor((steps.length?720:930)/Math.max(centerSections.length,1));
    centerSections.forEach((item,i)=>section(item,fold1+30,78+i*slot,524,slot-12));
    if(hasTable){
      textBox(product.table.caption||'Рабочая таблица',fold1+36,610,510,46,25,ink,true);
      table(product.table,fold1+30,660,524,405);
    }else if(steps.length)list('Как применять',steps,fold1+37,78+centerSections.length*slot,511,Math.min(250,1130-(78+centerSections.length*slot)),true);
    if(has(product.practicalTip))textBox(product.practicalTip,fold1+37,1080,511,110,23,ink,true);
    const x=fold2+37,w=511;
    rect(x,44,w,55,green,18);textBox(sections[2]?.heading||'Затем — вывод',x+20,50,w-40,46,27,'#FFFFFF',true);
    textBox(sections[2]?.body||product.takeaway,x+4,116,w-8,150,26,ink);
    list('Что проверить',checklist.length?checklist:steps,x,275,w,305,false);
    if(Buffer.isBuffer(product.detailArt)&&product.detailArt.length){
      output.push('<image x="'+x+'" y="604" width="'+w+'" height="290" href="data:image/jpeg;base64,'+product.detailArt.toString('base64')+'" preserveAspectRatio="xMidYMid slice"/>');
    }else if(/планет|гравитац|тяжест/i.test(product.title||'')){
      rect(x,604,w,265,'#EAF1E9',18);
      output.push('<g transform="translate('+ (x+w/2) +' 730)" stroke="#28664F" stroke-width="6" stroke-linecap="round" fill="none"><path d="M -164 -48 L 164 -48 M 0 -48 L 0 90 M -60 90 L 60 90 M -164 -48 L -218 46 L -110 46 Z M 164 -48 L 110 46 L 218 46 Z"/><circle cx="-164" cy="8" r="29" fill="#438BC6" stroke="none"/><circle cx="164" cy="15" r="22" fill="#BE643C" stroke="none"/></g>');
      textBox('Сравнивайте один показатель',x+20,815,w-40,43,22,green,true);
    }else{
      takeaway(x,604,w,265);
    }
    sources(x,916,w,278);
    if(!product.sources?.length&&Buffer.isBuffer(product.detailArt)&&product.detailArt.length)takeaway(x,916,w,278);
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
    takeaway(x,1455,w,175);
    if(product.sources?.length)textBox(product.sources.join(' • '),x,1645,w,80,17,muted);
  }
  output.push('</svg>');
  return sharp(Buffer.from(output.join(''))).png().toBuffer();
}
