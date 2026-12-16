/**
 * The residents' inner lives: personality traits, moods and what caused them,
 * skills that improve with practice, friendships, small wants and one big goal.
 *
 * CitySim owns the bodies (where people are, lines, payments) and tells this
 * module what happened to whom. In return it says what each resident feels
 * like doing, as small bonuses on the options the simulation already scores.
 * It never starts a payment and never changes a price: in live mode a good
 * mood can only make a resident more or less likely to walk up to a stall.
 *
 * Seeded and deterministic like the rest of shared/: no DOM, Node or chain.
 */
import { AGENTS, NEEDS, SIM_SECONDS_PER_HOUR, STALLS } from './world.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const hours = (h) => h * SIM_SECONDS_PER_HOUR;

// ── Moods ───────────────────────────────────────────────────────

/** Every emotion a resident can be in. `good` ones lift the mood score, the others lower it. */
export const EMOTIONS = {
  fine: { label: 'Fine', icon: '🙂', color: '#cfd6dd', good: true },
  happy: { label: 'Happy', icon: '😊', color: '#7cf2c8', good: true },
  energized: { label: 'Energized', icon: '⚡', color: '#ffd166', good: true },
  focused: { label: 'Focused', icon: '🎯', color: '#8fb8ff', good: true },
  inspired: { label: 'Inspired', icon: '✨', color: '#7fe3ff', good: true },
  confident: { label: 'Confident', icon: '😎', color: '#c4a7ff', good: true },
  playful: { label: 'Playful', icon: '😄', color: '#ff9edb', good: true },
  touched: { label: 'Touched', icon: '🥰', color: '#ff8fa3', good: true },
  bored: { label: 'Bored', icon: '😐', color: '#9aa0a6', good: false },
  sad: { label: 'Sad', icon: '😢', color: '#6f8fd8', good: false },
  tense: { label: 'Tense', icon: '😤', color: '#ff7a5c', good: false },
  tired: { label: 'Tired', icon: '🥱', color: '#a68bc4', good: false },
  uncomfortable: { label: 'Uncomfortable', icon: '😖', color: '#d8a24a', good: false },
  embarrassed: { label: 'Embarrassed', icon: '😳', color: '#f2b441', good: false },
};

/** What a mood makes people keener on: bonuses per kind of option, or per stall. */
const MOOD_PULL = {
  happy: { chat: 2 },
  energized: { work: 2, wander: 2, dj: 2 },
  focused: { work: 5 },
  inspired: { work: 4, busker: 2 },
  confident: { work: 3, chat: 3 },
  playful: { dj: 4, chess: 2, watch: 2 },
  touched: { chat: 4, florist: 2 },
  bored: { watch: 4, dj: 4, chess: 4, busker: 2, work: -3 },
  sad: { chat: 5, fire: 3, work: -3 },
  tense: { wander: 4, fire: 2, chat: -3 },
  tired: { sit: 6, coffee: 5, work: -3 },
  uncomfortable: { bakery: 4, fruit: 4, work: -2 },
  embarrassed: { barber: 6, chat: -2 },
};

/** What a low need feels like: desperate, low, and starting to show. */
const NEED_FEELINGS = [
  ['hunger', 'uncomfortable', 'Starving', 'Hungry', 'Could eat'],
  ['energy', 'tired', 'Running on empty', 'Needs a rest', 'Flagging a little'],
  ['fun', 'bored', 'Bored stiff', 'Could use some fun', 'Getting restless'],
  ['social', 'sad', 'Very lonely', 'Wants company', 'Missing a good chat'],
  ['style', 'embarrassed', 'Looking rough', 'Overdue a trim'],
];

/** How a mood shows in someone's walk, as a share of the usual speed. */
export const PACE = { energized: 1.15, playful: 1.1, confident: 1.08, inspired: 1.05, sad: 0.82, tired: 0.75, bored: 0.9 };
export const paceOf = (mood) => (Object.hasOwn(PACE, mood) ? PACE[mood] : 1);

/** Needs that stop everything when they run out, and how low that is. */
const BREAKING = ['energy', 'hunger'];
const BREAKS_AT = 5;

// ── Traits ──────────────────────────────────────────────────────

/**
 * Personality. `decay` scales how fast a need runs down, `pull` nudges what
 * the resident chooses (per kind of option or stall), `learn` scales practice,
 * and `calm` softens bad feelings.
 */
