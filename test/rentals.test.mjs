import assert from 'node:assert/strict';
import test from 'node:test';
import { RENTAL } from '../js/config.js';
import { bestToLet, letNeeded, likelyRent } from '../js/core/rentals.js';
import { getPropertyMarket } from '../js/data/rentals.js';

const rental = (cost_per_day, happy = 1000, modifications = []) => ({ cost_per_day, happy, modifications });
const home = { cost: 365_000, happy: 1000, upkeep: 100, modifications: [] };

test('rent comes from the low end of similar places, never better ones', () => {
  const rentals = [500, 300, 100, 400, 200].map((rent) => rental(rent));
  assert.deepEqual(likelyRent(home, rentals, RENTAL), { rent: 300, similar: 5 });
  assert.equal(likelyRent(home, rentals.slice(1), RENTAL), null);
  const better = [rental(900, 2000), rental(900, 1000, ['Airstrip']), rental(5, 500), rental(0)];
  assert.deepEqual(likelyRent(home, [...rentals, ...better], RENTAL), { rent: 300, similar: 5 });
  assert.equal(likelyRent({ ...home, modifications: ['Airstrip'] }, [...rentals, ...better], RENTAL).similar, 6);
});

test('time let covers both the other return and upkeep while empty', () => {
  // 50% of 365,000 is 500 a day. Let 60%: 0.6 x 900 - 0.4 x 100 = 500.
  assert.ok(Math.abs(letNeeded({ cost: 365_000, rent: 900, upkeep: 100, hurdleApr: 0.5 }) - 0.6) < 1e-9);
  assert.ok(letNeeded({ cost: 365_000, rent: 400, upkeep: 100, hurdleApr: 0.5 }) > 1);
});

test('the best buy is the one that can sit empty longest', () => {
  const rentals = Array.from({ length: 6 }, () => rental(900));
  const best = bestToLet({ sales: [{ ...home, cost: 730_000 }, home, { ...home, happy: 9000, cost: 1 }], rentals, hurdleApr: 0.5, rules: RENTAL });
  assert.equal(best.cost, 365_000);
  assert.ok(Math.abs(best.fullRate - 0.9) < 1e-9);
  assert.equal(bestToLet({ sales: [], rentals, hurdleApr: 0.5, rules: RENTAL }), null);
});

test('reads every page, and says what it left', async () => {
  const asked = [];
  const client = { requestInBackground: async (path, { offset }) => {
    asked.push([path, offset]);
    const listings = [{ offset }];
    return path.endsWith('rentals') ? { rentals: { listings }, _metadata: { links: { next: null }, total: 1 } }
      : { properties: { listings }, _metadata: { links: { next: 'more' }, total: 950 } };
  } };
  const market = await getPropertyMarket(client, 13, 2);
  assert.deepEqual(asked, [['/market/13/properties', 0], ['/market/13/properties', 100], ['/market/13/rentals', 0]]);
  assert.deepEqual([market.sales.length, market.rentals.length, market.missed], [2, 1, 948]);
});
