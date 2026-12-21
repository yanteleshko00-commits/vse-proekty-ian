import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {createGithubPublisherAuth} from '../telegram-github-auth.js';
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const now=1700000000000,t=now/1000;
const base={iss:'https://token.actions.githubusercontent.com',aud:'https://nexora-lobby.onrender.com/telegram-github',repository:'yanteleshko00-commits/vse-proekty-ian',repository_id:'1408684197',actor_id:'329242371',workflow_ref:'yanteleshko00-commits/vse-proekty-ian/.github/workflows/nexora-channel.yml@refs/heads/main',ref:'refs/heads/main',event_name:'issues',run_attempt:'1',runner_environment:'github-hosted',jti:'token-1',iat:t,nbf:t-1,exp:t+300};
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
function jwt(changes={},headChanges={},badSignature=false){
 const h=encode({alg:'RS256',kid:'test',...headChanges}),p=encode({...base,...changes}),s=sign('RSA-SHA256',Buffer.from(h+'.'+p),privateKey);
 if(badSignature)s[0]^=1;
 return 'Bearer '+h+'.'+p+'.'+s.toString('base64url');
}
test('only signed owner workflow identity can publish; reject wrong audience, identity, replay and reruns',async()=>{
 const auth=createGithubPublisherAuth({now:()=>now,fetcher:async url=>{
  assert.equal(url,'https://token.actions.githubusercontent.com/.well-known/jwks');
  return {ok:true,json:async()=>({keys:[{...publicKey.export({format:'jwk'}),kid:'test',alg:'RS256',use:'sig'}]})};
 }});
 for(const changes of [{actor_id:'100'},{repository_id:'100'},{workflow_ref:'another'},{ref:'refs/heads/another'},{event_name:'pull_request'},{run_attempt:'2'},{aud:'another'},{exp:t-1},{nbf:t+100}])assert.equal(await auth(jwt(changes)),false);
 assert.equal(await auth(jwt({}, {}, true)),false);
 assert.equal(await auth(jwt({}, {alg:'none'})),false);
 assert.equal(await auth('Bearer invalid'),false);
 assert.equal(await auth(jwt()),true);
 assert.equal(await auth(jwt()),false);
 assert.equal(await auth(jwt({jti:'token-2'})),true);
});
