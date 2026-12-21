// Fixed, licensed Pexels stock photos. Never fetch a client-supplied URL.
const ids={hero:5717837,install:20895993,friends:4350223,telegram:10155095,purchase:7191163};
const fallback={hero:'project',install:'project',friends:'chat',telegram:'text',purchase:'project'};
const cache=new Map();
export async function questPhoto(kind,{fetcher=fetch,now=Date.now}={}){
 if(!Object.hasOwn(ids,kind))return null;
 const old=cache.get(kind);if(old&&old.until>now())return old.promise;
 const id=ids[kind],entry={until:now()+86400000,promise:null};
 entry.promise=(async()=>{
  try{
   const url='https://images.pexels.com/photos/'+id+'/pexels-photo-'+id+'.jpeg?auto=compress&cs=tinysrgb&w='+(kind==='hero'?1000:320);
   const r=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(6000)});
   if(!r.ok||!/^image\/jpeg/i.test(r.headers.get('content-type')||''))throw Error('photo unavailable');
   const reader=r.body.getReader(),chunks=[];let length=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>1500000){await reader.cancel();throw Error('photo too large');}chunks.push(value);}}finally{reader.releaseLock();}
   const bytes=Buffer.concat(chunks,length);if(bytes[0]!==255||bytes[1]!==216)throw Error('invalid JPEG');
   return {bytes};
  }catch{entry.until=now()+60000;return {fallback:'/studio-art/'+fallback[kind]+'?v=2'};}
 })();
 cache.set(kind,entry);return entry.promise;
}
