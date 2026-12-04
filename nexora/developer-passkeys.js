import crypto from 'node:crypto';
import {clientIP, createRateLimiter} from './runtime-config.js';

const duration = 2 * 60 * 1000;
const challenges = new Map();
const recentlyRemoved = new Map();
const allowLogin = createRateLimiter({minute: 8, hour: 45});
const actions = new Set(['login_options', 'login_verify', 'register_options', 'register_verify', 'list', 'remove']);

export function passkeyOrigin(req) {
  const secret = process.env.NEXORA_CONSOLE_SECRET || '';
  const serviceKey = process.env.AUTH_SERVICE_API_KEY || '';
  if (secret.length < 32 || serviceKey.length < 32) return null;
  try {
    const url = new URL(process.env.NEXORA_PASSKEY_ORIGIN || 'https://nexora-lobby.onrender.com');
    const local = process.env.NODE_ENV !== 'production' && url.protocol === 'http:' && url.hostname === 'localhost';
    if ((!local && url.protocol !== 'https:') || url.href !== url.origin + '/' || req.headers.host !== url.host) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function prune() {
  const now = Date.now();
  for (const [id, state] of challenges) if (state.expires <= now) challenges.delete(id);
  for (const [id, expires] of recentlyRemoved) if (expires <= now) recentlyRemoved.delete(id);
}

export async function handlePasskey(req, {action, origin, authUrl, admin, read, validNonce, json, login, registered, revoke}) {
  if (!actions.has(action)) return json(404, {error: 'not_found'});
  if (!origin) return json(503, {error: 'passkeys_unavailable'});
  if (req.headers.origin !== origin || !String(req.headers['content-type'] || '').startsWith('application/json')) {
    return json(403, {error: 'forbidden'});
  }

  const loginAction = action.startsWith('login_');
  if (!loginAction && !admin) return json(401, {error: 'unauthorized'});
  const canManage = admin?.method === 'totp' && Date.now() - admin.issuedAt <= 5 * 60000;
  if (!loginAction && action !== 'list' && !canManage) {
    return json(403, {error: 'fresh_totp_required'});
  }
  if (loginAction && !allowLogin(clientIP(req))) return json(429, {error: 'passkey_rate_limited'});

  let input;
  try { input = JSON.parse(await read()); } catch { return json(400, {error: 'invalid_request'}); }
  if (!input || typeof input !== 'object') return json(400, {error: 'invalid_request'});
  if (loginAction && !validNonce(input.csrf)) return json(403, {error: 'stale_passkey_form'});
  prune();

  const binding = loginAction ? input.csrf : admin.token;
  const options = action.endsWith('_options');
  const verify = action.endsWith('_verify');
  const ceremony = loginAction ? 'login' : 'register';
  const payload = {action};
  if (options && challenges.size >= 300) return json(429, {error: 'passkey_rate_limited'});
  if (verify) {
    const state = challenges.get(input.requestId);
    if (!state || state.binding !== binding || state.ceremony !== ceremony) {
      return json(403, {error: 'stale_passkey_form'});
    }
    challenges.delete(input.requestId);
    payload.challenge = state.challenge;
    payload.response = input.credential;
  }
  if (action === 'remove') payload.id = input.id;

  let response, data;
  try {
    response = await fetch(authUrl + '/v1/console/passkeys', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: 'Bearer ' + process.env.NEXORA_CONSOLE_SECRET,
        'X-Service-Id': process.env.AUTH_SERVICE_CLIENT_ID || 'nexora',
        'X-Service-Api-Key': process.env.AUTH_SERVICE_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    data = await response.json();
  } catch {
    return json(503, {error: 'passkeys_unavailable'});
  }
  if (!response.ok) {
    const known = ['invalid_passkey', 'passkey_not_added', 'passkey_limit', 'invalid_request'];
    const code = known.includes(data?.error) ? data.error : 'passkeys_unavailable';
    return json(code === 'passkeys_unavailable' ? 503 : response.status, {error: code});
  }
  if (options) {
    if (!data?.challenge) return json(503, {error: 'passkeys_unavailable'});
    if (challenges.size >= 300) return json(429, {error: 'passkey_rate_limited'});
    const requestId = crypto.randomBytes(24).toString('base64url');
    challenges.set(requestId, {challenge: data.challenge, ceremony, binding, expires: Date.now() + duration});
    return json(200, {options: data, requestId});
  }
  if (action === 'login_verify') {
    if (data?.ok !== true || recentlyRemoved.has(input.credential?.id)) return json(401, {error: 'invalid_passkey'});
    return login(input.credential.id);
  }
  if (action === 'register_verify' && data?.ok === true) registered();
  if (action === 'remove' && data?.ok === true) {
    recentlyRemoved.set(input.id, Date.now() + duration);
    revoke(input.id);
  }
  if (action === 'list') return json(200, {...data, canManage});
  return json(200, data);
}