export const TRAITS = {
  ambitious: { label: 'Ambitious', text: 'Works longer hours and aims high', pull: { work: 4 } },
  witty: { label: 'Witty', text: 'Never short of a line', pull: { chat: 2 } },
  curious: { label: 'Curious', text: 'Has to know what is going on over there', pull: { wander: 3, watch: 1 } },
  foodie: { label: 'Foodie', text: 'Thinks about the next meal during this one', decay: { hunger: 1.2 }, pull: { bakery: 3, fruit: 3 } },
  kind: { label: 'Kind', text: 'Makes friends faster', friend: 1 },
  romantic: { label: 'Romantic', text: 'Flowers, firelight, long talks', pull: { florist: 3, fire: 2 } },
  stylish: { label: 'Stylish', text: 'Notices a hair out of place', decay: { style: 1.5 }, pull: { barber: 4 } },
  outgoing: { label: 'Outgoing', text: 'Wilts when alone', decay: { social: 1.35 }, pull: { chat: 4 } },
  calm: { label: 'Calm', text: 'Bad news slides right off', calm: 0.6 },
  thoughtful: { label: 'Thoughtful', text: 'Happy in their own company', decay: { social: 0.75 }, pull: { chess: 3 } },
  'night-owl': { label: 'Night owl', text: 'Gets going when others fade', decay: { energy: 0.8 } },
  'music-lover': { label: 'Music lover', text: 'Drifts toward any speaker', pull: { dj: 3, busker: 3, watch: 3 } },
  creative: { label: 'Creative', text: 'Picks things up quickly', learn: 1.3 },
  perfectionist: { label: 'Perfectionist', text: 'Good enough never is', learn: 1.2, pull: { work: 2 } },
  dreamy: { label: 'Dreamy', text: 'Loses track of time', pull: { wander: 3, fire: 2, work: -2 } },
  blunt: { label: 'Blunt', text: 'Says it as it is', friend: -1 },
};

/** What a set of traits adds up to, worked out once: these are read on every step of the simulation. */
function natureOf(traits) {
  const nature = { decay: Object.fromEntries(NEEDS.map((n) => [n, 1])), pull: {}, learn: 1, calm: 1, friend: 0 };
  for (const t of traits.map((id) => TRAITS[id])) {
    for (const [n, k] of Object.entries(t.decay || {})) nature.decay[n] *= k;
    for (const [k, v] of Object.entries(t.pull || {})) nature.pull[k] = (nature.pull[k] || 0) + v;
    nature.learn *= t.learn ?? 1;
    nature.calm *= t.calm ?? 1;
    nature.friend += t.friend ?? 0;
  }
  return nature;
}

// ── Skills ──────────────────────────────────────────────────────

export const SKILLS = {
  brewing: 'Coffee making',
  baking: 'Baking',
  trading: 'Trading',
  barbering: 'Barbering',
  chess: 'Chess',
  mixing: 'DJing',
  songwriting: 'Songwriting',
  floristry: 'Floristry',
  charisma: 'Charisma',
  dancing: 'Dancing',
};
/** The skill each stall runs on. */
export const TRADE = { coffee: 'brewing', bakery: 'baking', fruit: 'trading', barber: 'barbering', chess: 'chess', dj: 'mixing', busker: 'songwriting', florist: 'floristry' };
export const MAX_LEVEL = 10;
/** Practice points needed to be at `level`. Level 1 takes a few tries, level 10 a few weeks of nights. */
const POINTS = Array.from({ length: MAX_LEVEL + 1 }, (_, l) => Math.round(30 * l ** 1.6));
export const pointsFor = (level) => POINTS[level];
export function levelOf(points) {
  let l = 0;
  while (l < MAX_LEVEL && points >= POINTS[l + 1]) l++;
  return l;
}

// ── Relationships ───────────────────────────────────────────────

/** How a friendship score reads, from best to worst. */
const STAGES = [
  [80, 'best friends'], [50, 'good friends'], [20, 'friends'], [-10, 'acquaintances'], [-40, 'not keen'], [-101, 'rivals'],
];
export const stageOf = (score) => STAGES.find(([min]) => score >= min)[1];
const FRIENDS_AT = 20;
/** Hours apart before a tie starts to loosen, and by how much an hour after that. */
const FADE_AFTER_HOURS = 12;
const FADE = 0.4;
const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
/** Who was already close when the square opened. Everyone else starts as a neighbour. */
const TIES = { 'mara|theo': 26, 'dario|kofi': 30, 'juno|sol': 24, 'ines|lena': 22, 'ines|mara': -12 };

// ── Who they are ────────────────────────────────────────────────

/**
 * Each resident's traits, the skills they arrived with, and what they are
 * working toward. Goal steps: `served` customers, `level` in a skill, USDs
 * `saved` in their own wallet, and number of `friends`.
 */
