// lib/run/cfpFlag.js - THE RUN · CFP's switch, on its own so the Games
// registry can ask it without loading the engine. PURE. Fail closed: only the
// exact word 'on' (any case, trimmed) opens the public door - unset, 'off',
// 'true', '1' are all OFF.
export const runCfpOn = (env = process.env) => String(env?.RUN_CFP ?? '').trim().toLowerCase() === 'on';
