// The destination of signed Telegram/editor links must never come from the request.
export const amvera = process.env.NEXORA_AMVERA_BOT === '1';
export const legacyLobby = 'https://nexora-lobby.onrender.com';
export const legacyGenerator = 'https://vse-proekty-ian.onrender.com';
export const lobbyOrigin = amvera ? 'https://nexora-lobby-yan12312.msk1.amvera.tech' : legacyLobby;
export const projectOrigin = amvera ? lobbyOrigin : legacyGenerator;