export const LIVES = {
  mara: {
    traits: ['witty', 'ambitious', 'curious'], skills: { brewing: 5, charisma: 4 },
    goal: { title: 'Open a real café', steps: [['served', 12], ['level', 7, 'brewing'], ['saved', 7]] },
  },
  theo: {
    traits: ['foodie', 'kind', 'perfectionist'], skills: { baking: 6, charisma: 2 },
    goal: { title: 'Bake the best croissant in Hamburg', steps: [['served', 15], ['level', 8, 'baking'], ['friends', 3]] },
  },
  ines: {
    traits: ['ambitious', 'blunt', 'romantic'], skills: { trading: 4, charisma: 3 },
    goal: { title: 'Out-earn every stall on the square', steps: [['served', 15], ['level', 6, 'trading'], ['saved', 8]] },
  },
  dario: {
    traits: ['stylish', 'outgoing', 'perfectionist'], skills: { barbering: 5, charisma: 5 },
    goal: { title: 'Be everybody’s barber', steps: [['served', 8], ['friends', 4], ['level', 7, 'barbering']] },
  },
  kofi: {
    traits: ['calm', 'thoughtful', 'witty'], skills: { chess: 7, charisma: 3 },
    goal: { title: 'Become the master of the square', steps: [['served', 10], ['level', 9, 'chess'], ['friends', 2]] },
  },
  juno: {
    traits: ['night-owl', 'music-lover', 'outgoing'], skills: { mixing: 5, dancing: 5, charisma: 3 },
    goal: { title: 'Play a night nobody forgets', steps: [['served', 12], ['level', 7, 'mixing'], ['friends', 4]] },
  },
  sol: {
    traits: ['dreamy', 'creative', 'music-lover'], skills: { songwriting: 3, dancing: 1 },
    goal: { title: 'Finish an album of songs about the square', steps: [['served', 12], ['level', 6, 'songwriting'], ['saved', 6]] },
  },
  lena: {
    traits: ['kind', 'romantic', 'curious'], skills: { floristry: 4, charisma: 4 },
    goal: { title: 'Bring the whole square together', steps: [['friends', 5], ['served', 10], ['level', 6, 'floristry']] },
  },
};

/** What comes after a finished goal, in order. */
const NEXT_GOALS = [
  { title: 'Save for a rainy day', steps: [['saved', 12], ['served', 40]] },
  { title: 'Master the trade', steps: [['level', MAX_LEVEL, 'trade'], ['served', 80]] },
  { title: 'Know everyone by name', steps: [['friends', 7], ['level', 8, 'charisma']] },
];

/** Simulated seconds between looks at everyone's mood, wants and goal. Events update them at once. */
const TICK = 5;
const WANTS = 3;
const WANT_HOURS = 10;
const NAME = Object.fromEntries(AGENTS.map((a) => [a.id, a.name]));
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const an = (s) => `${/^[aeiou]/i.test(s) ? 'an' : 'a'} ${s.toLowerCase()}`;

export class Life {
  /**
   * @param {object} o
   * @param {object[]} o.agents  the simulation's residents (objects with id, needs, balance)
   * @param {() => number} o.rand
   * @param {() => number} o.now  simulation seconds
   * @param {(type: string, data: object) => void} o.emit
   * @param {(text: string) => void} [o.note]  square-wide news, for conversations
   */
  constructor({ agents, rand, now, emit, note = () => {} }) {
    this.agents = agents;
    this.rand = rand;
    this.now = now;
    this.emit = emit;
    this.note = note;
    this.scores = new Map(Object.entries(TIES));
    this.since = 0;
    this.seen = new Map(); // pair → when they last had anything to do with each other
    this.opened = now();
    this.fadeAt = now() + hours(1);
    for (const a of agents) {
      const def = LIVES[a.id] || { traits: [], skills: {}, goal: NEXT_GOALS[0] };
      a.life = {
        traits: def.traits,
        nature: natureOf(def.traits),
        feelings: [],
        skills: Object.fromEntries(Object.entries(def.skills).map(([k, l]) => [k, pointsFor(l)])),
        wants: [],
        goal: def.goal,
        goalsDone: 0,
        stepsDone: 0,
        counts: { served: 0, wants: 0 },
        mood: 'fine',
        score: 0,
      };
    }
    for (const a of agents) this.refresh(a);
  }

  // ── What the simulation asks ──────────────────────────────────

  /** How much faster or slower this resident's need runs down. */
  decay(a, need) {
    return a.life.nature.decay[need];
  }

  /** Extra score for an option: what their personality, mood and wants make of it. */
  pull(a, kind, { stall, person } = {}) {
    if (!a.life) return 0;
    let p = 0;
    const nature = a.life.nature.pull;
    const mood = MOOD_PULL[a.life.mood];
    p += (nature[kind] || 0) + (stall ? nature[stall] || 0 : 0);
    if (mood) p += (mood[kind] || 0) + (stall ? mood[stall] || 0 : 0);
    for (const w of a.life.wants) {
      if (wantPulls(w, kind, stall, person)) {
        p += 9;
        break;
      }
    }
    if (kind === 'work' && a.life.wants.some((w) => w.kind === 'serve' || w.kind === 'save')) p += 3;
    if (person && kind === 'chat') p += clamp(this.between(a.id, person), -40, 60) / 12;
    return p;
  }

