// Pure game rules: no network, no DOM. Tested by scripts/test-logic.mjs.

export const CATEGORIES = {
  dating: 'Dating', friends: 'Friends', family: 'Family', money: 'Money', work: 'Work',
  online: 'Online', food: 'Food', petty: 'Petty', morals: 'Morals',
};
export const HEAT = { 1: 'Mild', 2: 'Spicy', 3: 'Unhinged' };

export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
export const pick = (arr, seed) => arr[hash(String(seed)) % arr.length];
export const scenarioId = s => hash(s.text).toString(36);

/** Drops malformed entries so one bad edit can never break a live game. */
export function cleanScenarios(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  return raw.filter(s => s && typeof s.text === 'string' && s.text.trim()).map(s => ({
    text: s.text.trim().slice(0, 280),
    cat: CATEGORIES[s.cat] ? s.cat : 'petty',
    heat: [1, 2, 3].includes(s.heat) ? s.heat : 2,
  })).filter(s => !seen.has(s.text) && seen.add(s.text));
}

/** Random scenario within the heat limit, unseen if possible, and not the same category twice running. */
export function chooseScenario(pool, { heat = 3, seen = [], usedNow = [], lastCat = null, rnd = Math.random } = {}) {
  let c = pool.filter(s => s.heat <= heat);
  if (!c.length) c = pool;
  const narrow = f => { const n = c.filter(f); if (n.length) c = n; };
  const now = new Set(usedNow), old = new Set(seen);
  narrow(s => !now.has(scenarioId(s)));
  if (c.some(s => !old.has(scenarioId(s)))) narrow(s => !old.has(scenarioId(s)));
  else {
    // Everything has been played: reuse the ones seen longest ago.
    const rank = new Map(seen.map((id, i) => [id, i]));
    c = [...c].sort((a, b) => rank.get(scenarioId(a)) - rank.get(scenarioId(b))).slice(0, Math.max(1, c.length >> 1));
  }
  narrow(s => s.cat !== lastCat);
  return c[Math.floor(rnd() * c.length)];
}

export const newStats = (n, a) => ({ n, a, pts: 0, pr: 0, red: 0, green: 0, hate: 0, ag: 0, dis: 0 });
export const pairKey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);

/** v 's' is a skip: a real answer that neither scores nor agrees with anyone.
 * answers: {pid: {v:'r'|'g'|'s', i:1..5, t:targetPid|null, g:'r'|'g'|null}}. Mutates stats and pairs. */
export function scoreRound(answers, stats, pairs) {
  const ids = Object.keys(answers).filter(i => answers[i].v !== 's');
  for (const id of ids) {
    const a = answers[id], s = stats[id];
    if (a.v === 'r') { s.red++; s.hate += a.i; } else s.green++;
    if (a.t && ids.includes(a.t)) { s.pr++; if (answers[a.t].v === a.g) s.pts++; }
    for (const o of ids) if (o !== id) answers[o].v === a.v ? s.ag++ : s.dis++;
  }
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const p = (pairs[pairKey(ids[i], ids[j])] ||= [0, 0]);
    p[1]++; if (answers[ids[i]].v === answers[ids[j]].v) p[0]++;
  }
}

export const agreePct = s => (s.ag + s.dis ? Math.round(100 * s.ag / (s.ag + s.dis)) : null);
export const standings = stats => Object.entries(stats).map(([pid, s]) => ({ pid, ...s }))
  .sort((a, b) => b.pts - a.pts || (agreePct(b) ?? -1) - (agreePct(a) ?? -1) || a.n.localeCompare(b.n));

const LINES = {
  allRed: ['Unanimous. Straight to jail.', 'Nobody here is defending this.', 'Finally, something you all agree on.', 'The group chat has spoken. Run.'],
  allGreen: ['Everyone is fine with this. Interesting.', 'Zero concerns. That is the concern.', 'Unanimously unbothered.', 'Not one of you flinched.'],
  lone: ['{x} stands alone. Discuss.', '{x} would like a word with everyone.', 'Everybody look at {x}.', '{x}, explain yourself.', 'It was nearly unanimous. Then there was {x}.'],
  tie: ['Dead even. Start the argument.', 'Split down the middle. Someone here is wrong.', 'Half of you need to be watched.'],
  red: ['The room says run.', 'Mostly red. The rest of you, noted.', 'Red wins. Green voters, blink twice.'],
  green: ['The room will allow it.', 'Mostly fine with it. Mostly.', 'Green wins. Standards have left the chat.'],
  skipped: ['Everybody skipped. Cowards, all of you.', 'Not one opinion in the building.'],
  solo: ['Only {x} had the nerve to answer.', '{x} spoke. Everyone else hid.'],
  duoSame: ['You two deserve each other.', 'Same brain. Worrying.', 'Agreed. Suspiciously quickly.'],
  duoSplit: ['One of you is wrong. Work it out.', 'And you two are friends?', 'Total disagreement. Delicious.'],
};
export function verdict(answers, nameOf, seed) {
  const ids = Object.keys(answers).filter(i => answers[i].v !== 's'), r = ids.filter(i => answers[i].v === 'r'), g = ids.filter(i => answers[i].v === 'g');
  let k, x = '';
  if (!ids.length) k = 'skipped';
  else if (ids.length === 1) { k = 'solo'; x = nameOf(ids[0]); }
  else if (ids.length === 2) k = r.length === 1 ? 'duoSplit' : 'duoSame';
  else if (!g.length) k = 'allRed';
  else if (!r.length) k = 'allGreen';
  else if (r.length === 1 || g.length === 1) { k = 'lone'; x = nameOf((r.length === 1 ? r : g)[0]); }
  else k = r.length === g.length ? 'tie' : r.length > g.length ? 'red' : 'green';
  return pick(LINES[k], seed).replace('{x}', () => x);
}

/** Every award: {id, title, who:[pid], why}. Ties share. Anyone left empty-handed is Suspiciously Normal. */
export function awards(stats, pairs) {
  const ids = Object.keys(stats).filter(i => stats[i].red + stats[i].green > 0), out = [];
  const top = f => { const m = Math.max(0, ...ids.map(i => f(stats[i]))); return m ? [ids.filter(i => f(stats[i]) === m), m] : [[], 0]; };
  const times = n => (n === 1 ? 'once' : n === 2 ? 'twice' : n + ' times');
  const add = (id, title, f, why) => { const [who, m] = top(f); if (who.length) out.push({ id, title, who, why: why(m) }); };
  add('mind', 'Mind Reader', s => s.pts, m => `Read people correctly ${times(m)}`);
  const best = Object.entries(pairs).filter(([, p]) => p[0]).sort((a, b) => b[1][0] - a[1][0] || a[1][1] - b[1][1])[0];
  if (best) out.push({ id: 'same', title: 'Same Brain', who: best[0].split('|'), why: `Agreed on ${best[1][0]} of ${best[1][1]}` });
  add('menace', 'Certified Menace', s => s.red, m => `Threw ${m} red flag${m > 1 ? 's' : ''}`);
  add('green', 'Walking Green Flag', s => s.green, m => `Waved ${m} thing${m > 1 ? 's' : ''} through`);
  add('hater', 'Professional Hater', s => s.hate, m => `${m} total points of red-flag rage`);
  add('contra', 'The Contrarian', s => s.dis, m => `Disagreed with someone ${times(m)}`);
  const won = new Set(out.flatMap(a => a.who)), rest = ids.filter(i => !won.has(i));
  if (rest.length) out.push({ id: 'normal', title: 'Suspiciously Normal', who: rest, why: 'Won nothing. What are you hiding?' });
  return out;
}
