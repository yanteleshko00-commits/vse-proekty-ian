import {setTimeout as delay} from 'node:timers/promises';
import {legacyLobby, lobbyOrigin} from './telegram-hosts.js';

const ownedHooks = new Set([legacyLobby, lobbyOrigin].map(base => base + '/telegram-user-webhook'));
const target = 'nexoratopnewsbot';

// This mode is for a single instance in Moscow. Keep the cursor on a transient
// failure, and never remove a webhook that does not belong to this deployment.
export async function runPolling({api, dispatch, signal, sleep=delay, log=console.info}) {
  let offset, ready=false, failures=0, connected=false;
  while (!signal.aborted) {
    try {
      if (!ready) {
        const me=await api('getMe');
        if (me?.is_bot!==true || me.username?.toLowerCase()!==target) {
          log('[telegram] wrong_bot');return;
        }
        const hook=await api('getWebhookInfo');
        if (typeof hook?.url!=='string') throw new Error('invalid_info');
        if (hook.url) {
          if (!ownedHooks.has(hook.url)) {log('[telegram] foreign_webhook_preserved');return;}
          if (await api('deleteWebhook',{drop_pending_updates:false})!==true) throw new Error('migration_failed');
          if ((await api('getWebhookInfo'))?.url!=='') throw new Error('migration_pending');
        }
        ready=true;
        log('[telegram] identity verified, polling @NexoraTopNewsBot');
      }
      const updates=await api('getUpdates',{offset,timeout:25,limit:10,allowed_updates:['message','callback_query']},signal);
      if (!Array.isArray(updates)) throw new Error('invalid_updates');
      if (!connected) {log('[telegram] polling connected');connected=true;}
      for (const update of updates) {
        if (signal.aborted) return;
        if (!Number.isSafeInteger(update?.update_id)) throw new Error('invalid_update_id');
        if (offset!==undefined && update.update_id<offset) continue;
        const status=await dispatch(update);
        if (status===429 || status>=500 || !status) throw new Error('busy');
        offset=update.update_id+1;
      }
      failures=0;
    } catch(e) {
      if (signal.aborted) return;
      // No Telegram error bodies, URLs, chat IDs or tokens in the logs.
      const status=Number(e?.status)||0;
      if (status===401 || status===404) {log('[telegram] token rejected');return;}
      if (status===409) {
        // A second instance can overlap a rollout. Never fight a newer webhook.
        try {if ((await api('getWebhookInfo'))?.url) {log('[telegram] webhook active, polling stopped');return;}}catch{}
      }
      const ms=Math.min(60000,1000*2**Math.min(failures++,6));
      if (failures===1||failures%5===0) log('[telegram] retry status='+status);
      connected=false;
      await sleep(Math.max(ms,Math.min(300,Number(e?.retryAfter)||0)*1000),undefined,{signal}).catch(()=>{});
    }
  }
}