  /** The need this resident can no longer ignore, if any. */
  breaking(a) {
    let worst = null;
    for (const n of BREAKING) if (a.needs[n] < BREAKS_AT && (worst === null || a.needs[n] < a.needs[worst])) worst = n;
    return worst;
  }

  /** Who this resident is hoping to talk to or give flowers to, if anyone. */
  wantsPerson(a, kind) {
    return a.life?.wants.find((w) => w.kind === kind)?.target || null;
  }

  /** How much better (or worse) a service is for the owner's skill and mood: 0.85 to 1.25. */
  quality(owner) {
    if (!owner.life) return 1;
    const mood = EMOTIONS[owner.life.mood].good ? (owner.life.mood === 'inspired' || owner.life.mood === 'focused' ? 0.06 : 0) : -0.05;
    return clamp(0.9 + this.level(owner, TRADE[owner.def.stall]) * 0.03 + mood, 0.85, 1.25);
  }

  level(a, skill) {
    return levelOf(a.life?.skills[skill] || 0);
  }

  between(a, b) {
    return this.scores.get(pairKey(a, b)) || 0;
  }

  friendsOf(id) {
    return this.agents.filter((x) => x.id !== id && this.between(id, x.id) >= FRIENDS_AT);
  }

  // ── What the simulation reports ───────────────────────────────

  /** A purchase went through: `a` was served by `owner`. Either may be a visitor or the player. */
  bought(a, owner, stall) {
    const good = this.quality(owner);
    const name = NAME[owner.id];
    if (a.life) {
      const item = stall.service.label;
      const fine = good >= 1.12 ? 1 : 0;
      const what = {
        coffee: ['energized', `${fine ? 'A perfect' : 'A good'} espresso from ${name}`],
        bakery: ['happy', `${fine ? 'A perfect' : 'A warm'} croissant`],
        fruit: ['energized', 'Something fresh'],
        barber: ['confident', `${fine ? 'The best' : 'A fresh'} haircut`],
        chess: ['focused', `A good game with ${name}`],
        dj: ['playful', `Danced to ${name}’s set`],
        busker: ['inspired', `${name} played a request`],
        florist: ['touched', 'Carrying flowers'],
      }[stall.id];
      this.feel(a, `bought:${stall.id}`, what[0], what[1], 2 + fine, 3);
      if (stall.id === 'chess') this.practise(a, 'chess', 14);
      if (stall.id === 'dj') this.practise(a, 'dancing', 14);
      if (stall.id === 'busker') this.practise(a, 'dancing', 3);
      this.tell(a, 'bought', { stall: stall.id, item });
      this.know(a, owner, 1);
    }
    if (owner.life) {
      owner.life.counts.served++;
      this.practise(owner, TRADE[stall.id], 3);
      this.feel(owner, 'sale', 'happy', 'Business is good', 0.5, 1);
      this.tell(owner, 'served', {});
    }
  }

  couldNotPay(a) {
    this.feel(a, 'bounced', 'tense', 'A payment did not go through', 3, 2);
  }

  gaveUp(a, stall) {
    this.feel(a, 'line', 'tense', `Waited at the ${stall.name} for nothing`, 2, 2);
  }

  /** Two people finished a conversation. `delta` is how it moved their friendship. */
  talked(a, b, delta) {
    const warm = delta >= 0;
    for (const [x, y] of [[a, b], [b, a]]) {
      if (!x.life) continue;
      const who = y.def?.name || 'someone';
      if (warm) this.feel(x, 'talk', delta >= 4 ? 'playful' : 'happy', `A good talk with ${who}`, delta >= 4 ? 2 : 1, 2);
      else this.feel(x, 'talk', 'tense', `Words with ${who}`, 2, 2.5);
      this.practise(x, 'charisma', 5);
      this.tell(x, 'talked', { person: y.id });
    }
    this.know(a, b, delta);
  }

  /** A gift or a treat from one person to another. */
  gave(from, to, what) {
    const giver = from.def?.name || 'someone';
    this.feel(to, 'gift', 'touched', `${giver} brought ${/^[aeiou]/i.test(what) ? 'an' : 'a'} ${what}`, 3, 4);
    this.feel(from, 'gave', 'happy', `Made ${to.def?.name || 'someone'} smile`, 2, 2);
    this.know(from, to, 8);
    this.tell(from, 'gave', { person: to.id });
  }

  tipped(from, to) {
    this.feel(to, 'tip', 'confident', `${from.def?.name || 'Someone'} left a tip`, 2, 3);
    this.feel(from, 'tipper', 'happy', 'Tipped a performer', 1, 1.5);
    this.know(from, to, 3);
  }

