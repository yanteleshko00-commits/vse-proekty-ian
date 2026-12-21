import {createPublicKey,verify} from 'node:crypto';
const ISSUER='https://token.actions.githubusercontent.com';
const REPOSITORY='yanteleshko00-commits/vse-proekty-ian';
const WORKFLOW=REPOSITORY+'/.github/workflows/nexora-channel.yml@refs/heads/main';
const AUDIENCE='https://nexora-lobby.onrender.com/telegram-github';
export function createGithubPublisherAuth({fetcher=fetch,now=Date.now}={}){
 let keys=[],expires=0;const used=new Map();
 return async function authorize(header){
  try{
   if(typeof header!=='string'||header.length>12000||!header.startsWith('Bearer '))return false;
   const pieces=header.slice(7).split('.');
   if(pieces.length!==3||pieces.some(p=>!p||!/^[A-Za-z0-9_-]+$/.test(p)))return false;
   const [h,p,s]=pieces,head=JSON.parse(Buffer.from(h,'base64url')),claims=JSON.parse(Buffer.from(p,'base64url')),t=Math.floor(now()/1000);
   if(head.alg!=='RS256'||typeof head.kid!=='string'||claims.iss!==ISSUER||claims.aud!==AUDIENCE||claims.repository!==REPOSITORY||String(claims.repository_id)!=='1408684197'||String(claims.actor_id)!=='329242371'||claims.workflow_ref!==WORKFLOW||claims.ref!=='refs/heads/main'||claims.event_name!=='issues'||String(claims.run_attempt)!=='1'||claims.runner_environment!=='github-hosted'||typeof claims.jti!=='string'||!Number.isInteger(claims.exp)||!Number.isInteger(claims.nbf)||!Number.isInteger(claims.iat)||claims.exp<=t||claims.nbf>t+15||claims.iat>t+15||claims.iat<t-600||claims.exp-claims.iat>600)return false;
   if(now()>=expires||!keys.some(k=>k.kid===head.kid)){
    const r=await fetcher(ISSUER+'/.well-known/jwks',{redirect:'error',signal:AbortSignal.timeout(6000)});
    if(!r.ok)return false;
    const data=await r.json();if(!Array.isArray(data.keys))return false;
    keys=data.keys;expires=now()+300000;
   }
   const jwk=keys.find(k=>k.kid===head.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256')&&(!k.use||k.use==='sig'));
   if(!jwk||!verify('RSA-SHA256',Buffer.from(h+'.'+p),createPublicKey({key:jwk,format:'jwk'}),Buffer.from(s,'base64url')))return false;
   for(const [id,exp] of used)if(exp<=t)used.delete(id);
   if(used.has(claims.jti)||used.size>=1000)return false;
   used.set(claims.jti,claims.exp);
   return true;
  }catch{return false;}
 };
}
