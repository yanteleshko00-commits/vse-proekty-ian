// Deterministic check only for bare, unambiguous integer quadratics with
// a literal zero on the right, and only for fully parsed integer answers.
export function checkIntegerQuadratic(problem, answer) {
  if(typeof problem!=='string'||typeof answer!=='string'||/\d\s+\d/u.test(problem))return null;
  const expression=problem.trim().replace(/^(?:реши(?:те)?(?:\s+(?:квадратное\s+)?уравнение)?|найди(?:те)?\s+корни(?:\s+уравнения)?)\s*[:.]?\s*/iu,'')
    .replace(/[−–]/gu,'-').replace(/²/gu,'^2').replace(/х/giu,'x').replace(/\s+/gu,'');
  const equation=expression.match(/^([+-]?\d{0,3})x\^2(?:([+-]\d{0,3})x)?([+-]\d{1,3})?=0[.;]?$/iu);
  if(!equation)return null;
  const coefficient=(value,fallback)=>value===undefined?fallback:value==='-'?-1:value==='+'||value===''?1:Number(value);
  const a=coefficient(equation[1],1),b=coefficient(equation[2],0),c=coefficient(equation[3],0);
  if(!a)return null;
  const discriminant=b*b-4*a*c;
  // The domain is implicit; do not make a claim about complex or irrational roots.
  if(discriminant<0)return null;
  const d=Math.sqrt(discriminant);
  if(!Number.isInteger(d))return null;
  const expected=[...new Set([(-b+d)/(2*a),(-b-d)/(2*a)])].sort((x,y)=>x-y);
  if(!expected.every(Number.isInteger))return null;
  const solution=answer.trim().replace(/[−–]/gu,'-').replace(/х/giu,'x').replace(/[₁₂]/gu,x=>x==='₁'?'1':'2')
    .replace(/^ответ\s*:\s*/iu,'').replace(/[.!]$/u,'');
  const pieces=solution.split(/\s*[,;]\s*|\s+и\s+/iu);
  if(pieces.length<1||pieces.length>2)return null;
  const parsed=pieces.map(piece=>piece.match(/^\s*(?:x(?:_?[12])?\s*=\s*)?([+-]?\d{1,6})\s*$/iu));
  if(parsed.some(x=>!x))return null;
  const actual=[...new Set(parsed.map(piece=>Number(piece[1])))].sort((x,y)=>x-y);
  return {
    valid:expected.length===actual.length&&expected.every((x,i)=>x===actual[i]),
    verification:expected.map(x=>'при x = '+x+': '+(a*x*x)+' + ('+(b*x)+') + ('+c+') = 0').join('; ')+'.'
  };
}


// Recognize only the cancellable integer form (x² − a²)/(x − a) = b.
// The denominator's excluded value survives cancellation.
export function checkCancellableRationalEquation(problem, answer) {
  if(typeof problem!=='string'||typeof answer!=='string'||/\d\s+\d/u.test(problem))return null;
  const equation=problem.trim().replace(/^(?:реши(?:те)?(?:\s+(?:дробно-рациональное\s+)?уравнение)?)\s*[:.]?\s*/iu,'')
    .replace(/[−–]/gu,'-').replace(/²/gu,'^2').replace(/х/giu,'x').replace(/\s+/gu,'');
  const match=equation.match(/^\(x\^2-(\d{1,6})\)\/\(x([+-]\d{1,3})\)=([+-]?\d{1,6})[.!;]?$/iu);
  if(!match)return null;
  const excluded=-Number(match[2]),right=Number(match[3]);
  if(Number(match[1])!==excluded*excluded)return null;
  const root=right-excluded;
  const result=answer.trim().replace(/^ответ\s*:\s*/iu,'').replace(/[−–]/gu,'-').replace(/х/giu,'x');
  const noRoots=/^(?:действительных )?(?:корней|решений) нет(?:$|[.,;:!\s])/iu.test(result);
  const number=result.match(/^(?:x\s*=\s*)?([+-]?\d{1,7})[.!]?$/iu);
  if(!noRoots&&!number)return null;
  const noSolution=root===excluded;
  return {
    valid:noSolution?noRoots:Boolean(number&&Number(number[1])===root),
    verification:noSolution
      ? 'Кандидат x = '+root+' обращает знаменатель в ноль и исключается из ОДЗ. Корней нет.'
      : 'ОДЗ: x ≠ '+excluded+'. При x = '+root+' знаменатель равен '+(root-excluded)+', исходная дробь равна '+right+'.'
  };
}
