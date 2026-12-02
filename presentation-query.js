// Canonicalise image searches by meaning, not cosmetic word order, punctuation
// or an appended slide number. Missing/boilerplate-only queries stay invalid.
const filler=new Set((
  'a an the and with of in on for by at from to photograph photo photography illustration artwork '+
  'educational editorial realistic photorealistic detailed image picture high quality distinct different '+
  'scene slide angle view closeup close up shot visual stock'
).split(' '));
export function presentationQueryKey(query){
  if(typeof query!=='string')return '';
  const words=query.slice(0,180).toLowerCase().match(/[a-z][a-z0-9]*/g)||[];
  return [...new Set(words.filter(word=>!filler.has(word)))].sort().join(' ');
}
