// node scripts/check.mjs : validates scenarios.json and tests the rules.
import fs from 'node:fs'; import assert from 'node:assert/strict';
import { cleanScenarios, CATEGORIES, chooseScenario, scenarioId, scoreRound, newStats, awards, standings, verdict } from '../js/logic.js';
const raw = JSON.parse(fs.readFileSync(new URL('../scenarios.json', import.meta.url)));
raw.forEach((s, i) => {
  assert(s.text?.trim() && s.text.length <= 180, `#${i + 1}: text missing or over 180 characters: ${s.text}`);
  assert(CATEGORIES[s.cat], `#${i + 1}: unknown cat "${s.cat}"`); assert([1, 2, 3].includes(s.heat), `#${i + 1}: heat must be 1, 2 or 3`);
});
assert.equal(cleanScenarios(raw).length, raw.length, 'duplicate scenario text');
assert.equal(new Set(raw.map(scenarioId)).size, raw.length, 'id collision');
// 12 rounds never repeat, respect heat
const used = []; for (let i = 0; i < 12; i++) { const q = chooseScenario(raw, { heat: 1, usedNow: used }); assert.equal(q.heat, 1); assert(!used.includes(scenarioId(q))); used.push(scenarioId(q)); }
assert(chooseScenario(raw, { seen: raw.map(scenarioId) }), 'still deals when everything has been seen');
// scoring
const st = { a: newStats('A'), b: newStats('B'), c: newStats('C') }, pairs = {};
const ans = { a: { v: 'r', i: 5, t: 'b', g: 'r' }, b: { v: 'r', i: 1, t: 'c', g: 'r' }, c: { v: 'g', i: 1, t: 'gone', g: 'r' } };
scoreRound(ans, st, pairs);
assert.deepEqual([st.a.pts, st.b.pts, st.c.pts, st.c.pr], [1, 0, 0, 0]);
assert.deepEqual([st.a.ag, st.a.dis, st.c.dis, st.a.hate], [1, 1, 2, 5]); assert.deepEqual(pairs['a|b'], [1, 1]);
// a skip changes nothing for anyone
const before = JSON.stringify([st, pairs]); st.d = newStats('D');
scoreRound({ d: { v: 's', i: 1, t: null, g: null }, a: { v: 'g', i: 1, t: 'd', g: 'g' } }, { ...st, a: { ...st.a } }, pairs);
delete st.d; assert.equal(JSON.stringify([st, pairs]), before);
assert.match(verdict({ d: { v: 's' } }, () => '', 'x'), /skipped|opinion/);
const aw = Object.fromEntries(awards(st, pairs).map(x => [x.id, x.who]));
assert.deepEqual(aw, { mind: ['a'], same: ['a', 'b'], menace: ['a', 'b'], green: ['c'], hater: ['a'], contra: ['c'] });
assert.equal(standings(st)[0].pid, 'a'); assert.match(verdict(ans, () => 'C', 'x'), /C/);
const by = f => Object.entries(Object.groupBy(raw, f)).map(([k, v]) => `${k} ${v.length}`).join(', ');
console.log(`OK: ${raw.length} scenarios. ${by(s => s.cat)}. Heat: ${by(s => s.heat)}`);
