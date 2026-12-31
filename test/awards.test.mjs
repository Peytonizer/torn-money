import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { AWARD_LISTS } from '../js/config.js';
import { describeAwards, nextDate, rankAwards } from '../js/core/awards.js';
import { loadAwards } from '../js/data/awards.js';

const day = (text) => Date.parse(text) / 86400000;
const award = (id, changes = {}) => ({ key: `honor:${id}`, kind: 'honor', category: 'misc', name: `Award ${id}`, description: '', unlocked: false, progress: null, ...changes });
const advice = { easy: [{ name: 'Love Struck', guides: ['a', 'b'], tip: 'Both' }], days: [{ name: 'Resolution', month: 1, day: 1 }] };
const names = (list) => list.map((entry) => entry.name);

test('the next date counts today and rolls into next year', () => {
  assert.equal(nextDate(day('2027-01-01'), 1, 1), day('2027-01-01'));
  assert.equal(nextDate(day('2027-01-02'), 1, 1), day('2028-01-01'));
});

test('each locked award lands in one list, and earned ones are dropped', () => {
  const awards = [
    award(1, { unlocked: true }),
    award(2, { progress: { current: 9, target: 10 } }),
    award(3, { progress: { current: 7, target: 10 } }),
    award(4, { name: 'Lovestruck' }),
    award(5, { name: 'Resolution' }),
    award(6), award(7),
    award(8, { category: 'competitions' }),
    award(9, { category: 'crimes', progress: { current: 99, target: 100 } }),
    award(10, { progress: { current: 5, target: 0 } }),
  ];
  const catalogue = [[6, 50], [7, 900], [8, 5000], [9, 9000]].map(([id, holders]) => ({ key: `honor:${id}`, holders, oldCrimes: id === 9 }));
  const lists = rankAwards(describeAwards({ awards, catalogue, advice, today: day('2027-01-01') }), AWARD_LISTS);
  assert.deepEqual(names(lists.close), ['Award 2', 'Award 3']);
  assert.deepEqual(names(lists.easy), ['Lovestruck']);
  assert.equal(lists.easy[0].tip, 'Both');
  assert.deepEqual(names(lists.dated), ['Resolution']);
  assert.deepEqual(names(lists.common), ['Award 7', 'Award 6']);
  assert.deepEqual(names(lists.rest), ['Award 9', 'Award 8', 'Award 10']);
  assert.equal(lists.rest[2].done, null);
});

test('awards are read by category, and one failure does not lose the rest', async () => {
  const asked = [];
  const client = { request: async (path, params) => {
    asked.push(path);
    if (path === '/user/merits') return { merits: { available: 3, used: 40 } };
    if (path === '/torn/honors') return { honors: [{ id: 1, circulation: 12 }, { id: 2, circulation: 5, crimes_version: 'v1' }] };
    if (path === '/torn/medals') return { medals: [] };
    if (params.cat === 'jail') throw new Error('Busy');
    if (path === '/user/honors' && params.cat === 'attacking') return { honors: [{ id: 1, name: 'A', description: 'B', is_unlocked: false, is_tracked: true, progress: { current: 1, target: 2 } }] };
    return { honors: [], medals: [] };
  } };
  const result = await loadAwards(client);
  assert.equal(asked.length, 28);
  assert.deepEqual(result.awards, [{ key: 'honor:1', kind: 'honor', category: 'attacking', name: 'A', description: 'B', unlocked: false, progress: { current: 1, target: 2 } }]);
  assert.deepEqual(result.catalogue[1], { key: 'honor:2', holders: 5, oldCrimes: true });
  assert.deepEqual(result.failed, ['jail honours']);
  assert.equal(result.merits.available, 3);
});

test('a key without access is refused once', async () => {
  let asked = 0;
  await assert.rejects(loadAwards({ request: async () => { asked++; throw new Error('Access level'); } }), /Access level/);
  assert.equal(asked, 1);
});

test('the guide data only cites guides it lists', () => {
  const data = JSON.parse(readFileSync(new URL('../data/merit-guides.json', import.meta.url)));
  assert.equal(new Set(data.easy.map((entry) => entry.name)).size, data.easy.length);
  for (const entry of data.easy) assert.ok(entry.guides.length && entry.guides.every((id) => id in data.guides), entry.name);
});
