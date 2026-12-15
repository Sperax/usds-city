/**
 * Scripted small talk: what two residents say when no LLM answers (offline,
 * rate-limited, or every free provider busy). It reads the same inputs the LLM
 * gets (needs, money, the hour, who is around, how well they get on), so the
 * square keeps talking about real things. Same output shape as the brain.
 *
 * No DOM, Node or network: runs on the server, in the browser and in tests.
 */

const pick = (rand, list) => list[Math.floor(rand() * list.length) % list.length];
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

/** The topic a person is most likely to bring up, from their lowest need. */
function worry(p) {
  const needs = p.needs || {};
  let low = null;
  for (const [k, v] of Object.entries(needs)) if (low === null || v < needs[low]) low = k;
  if (p.balance != null && p.balance < 0.5) return 'broke';
  if (low && needs[low] < 45) return low;
  return null;
}

const OPEN = {
  hunger: ['I could eat a whole tray of {food} right now.', 'Has anyone seen {baker}? I am starving.', 'My stomach is louder than the boombox.'],
  energy: ['I am running on fumes tonight.', 'One more espresso and I can see sounds.', 'If I sit down I am not getting back up.'],
  fun: ['This night needs something. Anything.', 'Is {dj} playing yet? I need to move.', 'I am bored enough to challenge {chess} to chess.'],
  social: ['There you are! I have been talking to the pigeons.', 'Tell me something good, I have had a day.', 'Finally, a friendly face.'],
  style: ['Be honest, does my hair look like a decision?', 'I think {barber} is judging my haircut from over there.', 'New jacket. Too much?'],
  broke: ['I am down to coins and good intentions.', 'Every espresso costs 0.05 and somehow I spent it all.', 'Can USDs grow faster if I stare at it?'],
  none: [
    'Hamburg at night, nothing like it.',
    'Did you see who {third} was talking to earlier?',
    'The fountain is louder than usual tonight.',
    'I paid for a croissant and it settled before I took a bite.',
    'My balance went up while I was asleep. Rebase yield, love it.',
    'Busy square tonight.',
    'Is it me or is {dj} on fire tonight?',
  ],
};

const REPLY = {
  hunger: ['{baker} still has croissants, go before they are gone.', 'Same. The fruit cups at {fruit}\'s are worth it.', 'Come on, I know a good stall.'],
  energy: ['{barista}\'s espresso fixes everything. Mostly.', 'Bench is free, I will save you a spot.', 'You look like you need a coffee and a nap.'],
  fun: ['{dj} just started, listen to that bass.', 'I will play you, loser buys the next round.', '{busker} takes requests, let us go.'],
  social: ['Always. Sit, tell me everything.', 'You have no idea how much I needed this.', 'Okay, gossip first, problems later.'],
  style: ['Honestly? {barber} could fix it in ten minutes.', 'It is a look. A brave look.', 'You pull it off. Barely.'],
  broke: ['Sell something then! {role}s always have customers.', 'Your stall will pay for itself, give it an hour.', 'I got you, next one is on me.'],
  none: ['Right? Best square in the city.', 'Ha, I saw that too.', 'You noticed that as well?', 'Tell me about it.', 'Honestly, same.', 'That is what I like about this place.'],
};

const CLOSE = {
  warm: ['Come on, I am buying.', 'Stay a bit, the night is young.', 'We should do this more often.', 'Good talk. Same time tomorrow?'],
  cool: ['Anyway. I should get back to work.', 'Right. Well. See you around.', 'Hm. If you say so.'],
};

const EMOTE_FOR = { hunger: 'point', energy: 'sigh', fun: 'dance', social: 'wave', style: 'shrug', broke: 'facepalm', none: 'talk' };
const TOPIC = { hunger: 'food', energy: 'being tired', fun: 'the music', social: 'catching up', style: 'haircuts', broke: 'money', none: 'the square tonight' };

/**
 * @param {object} req  same shape as the brain request: {a, b, affinity, nearby, stalls}
 * @param {() => number} [rand]
 */
export function smalltalk(req, rand = Math.random) {
  const { a, b } = req;
  const rel = Number(req.affinity || 0);
  const topic = worry(a) || (rand() < 0.4 ? worry(b) : null) || 'none';
  const third = (req.nearby || []).find((n) => n !== a.name && n !== b.name) || 'Kofi';
  const v = {
    food: 'croissants', baker: 'Theo', barista: 'Mara', fruit: 'Ines', barber: 'Dario', chess: 'Kofi', dj: 'Juno', busker: 'Sol',
    third, role: b.role || 'vendor',
  };
  const lines = [];
  const say = (who, text, emote) => lines.push({ speaker: who.id, text: fill(text, v), emote });
  say(a, pick(rand, OPEN[topic]), EMOTE_FOR[topic]);
  say(b, pick(rand, REPLY[topic]), rand() < 0.3 ? 'laugh' : 'nod');
  if (rand() < 0.6) say(a, pick(rand, ['Ha! You are right.', 'That is the plan then.', 'You always know.', 'Fair.', 'I will think about it.']), rand() < 0.4 ? 'laugh' : 'nod');
  const warm = rel >= -5 && rand() < 0.85;
  say(b, pick(rand, warm ? CLOSE.warm : CLOSE.cool), warm ? 'cheer' : 'shrug');

  const intents = [];
  if (warm && (topic === 'hunger' || topic === 'energy' || topic === 'broke') && (b.balance ?? 0) > 1) intents.push({ who: b.id, do: 'treat', target: a.id });
  else if (topic === 'fun' && rand() < 0.5) intents.push({ who: a.id, do: 'dance' });
  else if (topic === 'social' && rand() < 0.4) intents.push({ who: a.id, do: 'fire-pit' });

  return {
    topic: TOPIC[topic],
    lines,
    affinity: warm ? 2 + Math.floor(rand() * 3) : -2,
    intents,
    thoughts: {
      [a.id]: topic === 'none' ? `${b.name} seems in a good mood.` : `Need to sort out ${TOPIC[topic]}.`,
      [b.id]: warm ? `Nice to see ${a.name}.` : `${a.name} is a lot sometimes.`,
    },
    source: 'scripted',
  };
}

