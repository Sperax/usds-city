/** Which three.ws clips play what the simulation asks for. Plain data, shared with scripts/check-poses.mjs. */

/** Semantic animation names from the sim → three.ws clip names (male / female gait). */
export const CLIPS = {
  walk: { m: 'walk', f: 'av-walk-feminine' },
  run: { m: 'jog', f: 'jog' },
  idle: { m: 'av-idle-male', f: 'av-idle-female' },
  work: { m: 'av-idle-breath', f: 'av-idle-breath' },
  serve: { m: 'xbot-agree', f: 'xbot-agree' },
  pay: { m: 'think', f: 'think' },
  sit: { m: 'sitidle', f: 'sitidle' },
  'sit-high': { m: 'sitidle', f: 'sitidle' },
  'sit-think': { m: 'sitloop', f: 'sitloop' },
  dance: { m: ['av-dance-shuffle', 'av-rap-dance', 'dance'], f: ['av-dance-shuffle', 'rumba', 'av-offabean-dance'] },
  groove: { m: 'av-listening-music', f: 'av-listening-music' },
  dj: { m: 'av-banging-tunes', f: 'av-banging-tunes' },
  play: { m: 'av-conductor', f: 'av-conductor' },
  cut: { m: 'xbot-agree', f: 'xbot-agree' },
  chat: { m: ['nod', 'shrug', 'xbot-agree', 'think'], f: ['nod', 'xbot-agree', 'shrug', 'think'] },
  cheer: { m: 'av-cheering', f: 'av-cheering' },
  shrug: { m: 'shrug', f: 'shrug' },
  wave: { m: 'wave', f: 'wave' },
  // Conversation emotes.
  laugh: { m: 'av-joy', f: 'av-joy' },
  nod: { m: 'nod', f: 'nod' },
  point: { m: 'point', f: 'point' },
  think: { m: 'think', f: 'think' },
  facepalm: { m: 'facepalm', f: 'facepalm' },
  phone: { m: 'av-call-me', f: 'av-call-me' },
  sigh: { m: 'xbot-sad-pose', f: 'xbot-sad-pose' },
};
/** Gaits: the simulation supplies their forward motion. */
export const IN_PLACE = new Set(['walk', 'av-walk-feminine', 'jog']);