  /** Time spent on something free. */
  did(a, what, stall) {
    if (what === 'rest') this.feel(a, 'rest', 'happy', 'Took the weight off', 1, 1.5);
    if (what === 'nap') this.feel(a, 'rest', 'energized', 'Slept like a stone', 2, 4);
    if (what === 'fire') this.feel(a, 'fire', 'happy', 'Warm hands', 1, 1.5);
    if (what === 'watch') {
      this.feel(a, 'show', 'playful', `Caught some of ${stall === 'dj' ? 'Juno’s set' : 'Sol’s songs'}`, 1, 1.5);
      this.practise(a, 'dancing', 3);
    }
    if (what === 'walk') this.practise(a, 'charisma', 1);
    this.tell(a, what, { stall });
  }

  // ── Feelings ──────────────────────────────────────────────────

  /** Add or renew a feeling. The same key never stacks; it refreshes. */
  feel(a, key, emotion, text, weight, forHours) {
    if (!a.life) return;
    const soft = EMOTIONS[emotion].good ? 1 : a.life.nature.calm;
    const f = { key, emotion, text, weight: weight * soft, until: this.now() + hours(forHours), at: this.now() };
    const i = a.life.feelings.findIndex((x) => x.key === key);
    if (i >= 0) a.life.feelings[i] = f;
    else a.life.feelings.push(f);
    this.refresh(a);
  }

  /** Feelings that come straight from needs: they last exactly as long as the need does. */
  needFeelings(a) {
    const n = a.needs;
    const out = [];
    const add = (key, emotion, text, weight) => out.push({ key, emotion, text, weight, until: null });
    for (const [need, emotion, ...words] of NEED_FEELINGS) {
      const i = n[need] < 15 ? 0 : n[need] < 32 ? 1 : n[need] < 48 ? 2 : 3;
      if (words[i]) add(need, emotion, words[i], [5, 3, 1.5][i]);
    }
    if (NEEDS.every((k) => n[k] >= 65)) add('content', 'happy', 'Everything is taken care of', 2);
    for (const f of out) if (!EMOTIONS[f.emotion].good) f.weight *= a.life.nature.calm;
    return out;
  }

  /** Work out the mood: the emotion with the most weight behind it. */
  refresh(a) {
    const L = a.life;
    const now = this.now();
    L.feelings = L.feelings.filter((f) => f.until > now);
    const all = [...this.needFeelings(a), ...L.feelings];
    const sum = {};
    for (const f of all) sum[f.emotion] = (sum[f.emotion] || 0) + f.weight;
    let mood = 'fine';
    for (const [e, w] of Object.entries(sum)) if (w >= 1 && w > (sum[mood] || 0)) mood = e;
    L.score = clamp(Math.round(all.reduce((s, f) => s + (EMOTIONS[f.emotion].good ? f.weight : -f.weight), 0)), -10, 10);
    L.mood = mood;
    L.all = all;
    const why = all.filter((f) => f.emotion === mood).sort((p, q) => q.weight - p.weight)[0];
    // The line the conversation writer sees.
    a.mood = why ? `${lower(EMOTIONS[mood].label)} (${lower(why.text)})` : '';
  }

  // ── Skills ────────────────────────────────────────────────────

  practise(a, skill, points) {
    if (!a.life || !SKILLS[skill]) return;
    const before = this.level(a, skill);
    const learn = a.life.nature.learn * (EMOTIONS[a.life.mood].good ? 1 : 0.8) * (a.life.mood === 'focused' || a.life.mood === 'inspired' ? 1.25 : 1);
    a.life.skills[skill] = Math.min((a.life.skills[skill] || 0) + points * learn, pointsFor(MAX_LEVEL));
    const after = this.level(a, skill);
    if (after <= before) return;
    this.feel(a, 'skill', 'confident', `Getting better at ${lower(SKILLS[skill])}`, 2, 4);
    this.tell(a, 'levelled', { skill });
    this.news(a, 'skill', `${NAME[a.id]} reached level ${after} in ${lower(SKILLS[skill])}`, { skill, level: after });
  }

  // ── Friendships ───────────────────────────────────────────────

  know(a, b, delta) {
    if (!a.life || !b.life || a === b || !delta) return;
    const key = pairKey(a.id, b.id);
    const old = this.scores.get(key) || 0;
    const kind = a.life.nature.friend + b.life.nature.friend;
    const shared = a.life.traits.filter((t) => b.life.traits.includes(t)).length;
    const v = clamp(old + delta + (delta > 0 ? Math.max(0, (kind + shared) * Math.min(1, delta / 4)) : Math.min(0, kind)), -100, 100);
    this.scores.set(key, v);
    this.seen.set(key, this.now());
    if (stageOf(v) === stageOf(old)) return;
    const closer = v > old;
    const text = stageOf(v) === 'rivals' || stageOf(v) === 'not keen' ? `${NAME[a.id]} and ${NAME[b.id]} are falling out` : `${NAME[a.id]} and ${NAME[b.id]} are now ${stageOf(v)}`;
    for (const x of [a, b]) {
      const y = x === a ? b : a;
      this.feel(x, `bond:${y.id}`, closer ? 'happy' : 'sad', closer ? `Closer to ${NAME[y.id]}` : `Drifting from ${NAME[y.id]}`, 3, 5);
      if (v >= FRIENDS_AT && closer) this.tell(x, 'befriended', { person: y.id });
    }
    this.news(a, 'bond', text, { with: b.id, stage: stageOf(v) });
  }

