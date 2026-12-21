// Single Amvera replica: public lobby and private, same-process project generator.
import {randomBytes,createHmac} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const env=process.env;
env.NEXORA_AMVERA_BOT='1';
env.NEXORA_TELEGRAM_GENERATORS='1';
env.NEXORA_TELEGRAM_PROJECT_CHECKOUT='1';
env.NEXORA_LOBBY_BILLING_ONLY='1';
env.NEXORA_TELEGRAM_ORDER_DIR ||= '/data/nexora-telegram-orders';
const {lobbyOrigin}=await import('./nexora/telegram-hosts.js');
env.APP_URL=env.NEXORA_PUBLIC_LOBBY_URL=env.NEXORA_LOBBY_URL=lobbyOrigin;
const dir=env.NEXORA_TELEGRAM_ORDER_DIR;
await mkdir(dir,{recursive:true,mode:0o700});
// Persist editor signatures through restarts. This key is never reused for payment signatures.
if(!env.NEXORA_LOBBY_BILLING_KEY){
  const path=join(dir,'.editor-root');
  try{await writeFile(path,randomBytes(32),{mode:0o600,flag:'wx'});}
  catch(e){if(e.code!=='EEXIST')throw e;}
  const root=await readFile(path);
  if(root.length!==32)throw Error('Invalid editor root');
  env.NEXORA_LOBBY_BILLING_KEY=createHmac('sha256',root).update('nexora-local-projects-v1').digest('hex');
}
if(env.NEXORA_LOBBY_BILLING_KEY.length<32)throw Error('Invalid local service key');
await import('./nexora/server.js');
