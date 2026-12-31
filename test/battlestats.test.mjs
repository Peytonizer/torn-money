import assert from 'node:assert/strict';
import test from 'node:test';
import { BATTLE_MODELS, BATTLE_SAMPLING } from '../js/config.js';
import { STATS, chooseModel, daysUntil, growth, valueAt } from '../js/core/battlestats.js';
import { loadBattleStats, recordDays } from '../js/data/battlestats.js';

const series = (value, days = 1120) => Array.from({ length: days / 28 + 1 }, (_, i) => ({ day: 1000 + i * 28, ...Object.fromEntries(STATS.map((stat) => [stat, value(i * 28)])) }));
const options = { models: BATTLE_MODELS, ...BATTLE_SAMPLING };

test('values are read between records and never beyond them', () => {
  const points = series((day) => 100 + day);
  assert.equal(valueAt(points, 1014, 'speed'), 114);
  assert.equal(valueAt(points, 999, 'speed'), null);
  assert.equal(valueAt(points, 99999, 'speed'), null);
});

test('steady growth is carried on exactly', () => {
  const points = series((day) => 1000 + 10 * day);
  const choice = chooseModel(points, options);
  assert.ok(choice.miss < 1e-9 && !choice.model.compound && choice.checks >= 3);
  const forecast = growth(points, points.at(-1).day, choice.model);
  assert.ok(Math.abs(forecast(100).total - 4 * (1000 + 10 * 1220)) < 1e-6);
  assert.equal(daysUntil(forecast, 'speed', 1000 + 10 * 1120 + 95), 10);
  assert.equal(daysUntil(forecast, 'speed', 1e12), null);
});

test('percentage growth is recognised', () => {
  assert.equal(chooseModel(series((day) => 1000 * 1.002 ** day), options).model.compound, true);
});

test('the score comes from records the choice never saw', () => {
  // Compounding until the scored stretch, then flat: picked for the past, and scored badly for it.
  const choice = chooseModel(series((day) => 1000 * 1.002 ** Math.min(day, 700)), options);
  assert.equal(choice.model.compound, true);
  assert.ok(choice.miss > 0.5);
});

test('a short history is used but not scored', () => {
  const choice = chooseModel(series((day) => 100 + day, 56), options);
  assert.deepEqual([choice.miss, choice.checks, choice.model.days], [null, 0, 56]);
  assert.equal(growth(series((day) => 100 + day, 56), 1056, choice.model)(10).speed, 166);
});

test('records are saved, and live stats are optional', async () => {
  const store = new Map();
  const db = { get: async (_, key) => store.get(key), set: async (_, key, value) => { store.set(key, value); } };
  let asked = 0;
  const client = { request: async (path, params) => {
    if (path === '/user/basic') return { profile: { id: 7 } };
    if (path === '/user/battlestats') throw new Error('Access level');
    asked++;
    return { personalstats: params.stat.split(',').map((name) => ({ name, value: params.timestamp / 86400 })) };
  } };
  const load = () => loadBattleStats({ client, db, today: 20000, sampling: BATTLE_SAMPLING });
  const result = await load();
  assert.equal(asked, recordDays(20000, BATTLE_SAMPLING).length);
  assert.equal(result.points.at(-1).speed, 19999);
  assert.deepEqual([result.live, result.problems], [false, ['Access level']]);
  await load();
  assert.equal(asked, recordDays(20000, BATTLE_SAMPLING).length);
});