  /** Once an hour, ties between people who never cross paths loosen a little, good and bad alike. */
  fade() {
    const now = this.now();
    if (now < this.fadeAt) return;
    this.fadeAt = now + hours(1);
    for (const [key, v] of this.scores) {
      if (!v || now - (this.seen.get(key) ?? this.opened) < hours(FADE_AFTER_HOURS)) continue;
      const next = Math.abs(v) <= FADE ? 0 : v - Math.sign(v) * FADE;
      this.scores.set(key, next);
      if (v < FRIENDS_AT || next >= FRIENDS_AT) continue;
      const [a, b] = key.split('|').map((id) => this.agents.find((x) => x.id === id));
      this.feel(a, `bond:${b.id}`, 'sad', `Misses ${NAME[b.id]}`, 2, 4);
      this.feel(b, `bond:${a.id}`, 'sad', `Misses ${NAME[a.id]}`, 2, 4);
      this.news(a, 'bond', `${NAME[a.id]} and ${NAME[b.id]} are drifting apart`, { with: b.id, stage: stageOf(next) });
    }
  }

  // ── Wants ─────────────────────────────────────────────────────

  /** Something happened that might be what they were hoping for. */
  tell(a, type, info) {
    if (!a.life) return;
    for (const w of [...a.life.wants]) if (wantMatches(w, type, info) && ++w.have >= w.need) this.granted(a, w);
  }

  granted(a, w) {
    const i = a.life.wants.indexOf(w);
    if (i < 0) return;
    a.life.wants.splice(i, 1);
    a.life.counts.wants++;
    this.feel(a, 'want', 'happy', `Got a wish: ${lower(w.text)}`, 2, 3);
    this.news(a, 'want', `${NAME[a.id]} got a wish: ${lower(w.text)}`, { want: w.kind }, false);
  }

  /** Think of something to want, from who they are and how tonight is going. */
  roll(a) {
    const L = a.life;
    const ideas = [];
    const idea = (weight, w) => {
      if (weight > 0 && !L.wants.some((x) => x.kind === w.kind && (x.target === w.target || w.kind !== 'buy')) && L.lastWant !== `${w.kind}:${w.target || ''}`) ideas.push([weight, { need: 1, ...w }]);
    };
    for (const s of STALLS) {
      if (s.id === a.def.stall) continue;
      const pull = L.nature.pull[s.id] || 0;
      const missing = Object.entries(s.service.gains).reduce((m, [n, g]) => m + ((100 - a.needs[n]) / 100) * (g / 60), 0);
      const owner = NAME[AGENTS.find((x) => x.stall === s.id).id];
      const text = { barber: 'Get a trim from Dario', chess: 'Beat Kofi at chess', dj: 'Dance to Juno’s set', busker: 'Request a song from Sol', florist: 'Buy somebody flowers' }[s.id] || `Have ${an(s.service.label)} from ${owner}`;
      idea(1 + pull + missing * 2, { kind: 'buy', target: s.id, text });
    }
    const others = this.agents.filter((x) => x !== a);
    const someone = others[Math.floor(this.rand() * others.length)];
    if (someone) idea(3 + (L.nature.pull.chat || 0), { kind: 'talk', target: someone.id, text: `Catch up with ${NAME[someone.id]}` });
    const almost = others.filter((x) => this.between(a.id, x.id) < FRIENDS_AT && this.between(a.id, x.id) > -10).sort((p, q) => this.between(a.id, q.id) - this.between(a.id, p.id))[0];
    if (almost) idea(2, { kind: 'befriend', target: almost.id, text: `Become friends with ${NAME[almost.id]}` });
    const friend = this.friendsOf(a.id)[0];
    if (friend && a.def.stall !== 'florist') idea(2, { kind: 'give', target: friend.id, text: `Take ${NAME[friend.id]} some flowers` });
    idea(3, { kind: 'serve', need: 3, text: 'Serve three customers' });
    const trade = TRADE[a.def.stall];
    if (this.level(a, trade) < MAX_LEVEL) idea(2, { kind: 'improve', target: trade, text: `Get better at ${lower(SKILLS[trade])}` });
    idea(2, { kind: 'save', target: Math.ceil((a.balance || 0) + 0.3), text: `Have ${Math.ceil((a.balance || 0) + 0.3)} USDs in the wallet` });
    idea(1.5, { kind: 'fire', text: 'Warm up by the fire' });
    if (!ideas.length) return;
    let r = this.rand() * ideas.reduce((s, [w]) => s + w, 0);
    const [, w] = ideas.find(([weight]) => (r -= weight) <= 0) || ideas[0];
    L.lastWant = `${w.kind}:${w.target || ''}`;
    L.wants.push({ ...w, have: 0, until: this.now() + hours(WANT_HOURS) });
  }

