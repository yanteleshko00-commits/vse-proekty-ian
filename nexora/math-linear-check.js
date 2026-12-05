// Conservative independent check of simple one-variable integer linear equations.
// Unknown formats are not graded: this is not a general symbolic solver.
export function checkSimpleLinearAnswer(problem,answer){
 const text=String(problem||'').trim().replace(/^(?:решите|реши|найдите|найди)\s+(?:линейное\s+)?уравнение\s*[:：]?\s*/iu,'').replace(/[.!?]\s*$/,'').replace(/−/g,'-').replace(/×/g,'*').replace(/\s+/g,'').toLowerCase();
 const match=text.match(/^([+-]?\d{0,6})\*?([xyх])([+-]\d{1,6})?=([+-]?\d{1,6})$/u);
 if(!match)return null;
 const a=match[1]===''||match[1]==='+'?1:match[1]==='-'?-1:Number(match[1]);
 const b=Number(match[3]||0),c=Number(match[4]);
 if(!a)return null;
 const result=String(answer||'').trim().replace(/^(?:ответ)\s*:\s*/iu,'').replace(/[.;]\s*$/,'').replace(/−/g,'-').replace(/\s+/g,'').toLowerCase();
 const out=result.match(/^(?:([xyх])=)?([+-]?\d{1,10})(?:([.,])(\d{1,8})|\/([1-9]\d{0,8}))?$/u);
 if(!out)return null;
 const canonical=v=>v==='х'?'x':v;
 if(out[1]&&canonical(out[1])!==canonical(match[2]))return false;
 let n=Number(out[2]),d=1;
 if(out[4]){d=10**out[4].length;n=n*d+(out[2].startsWith('-')?-1:1)*Number(out[4]);}
 if(out[5])d=Number(out[5]);
 if(!Number.isSafeInteger(n)||!Number.isSafeInteger(d))return null;
 return BigInt(a)*BigInt(n)+BigInt(b)*BigInt(d)===BigInt(c)*BigInt(d);
}
