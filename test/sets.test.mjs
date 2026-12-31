import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { dayFromDate } from '../js/core/series.js';
import { buyFromListings, museumDayTest, resolveSet, setCost, setSeries } from '../js/core/sets.js';
import { POINTS, createHistory } from '../js/data/history.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const { sets } = read('../data/sets.json');

test('set definitions have the published sizes', () => {
  const size = (id) => sets.find((set) => set.id === id).items.reduce((sum, item) => sum + item.quantity, 0);
  assert.deepEqual(['plushies', 'flowers', 'coins', 'quran', 'senet', 'amulet'].map(size), [13, 11, 3, 3, 11, 1]);
});

test('a wrong or missing item rejects the set', () => {
  const set = { items: [{ id: 1, quantity: 2 }], nameContains: 'Plushie' };
  const items = (name) => new Map([[1, { id: 1, name, type: 'Plushie', marketPrice: 10 }]]);
  assert.equal(setCost(resolveSet(set, items('Panda Plushie')).members), 20);
  assert.equal(resolveSet(set, items('Hammer')), null);
  assert.equal(resolveSet(set, new Map()), null);
  assert.equal(setCost([{ item: { marketPrice: 0 }, quantity: 1 }]), null);
});

test('buying walks up the listings and reports shortages', () => {
  const listings = [{ price: 30, amount: 5 }, { price: 10, amount: 2 }];
  assert.deepEqual(buyFromListings(listings, 4), { cost: 80, bought: 4 });
  assert.deepEqual(buyFromListings(listings, 9), { cost: 170, bought: 7 });
});

test('a day missing one piece has no set price', () => {
  const row = (day, price) => ({ day, price });
  const series = setSeries([{ series: [row(1, 5), row(2, 5)], quantity: 2 }, { series: [row(1, 1), row(2, null)], quantity: 1 }]);
  assert.deepEqual(series.map(({ day, price }) => [day, price]), [[1, 11], [2, null]]);
});

test('Museum Day returns include the bonus and the bank, and skip the future', () => {
  const event = { rule: { type: 'fixed', month: 5, day: 18, length: 1 } };
  const flat = (price) => Array.from({ length: 1500 }, (_, i) => ({ day: dayFromDate(2023, 1, 1) + i, price }));
  const run = (hurdleDaily) => museumDayTest({
    costs: flat(100), points: flat(10), event, years: [2027, 2025, 2024], leads: [30], sellAfter: 10,
    setPoints: 10, bonus: 0.1, hurdleDaily, today: dayFromDate(2026, 12, 31),
  });
  const free = run(0);
  assert.deepEqual(free.perYear.map((row) => row.year), [2025, 2024]);
  assert.ok(Math.abs(free.summary[0].median - 0.1) < 1e-9);
  assert.ok(Math.abs(run(0.001).summary[0].median - (0.1 - (1.001 ** 40 - 1))) < 1e-9);
});

test('points history uses its own endpoint', async () => {
  const paths = [];
  const client = { request: async (path) => { paths.push(path); return { pointshistory: [{ timestamp: 86400, price: 5, circulation: 1 }] }; } };
  const getHistory = createHistory({ client, db: { get: async () => undefined, set: async () => {} }, now: () => 200000 });
  assert.equal((await getHistory(POINTS))[0].price, 5);
  assert.deepEqual(paths, ['/market/pointshistory']);
});
