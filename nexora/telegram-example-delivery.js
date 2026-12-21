import {projectOrigin,amvera} from './telegram-hosts.js';
// Fixed-origin demo-only delivery; never accept user-supplied URLs or private order IDs.
const base=projectOrigin;
const slugPattern=/^(nexora|survival|ecology|technology|health|space|art)$/;
const maxBytes=40*1024*1024;
export function selectExamples(data){
 const seen=new Set(),items=[];
 for(const item of Array.isArray(data?.items)?data.items:[]){
  if(!slugPattern.test(item?.slug||'')||seen.has(item.slug)||typeof item.topic!=='string'||item.topic.length>180||!item.topic.trim())continue;
  seen.add(item.slug);items.push({slug:item.slug,topic:item.topic});
  if(items.length===3)break;
 }
 return items;
}
async function download(fetcher,slug,kind){
 const r=await fetcher((amvera?'http://127.0.0.1:10001':base)+'/api/project-examples/'+slug+'/'+kind,{redirect:'error',signal:AbortSignal.timeout(35000)});
 if(!r.ok)throw Error('example_download');
 const expected=kind==='archive'?'application/zip':'application/pdf';
 if(!String(r.headers.get('content-type')||'').toLowerCase().startsWith(expected)||Number(r.headers.get('content-length')||0)>maxBytes||!r.body)throw Error('example_download');
 const chunks=[];let total=0;
 for await(const chunk of r.body){total+=chunk.length;if(total>maxBytes)throw Error('example_size');chunks.push(Buffer.from(chunk));}
 const b=Buffer.concat(chunks,total);
 if(kind==='archive'?b.subarray(0,4).toString('hex')!=='504b0304':b.subarray(0,5).toString()!=='%PDF-')throw Error('example_format');
 return b;
}
export function createExampleDelivery({request,sendText,sendFile,fetcher=fetch,sleep=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now}){
 const active=new Set(),last=new Map();
 const rows=[[{text:'🚀 Создать свой проект',callback_data:'gen_project'}],[{text:'📚 Каталог на сайте',url:base+'/project-examples.html'}]];
 const retryRows=[[{text:'🔄 Посмотреть примеры',callback_data:'project_examples'}],...rows];
 async function deliver(chat){
  if(active.has(chat)){await sendText(chat,'⏳ Примеры уже подготавливаются.');return;}
  if(active.size>=8){await sendText(chat,'Каталог сейчас занят. Попробуйте ещё раз.',retryRows);return;}
  if(last.has(chat)&&now()-last.get(chat)<30000){await sendText(chat,'Примеры уже отправлены. Их можно открыть в чате или каталоге.',rows);return;}
  active.add(chat);
  try{
   await sendText(chat,'📚 Подбираем лучшие реальные проекты NEXORA…');
   let data=await request('catalog-list',chat),items=selectExamples(data);
   if(items.length<2&&data.preparing){
    await sendText(chat,'Первые демонстрационные работы ещё создаются. Как только будут готовы два примера, бот отправит их сюда.');
    for(let i=0;i<48&&items.length<2&&data.preparing;i++){await sleep(12000);data=await request('catalog-list',chat);items=selectExamples(data);}
   }
   if(items.length<2){await sendText(chat,'Пока нет двух готовых демонстрационных проектов. Откройте каталог позже.',retryRows);return;}
   let sent=0;
   for(const item of items){
    try{
     const [pdf,zip]=await Promise.all([download(fetcher,item.slug,'presentation'),download(fetcher,item.slug,'archive')]);
     const name=item.topic.replace(/[\/\\:*?"<>|\u0000-\u001f]/g,' ').trim().slice(0,100)||'Пример проекта';
     await sendFile(chat,name+' — презентация.pdf',pdf);
     await sendFile(chat,name+' — полный проект.zip',zip);
     sent++;
    }catch(e){console.warn('[telegram-example-delivery]',item.slug,e?.name||'Error');}
   }
   if(sent)last.set(chat,now());
   await sendText(chat,sent>=2?'✨ Вот лучшие готовые примеры, созданные NEXORA. В каждом архиве — полный комплект материалов. Хотите создать свой проект?':sent?'Отправлен один доступный пример. Остальные файлы временно недоступны.':'Не удалось отправить примеры. Попробуйте ещё раз.',sent>=2?rows:retryRows);
  }catch{await sendText(chat,'⚠️ Каталог временно недоступен. Попробуйте ещё раз.',retryRows).catch(()=>{});}
  finally{active.delete(chat);if(last.size>1000)for(const [k,v] of last)if(now()-v>30000)last.delete(k);}
 }
 return {deliver};
}