  // ── Goals ─────────────────────────────────────────────────────

  step(a, [type, need, skill]) {
    if (type === 'served') return { have: a.life.counts.served, need, text: `Serve ${need} customers` };
    if (type === 'level') {
      const s = skill === 'trade' ? TRADE[a.def.stall] : skill;
      return { have: this.level(a, s), need, text: `Reach level ${need} in ${lower(SKILLS[s])}` };
    }
    if (type === 'saved') return { have: Math.round((a.balance || 0) * 100) / 100, need, text: `Have ${need} USDs saved` };
    return { have: this.friendsOf(a.id).length, need, text: `Have ${need} friends on the square` };
  }

  /** Goal steps are taken in order: each one counts once it is reached, even if the number drops later. */
  checkGoal(a) {
    const L = a.life;
    const next = L.goal?.steps[L.stepsDone];
    if (!next) return;
    const s = this.step(a, next);
    if (s.have < s.need) return;
    L.stepsDone++;
    if (L.stepsDone < L.goal.steps.length) {
      this.feel(a, 'goal', 'confident', `One step closer: ${lower(L.goal.title)}`, 3, 6);
      this.news(a, 'goal', `${NAME[a.id]} is a step closer to a big goal: ${lower(L.goal.title)}`, { goal: L.goal.title, step: L.stepsDone });
      return;
    }
    this.feel(a, 'goal', 'happy', `Did it: ${lower(L.goal.title)}`, 5, 24);
    this.news(a, 'goal:done', `${NAME[a.id]} did it: ${lower(L.goal.title)}`, { goal: L.goal.title });
    L.goal = NEXT_GOALS[L.goalsDone] || null;
    L.goalsDone++;
    L.stepsDone = 0;
  }

  // ── Time ──────────────────────────────────────────────────────

  tick(dt) {
    this.since += dt;
    if (this.since < TICK) return;
    const passed = this.since;
    this.since = 0;
    this.fade();
    for (const a of this.agents) {
      const L = a.life;
      if (a.state === 'work') this.practise(a, TRADE[a.def.stall], 0.01 * passed);
      for (const w of [...L.wants]) if (w.kind === 'save' && (a.balance || 0) >= w.target) this.granted(a, w);
      L.wants = L.wants.filter((w) => w.until > this.now());
      // New wants come to mind one at a time, about every ten minutes of the square's clock.
      if (L.wants.length < WANTS && this.rand() < passed / hours(0.17)) this.roll(a);
      this.checkGoal(a);
      this.refresh(a);
    }
  }

  /** Something worth telling: an event for the host, and gossip for the square. */
  news(a, kind, text, extra = {}, gossip = true) {
    this.emit('life', { who: a.id, kind, text, ...extra });
    if (gossip) this.note(text);
  }

  // ── Views and saves ───────────────────────────────────────────

  /** Everything a panel shows about one resident, as plain data. */
  view(a) {
    const L = a.life;
    const now = this.now();
    return {
      mood: L.mood,
      score: L.score,
      feelings: [...L.all].sort((p, q) => q.weight - p.weight).slice(0, 6).map((f) => ({ emotion: f.emotion, text: f.text, hoursLeft: f.until === null ? null : Math.round(((f.until - now) / SIM_SECONDS_PER_HOUR) * 10) / 10 })),
      traits: L.traits,
      wants: L.wants.map((w) => ({ text: w.text, have: w.have, need: w.need })),
      goal: L.goal && { title: L.goal.title, steps: L.goal.steps.map((s, i) => ({ ...this.step(a, s), done: i < L.stepsDone })) },
      goalsDone: L.goalsDone,
      skills: Object.entries(L.skills).map(([id, pts]) => {
        const level = levelOf(pts);
        const from = level ? pointsFor(level) : 0;
        return { id, level, progress: level >= MAX_LEVEL ? 1 : Math.round(((pts - from) / (pointsFor(level + 1) - from)) * 100) / 100 };
      }).sort((p, q) => q.level - p.level || q.progress - p.progress).slice(0, 5),
      people: this.agents.filter((x) => x !== a && this.scores.has(pairKey(a.id, x.id)))
        .map((x) => ({ id: x.id, score: Math.round(this.between(a.id, x.id)), stage: stageOf(this.between(a.id, x.id)) }))
        .sort((p, q) => q.score - p.score),
    };
  }

