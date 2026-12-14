// lib/run/nflFlag.js - THE RUN · NFL's switch, on its own so the Games registry
// can ask it without loading the engine (lib/run/cfpFlag.js's twin). PURE. Fail
// closed: only the exact word 'on' (any case, trimmed) opens the public door -
// unset, 'off', 'true', '1' are all OFF.
export const runNflOn = (env = process.env) => String(env?.RUN_NFL ?? '').trim().toLowerCase() === 'on';
