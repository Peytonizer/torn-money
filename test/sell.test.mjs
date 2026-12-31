import assert from 'node:assert/strict';
import test from 'node:test';
import { INVENTORY_TYPES, SELL_RULES as rules } from '../js/config.js';
import { judge } from '../js/core/sell.js';
import { loadInventory } from '../js/data/inventory.js';

const today = 21000;
// A flat price of 100 with changes: {daysAgo: price}.
const series = (changes = {}, length = 1100) => Array.from({ length }, (_, i) => {
  const ago = length - i;
  return { day: today - ago, price: ago in changes ? changes[ago] : 100, circulation: 1000 };
});
const spikes = (count, stays = false) => Object.assign({}, ...Array.from({ length: count }, (_, i) => {
  const start = 100 + i * 60;
  return Object.fromEntries(Array.from({ length: stays ? 20 : 3 }, (__, k) => [start - k, 120 + (stays ? k : 0)]));
}));
const now = { 1: 115, 2: 115 };

test('a rise is good to sell when past ones fell back', () => {
  const result = judge({ series: series({ ...spikes(6), ...now }), today, rules });
  assert.equal(result.verdict, 'sell');
  assert.deepEqual([result.n, result.fell], [6, 6]);
  assert.ok(Math.abs(result.change - 0.15) < 1e-9);
  assert.ok(result.floor < result.price && result.floor > result.usual);
});

test('rises that lasted, or are too few, are not called good', () => {
  assert.equal(judge({ series: series({ ...spikes(6, true), ...now }), today, rules }).reason, 'rising');
  assert.equal(judge({ series: series({ ...spikes(3), ...now }), today, rules }).reason, 'untested');
});

test('usual, low, stale and missing prices', () => {
  assert.equal(judge({ series: series(), today, rules }).reason, 'usual');
  assert.equal(judge({ series: series({ 1: 88 }), today, rules }).reason, 'low');
  assert.equal(judge({ series: series({ 1: null, 2: null, 3: null }), today, rules }).reason, 'unknown');
  assert.equal(judge({ series: [], today, rules }).reason, 'unknown');
});

test('a tested dip rule means hold, but only once the drop is big enough', () => {
  const at = (price, drop) => judge({ series: series({ 1: price }), today, rules, dip: { drop } });
  assert.deepEqual([at(85, 0.12).verdict, at(85, 0.12).reason], ['hold', 'recovers']);
  assert.equal(at(88, 0.2).reason, 'low');
});

test('a flip or season outranks today\'s price', () => {
  const high = series({ ...spikes(6), ...now });
  assert.equal(judge({ series: high, today, rules, holdUntil: today + 5 }).verdict, 'hold');
  assert.equal(judge({ series: high, today, rules, holdUntil: today }).reason, 'due');
});

const reply = (items, next = null) => ({ inventory: { items, timestamp: 0 }, _metadata: { links: { next } } });
const item = (id, amount, more) => ({ id, amount, equipped: false, faction_owned: false, ...more });

test('the inventory is read in pages, without equipped or faction items', async () => {
  const client = { request: async (path, params = {}) => {
    if (path === '/user/display') return { display: { items: [{ id: 1, quantity: 2 }] } };
    if (params.cat === 'Drug') return params.offset ? reply([item(1, 5)]) : reply([item(1, 10), item(9, 1)], 'more');
    if (params.cat === 'Melee') return reply([item(3, 1, { equipped: true }), item(4, 1, { faction_owned: true })]);
    if (params.cat === 'Candy') throw new Error('Too slow');
    return reply([]);
  } };
  const { owned, failed, problems } = await loadInventory(client);
  assert.deepEqual([...owned], [[9, { units: 1, displayed: 0 }], [1, { units: 17, displayed: 2 }]].sort((a, b) => [...owned.keys()].indexOf(a[0]) - [...owned.keys()].indexOf(b[0])));
  assert.deepEqual(failed, ['Candy']);
  assert.deepEqual(problems, ['Too slow']);
});

test('a key without access is an error, not an empty inventory', async () => {
  await assert.rejects(loadInventory({ request: async () => { throw new Error('No access'); } }), /No access/);
  assert.equal(new Set(INVENTORY_TYPES).size, 25);
});