  /** Everything worth keeping between visits, as JSON-safe data. Feelings carry their hours left. */
  save() {
    const now = this.now();
    return {
      scores: Object.fromEntries([...this.scores].map(([k, v]) => [k, Math.round(v * 10) / 10])),
      residents: Object.fromEntries(this.agents.map((a) => {
        const L = a.life;
        return [a.id, {
          needs: Object.fromEntries(NEEDS.map((n) => [n, Math.round(a.needs[n] * 10) / 10])),
          skills: Object.fromEntries(Object.entries(L.skills).map(([k, v]) => [k, Math.round(v * 10) / 10])),
          feelings: L.feelings.map(({ key, emotion, text, weight, until }) => ({ key, emotion, text, weight, left: until - now })),
          wants: L.wants.map(({ until, ...w }) => ({ ...w, left: until - now })),
          goalsDone: L.goalsDone, stepsDone: L.stepsDone, counts: { ...L.counts },
        }];
      })),
    };
  }

  /** Bring back a save. Anything missing or malformed is left as it was: a save may be old or edited by hand. */
  load(data) {
    const now = this.now();
    const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : null);
    const str = (v, max = 120) => (typeof v === 'string' ? v.slice(0, max) : null);
    const list = (v) => (Array.isArray(v) ? v : []);
    const ids = new Set(this.agents.map((a) => a.id));
    // The clock has just moved to the save's: count time apart from here.
    this.seen.clear();
    this.opened = now;
    this.fadeAt = now + hours(1);
    for (const [k, v] of Object.entries(data?.scores || {})) {
      const [x, y] = k.split('|');
      const s = num(v, -100, 100);
      if (s !== null && x < y && ids.has(x) && ids.has(y)) this.scores.set(k, s);
    }
    for (const a of this.agents) {
      const d = data?.residents?.[a.id];
      if (!d || typeof d !== 'object') continue;
      const L = a.life;
      for (const n of NEEDS) a.needs[n] = num(d.needs?.[n], 0, 100) ?? a.needs[n];
      for (const k of Object.keys(SKILLS)) {
        const v = num(d.skills?.[k], 0, pointsFor(MAX_LEVEL));
        if (v !== null) L.skills[k] = v;
      }
      L.feelings = list(d.feelings).slice(0, 20).filter((f) => Object.hasOwn(EMOTIONS, f?.emotion) && str(f.key) && str(f.text) && num(f.left, 0, hours(48)))
        .map((f) => ({ key: str(f.key), emotion: f.emotion, text: str(f.text), weight: num(f.weight, 0, 6) ?? 1, until: now + num(f.left, 0, hours(48)) }));
      L.wants = list(d.wants).slice(0, WANTS).filter((w) => WANT_KINDS.has(w?.kind) && str(w.text) && num(w.left, 1, hours(WANT_HOURS)))
        .map((w) => ({ kind: w.kind, target: typeof w.target === 'number' ? num(w.target, 0, 1e6) : str(w.target, 20) ?? undefined, text: str(w.text), need: num(w.need, 1, 50) ?? 1, have: num(w.have, 0, 49) ?? 0, until: now + num(w.left, 1, hours(WANT_HOURS)) }));
      for (const k of Object.keys(L.counts)) L.counts[k] = Math.floor(num(d.counts?.[k], 0, 1e7) ?? L.counts[k]);
      L.goalsDone = Math.floor(num(d.goalsDone, 0, NEXT_GOALS.length + 1) ?? 0);
      L.goal = L.goalsDone ? NEXT_GOALS[L.goalsDone - 1] || null : LIVES[a.id]?.goal || null;
      L.stepsDone = L.goal ? Math.floor(num(d.stepsDone, 0, L.goal.steps.length - 1) ?? 0) : 0;
      this.refresh(a);
    }
  }
}

const WANT_KINDS = new Set(['buy', 'talk', 'befriend', 'give', 'serve', 'improve', 'save', 'fire']);

/** Does this event bring a want closer? */
function wantMatches(w, type, info) {
  switch (w.kind) {
    case 'buy': return type === 'bought' && info.stall === w.target;
    case 'talk': return type === 'talked' && info.person === w.target;
    case 'befriend': return type === 'befriended' && info.person === w.target;
    case 'give': return type === 'gave' && info.person === w.target;
    case 'serve': return type === 'served';
    case 'improve': return type === 'levelled' && info.skill === w.target;
    case 'fire': return type === 'fire';
    default: return false;
  }
}

/** Does this option bring a want closer? */
function wantPulls(w, kind, stall, person) {
  switch (w.kind) {
    case 'buy': return kind === 'buy' && stall === w.target;
    case 'talk': case 'befriend': return kind === 'chat' && person === w.target;
    case 'give': return kind === 'buy' && stall === 'florist';
    case 'fire': return kind === 'fire';
    default: return false;
  }
}