// ── Scripted answers when someone talks to a resident ───────────
// Used when no LLM answers /brain/reply, and for anything typed that the brain
// will not pass to a model. Picks up a few obvious subjects from what was said
// and answers in the resident's line of work.

const PITCH = {
  mara: 'Espresso is 0.05 USDs and it will fix whatever that face is about.',
  theo: 'The croissants came out of the oven an hour ago. Still warm, 0.04.',
  ines: 'Fruit cup, 0.03, and I am not haggling. Okay, maybe a little.',
  dario: 'Sit down, ten minutes and that hair will thank you. 0.10.',
  kofi: 'One game, 0.05. Patience is the board, I am just the pieces.',
  juno: 'Next set is the good one, trust me. Come dance.',
  sol: 'Give me a name and 0.02, I will write you a song about it.',
  lena: 'A bouquet says what you cannot. 0.06, and I will not ask who it is for.',
};

const ANSWERS = [
  [/\b(hi|hey|hello|hallo|moin|evening|yo)\b/i, ['Hey yourself! First time on the square?', 'Moin! You picked a good night.', 'Hello! Pull up, it is warmer by the fire.']],
  [/\b(how are you|how's it going|how is it going|you ok|you good)\b/i, ['Busy, tired, happy. The usual.', 'Better now that someone asked.', 'Can not complain. Well, I can, but I will not.']],
  [/\b(name|who are you)\b/i, ['{name}. I run the {role} spot, you will see me every night.', 'I am {name}. Everybody here knows me, give it a week.']],
  [/\b(coffee|espresso|tired|sleep)\b/i, ['Mara makes the strongest espresso in Hamburg. Do not tell her I said so.', 'Coffee is the only thing keeping this square awake.']],
  [/\b(food|hungry|eat|croissant|bread|fruit)\b/i, ['Theo is still baking, follow your nose.', 'Ines has fruit cups if you want to pretend to be healthy.']],
  [/\b(music|dance|song|dj|play)\b/i, ['Juno is warming up. When the bass drops, you will know.', 'Sol takes requests if you have a couple of cents.']],
  [/\b(usds|yield|money|pay|x402|crypto|price|cost)\b/i, ['Everyone here pays in USDs. It earns while it sits in your pocket, which is more than I can say for me.', 'I just run a stall, friend. The money sorts itself out over x402.']],
  [/\b(invest|buy (some|more)|financial advice|moon)\b/i, ['Advice? I sell things, I do not predict them.', 'Ask Kofi, he quotes proverbs. I just make change.']],
  [/\b(thanks|thank you|danke|cheers)\b/i, ['Any time.', 'Bitte! Come back tomorrow.', 'Cheers to you too.']],
  [/\b(bye|good ?night|see you|tsch(ü|u)ss|ciao)\b/i, ['Tschüss! Do not be a stranger.', 'Night! Mind the pigeons.', 'See you around the fire.']],
  [/\?\s*$/, ['Good question. Ask me again after midnight.', 'Hm. Depends who is asking.', 'You really want to know? Okay: it depends.']],
];

const DEFLECT = ['Whoa, not that kind of square. Try again, nicely.', 'Let us keep it friendly, yeah?', 'I will pretend I did not hear that.'];

/**
 * @param {object} req  {to: {id, name, role}, said, history?}
 * @param {() => number} [rand]
 * @param {{blocked?: boolean}} [opts]  blocked: what they said will not be repeated or answered
 */
export function smallreply(req, rand = Math.random, opts = {}) {
  const to = req.to || {};
  const v = { name: to.name || 'me', role: String(to.role || 'stall').toLowerCase() };
  if (opts.blocked) return { text: pick(rand, DEFLECT), emote: 'facepalm', thought: 'That was out of line.', affinity: -3, source: 'scripted' };
  const said = String(req.said || '');
  const hit = ANSWERS.find(([re]) => re.test(said));
  let text = hit ? fill(pick(rand, hit[1]), v) : null;
  // Nothing recognised: the resident talks shop.
  if (!text) text = PITCH[to.id] || fill(pick(rand, ['Busy night on the square. Stay a while.', 'Ha, fair enough. You are new here, right?', 'Honestly? Same.']), v);
  const friendly = !/\b(stupid|idiot|ugly|shut up|hate)\b/i.test(said);
  return {
    text,
    emote: friendly ? pick(rand, ['talk', 'laugh', 'nod', 'wave', 'point']) : 'shrug',
    thought: friendly ? 'Nice enough, this one.' : 'Who does this visitor think they are?',
    affinity: friendly ? 1 : -2,
    source: 'scripted',
  };
}
