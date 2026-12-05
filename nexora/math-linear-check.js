// Verify unambiguous integer linear equations by substituting the proposed root.
export function checkSimpleLinearAnswer(problem,answer){
 if(/\d\s+\d/u.test(problem)||/\d\s+\d/u.test(answer))return null;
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
 if(out[1]&&canonical(out[1])!==canonical(match[2]))return {valid:false};
 let n=Number(out[2]),d=1;
 if(out[4]){d=10**out[4].length;n=n*d+(out[2].startsWith('-')?-1:1)*Number(out[4]);}
 if(out[5])d=Number(out[5]);
 if(!Number.isSafeInteger(n)||!Number.isSafeInteger(d))return null;
 const term=BigInt(a)*BigInt(n);
 const rhs=BigInt(c)*BigInt(d);
 const substituted=d===1?String(term):term+'/'+d;
 return {
  valid:term+BigInt(b)*BigInt(d)===rhs,
  verification:`при ${match[2]} = ${out[2]}${out[4]?out[3]+out[4]:out[5]?'/'+out[5]:''}: ${substituted} + (${b}) = ${c}.`
 };
}
