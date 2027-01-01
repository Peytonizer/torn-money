import assert from 'node:assert/strict';
import test from 'node:test';
import { bestResale, shopFlips } from '../js/core/resell.js';
import { dealCandidates } from '../js/core/deals.js';
import { getBazaarListings, getLowestInBazaars } from '../js/data/outside.js';
import { getCheapest } from '../js/data/selling.js';

const offer = (price, quantity, checked = 100) => ({ seller: 1, price, quantity, checked });
const base = { lowestOnMarket: null, average: 1000, fee: 0.05, bazaar: true, cash: 0, limit: 1000, freshSince: 50, minRate: 0.02, minProfit: 1 };

test('you list under the next seller, and never above the average', () => {
  const deal = bestResale({ ...base, listings: [offer(990, 50), offer(800, 10)] });
  assert.deepEqual([deal.price, deal.units, deal.cost, deal.profit, deal.venue], [989, 10, 8000, 1890, 'bazaar']);
  assert.equal(bestResale({ ...base, listings: [offer(800, 10), offer(5000, 1)] }).price, 1000);
  assert.equal(bestResale({ ...base, lowestOnMarket: 901, listings: [offer(800, 10), offer(980, 1)] }).price, 900);
});

test('cheaper stock left behind rules a deal out', () => {
  // The second listing looks cheap, but the first cannot be afforded and would undercut it.
  assert.equal(bestResale({ ...base, cash: 5000, listings: [offer(800, 100), offer(810, 5), offer(990, 5)] }), null);
  assert.equal(bestResale({ ...base, limit: 50, listings: [offer(800, 100), offer(990, 5)] }), null);
});

test('several listings are bought together when that pays more', () => {
  const deal = bestResale({ ...base, listings: [offer(800, 10), offer(810, 10), offer(990, 5)] });
  assert.equal(deal.offers.length, 2);
  assert.equal(deal.profit, 20 * 989 - 16100);
});

test('tiny margins and old listings are not deals', () => {
  assert.equal(bestResale({ ...base, listings: [offer(856_774, 513), offer(857_000, 10)], average: 873_586 }), null);
  assert.equal(bestResale({ ...base, listings: [offer(800, 10, 10), offer(990, 5)] }), null);
});

test('without a bazaar, the item market fee is counted', () => {
  const deal = bestResale({ ...base, bazaar: false, listings: [offer(800, 10), offer(850, 5)] });
  assert.equal(deal.venue, 'market');
  assert.ok(Math.abs(deal.profit - (15 * 950 - 12250)) < 1e-9, 'other bazaars do not undercut the item market');
});

test('shop flips respect stock, the daily limit and cash', () => {
  const items = [{ id: 1, name: 'Beer', type: 'Alcohol', marketPrice: 1000 }, { id: 2, name: 'Bat', type: 'Melee', marketPrice: 9000 }, { id: 3, name: 'Dud', type: 'Candy', marketPrice: 5 }];
  const shops = [{ name: 'Shop', items: [
    { id: 1, price: 10, stock: { current: 5000 } }, { id: 2, price: 1, stock: { current: 50 } }, { id: 3, price: 10, stock: { current: 50 } },
  ] }, { name: 'Dearer', items: [{ id: 1, price: 20, stock: { current: 5000 } }] }];
  const run = (changes) => shopFlips({ shops, items, fee: 0, dayLimit: 100, cash: 0, skipTypes: ['Melee'], ...changes });
  assert.deepEqual(run().map((row) => [row.item.name, row.shop, row.units, row.profit]), [['Beer', 'Shop', 100, 99_000]]);
  assert.equal(run({ cash: 55 })[0].units, 5);
  assert.equal(shopFlips({ shops: [{ name: 'S', items: [{ id: 1, price: 10, stock: { current: 0 } }] }], items, fee: 0, dayLimit: 100, cash: 0, skipTypes: [] }).length, 0);
});

test('the cheapest place to buy is found', async () => {
  const client = { request: async () => ({ itemmarket: { listings: [{ price: 90 }] } }) };
  assert.deepEqual(await getCheapest({ client, itemId: 1, getLowest: async () => new Map([[1, 95]]) }), { price: 90, place: 'item market' });
  assert.deepEqual(await getCheapest({ client, itemId: 1, getLowest: async () => new Map([[1, 80]]) }), { price: 80, place: 'bazaar' });
});

test('the shortlist keeps only items that could pass the full check, widest margin first', () => {
  const item = (id, marketPrice) => ({ id, marketPrice });
  const targets = [item(1, 1000), item(2, 1000), item(3, 1000), item(4, 1000), item(5, 10)];
  const lowest = new Map([[1, 970], [2, 500], [3, 995], [5, 5]]);
  assert.deepEqual(dealCandidates({ targets, lowest, limit: () => 100, minRate: 0.02, minProfit: 2000 }).map((entry) => entry.id), [2, 1]);
});

test('one summary request serves everyone, is refreshed later, and a failure is not kept', async () => {
  let asked = 0;
  const reply = async () => { asked++; return { ok: true, status: 200, json: async () => ({ items: [{ item_id: 1, lowest_price: 5 }, { item_id: 2, lowest_price: 1 }, { item_id: 3, lowest_price: null }] }) }; };
  await assert.rejects(getLowestInBazaars(async () => ({ ok: false, status: 429 }), () => 0), /needs a rest/);
  const [a] = await Promise.all([getLowestInBazaars(reply, () => 0), getLowestInBazaars(reply, () => 1000)]);
  assert.deepEqual([[...a], asked], [[[1, 5]], 1]);
  await getLowestInBazaars(reply, () => 200_000);
  assert.equal(asked, 2);
});

test('a refusal from weav3r.dev is waited out and tried once more', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const replies = [{ ok: false, status: 429 }, { ok: true, status: 200, json: async () => ({ listings: [{ player_id: 1, quantity: 1, price: 9, last_checked: 1 }] }) }];
  const fetch = t.mock.method(globalThis, 'fetch', async () => replies.shift());
  const listings = getBazaarListings(7);
  const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  await flush();
  assert.equal(fetch.mock.callCount(), 1);
  t.mock.timers.tick(60_000);
  assert.equal((await listings)[0].price, 9);
});

test('the last listing of a cut-off list is never bought, as its rival is unknown', () => {
  const listings = [{ seller: 1, quantity: 10, price: 500, checked: 9 }, { seller: 2, quantity: 10, price: 600, checked: 9 }];
  const find = (more) => bestResale({ listings, more, lowestOnMarket: null, average: 1000, fee: 0.5, bazaar: true, cash: 0, limit: 100, freshSince: 0, minRate: 0.02, minProfit: 1 });
  assert.deepEqual([find(false).units, find(false).price], [20, 1000]);
  assert.deepEqual([find(true).units, find(true).price], [10, 599]);
});
