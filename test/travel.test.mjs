import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { COUNTRIES, FLY_METHODS } from '../js/config.js';
import { compareVenues, dealTargets, findDeals, openingValue } from '../js/core/deals.js';
import { planTrips } from '../js/core/travel.js';
import { getBazaarListings, loadTraveller } from '../js/data/outside.js';

const item = (name, marketPrice, limit = 1000) => ({ name, marketPrice, limit });
const items = new Map([[1, item('Flower', 50_000)], [2, item('Plushie', 80_000)], [3, item('Dud', 100)], [4, item('Rare', 900_000, 2)]]);
const stocks = {
  mex: { update: 940, stocks: [{ id: 1, quantity: 500, cost: 5000 }, { id: 2, quantity: 4, cost: 10_000 }, { id: 3, quantity: 900, cost: 400 }, { id: 99, quantity: 9, cost: 1 }] },
  jap: { update: 400, stocks: [{ id: 4, quantity: 0, cost: 100_000 }] },
};
const plan = (changes) => planTrips({
  stocks, items, countries: COUNTRIES, method: FLY_METHODS.Airstrip, bookTime: 1, capacity: 15, cash: Infinity, fee: 0.05, ticketPrice: 0, thinLoads: 10, now: 1000, ...changes,
});

test('fills the bag with the best items in stock', () => {
  const [mexico, japan] = plan();
  assert.equal(mexico.country, 'Mexico');
  assert.deepEqual(mexico.bag.map((good) => [good.name, good.units]), [['Plushie', 4], ['Flower', 11]]);
  assert.equal(mexico.profit, 4 * 66_000 + 11 * 42_500);
  assert.equal(mexico.cost, 4 * 10_000 + 11 * 5000);
  assert.equal(mexico.minutes, 35);
  assert.equal(mexico.ageMinutes, 1);
  assert.ok(mexico.thin, 'four plushies will not last');
  assert.equal(mexico.full.bag[0].units, 15);
  assert.deepEqual(japan.bag, []);
  assert.equal(japan.full.bag[0].units, 2, 'the resale limit still applies');
});

test('cash, fares and tickets are taken into account', () => {
  const poor = plan({ cash: 23_000 })[0];
  assert.deepEqual(poor.bag.map((good) => good.units), [2]);
  assert.equal(poor.cost, 20_000);
  const profit = plan()[0].profit;
  const standard = plan({ method: FLY_METHODS.Standard }).find((trip) => trip.country === 'Mexico');
  assert.equal(standard.profit, profit - 2760);
  assert.equal(standard.minutes, 50);
  assert.ok(plan({ method: FLY_METHODS.Business, ticketPrice: 6e6 }).every((trip) => trip.profit < 0));
});

test('box odds add up, and the fee can turn a gain into a loss', () => {
  const { containers } = JSON.parse(readFileSync(new URL('../data/containers.json', import.meta.url)));
  assert.equal(containers.length, 15);
  const total = (name) => Object.values(containers.find((entry) => entry.name === name).items).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total('Goodie Bag') - 30) < 0.001);
  assert.ok(Math.abs(total('Tin of Treats') - 6) < 0.001);
  assert.equal(total('Box of Grenades'), 100);
  // Prices published beside the odds on 2026-12-31, whose average came to $294,970.
  const prices = new Map([['Box of Medical Supplies', 283_823], ['Empty Blood Bag', 17_540], ['First Aid Kit', 9915], ['Morphine', 15_284], ['Small First Aid Kit', 4519]]);
  const container = containers.find((entry) => entry.name === 'Box of Medical Supplies');
  const free = openingValue({ container, prices, fee: 0 });
  assert.ok(Math.abs(free.worth - 294_970) < 5, String(free.worth));
  assert.ok(free.gain > 0 && openingValue({ container, prices, fee: 0.05 }).gain < 0);
  prices.delete('Morphine');
  assert.equal(openingValue({ container, prices, fee: 0 }), null);
});

test('a deal must beat the cheapest current listing, not just the average', () => {
  const listings = [{ seller: 7, quantity: 50, price: 80_000, checked: 0 }, { seller: 8, quantity: 50, price: 99_000, checked: 0 }];
  const search = { item: item('Thing', 100_000), listings, fee: 0.05, cash: 0, limit: 1000, minProfit: 100_000 };
  const [deal, ...others] = findDeals({ ...search, lowestOnMarket: 98_001 });
  assert.equal(others.length, 0);
  assert.equal(deal.resale, 98_000);
  assert.ok(Math.abs(deal.profit - 50 * (93_100 - 80_000)) < 1);
  assert.equal(findDeals({ ...search, lowestOnMarket: 84_000 }).length, 0);
  assert.equal(findDeals({ ...search, lowestOnMarket: null, cash: 850_000 })[0].units, 10);
  const pool = [{ type: 'Drug', marketPrice: 10, circulation: 10 }, { type: 'Drug', marketPrice: 9, circulation: 99 }, { type: 'Melee', marketPrice: 9, circulation: 99 }];
  assert.deepEqual(dealTargets(pool, ['Drug'], 0).map((entry) => entry.marketPrice), [9, 10]);
  assert.equal(dealTargets(pool, ['Drug'], 9).length, 1);
});

test('outside sources get no key, and faults read clearly', async () => {
  let seen;
  const reply = (body, ok = true) => async (url, options) => { seen = { url, options }; return { ok, status: ok ? 200 : 503, json: async () => body }; };
  const listings = await getBazaarListings(206, reply({ listings: [{ player_id: 1, quantity: 2, price: 5, last_checked: 9 }, { player_id: 1, quantity: 2, price: 1 }] }));
  assert.deepEqual(listings, [{ seller: 1, quantity: 2, price: 5, checked: 9 }]);
  assert.equal(seen.options.headers, undefined);
  assert.equal(seen.options.credentials, 'omit');
  await assert.rejects(getBazaarListings(206, reply({}, false)), /503/);
  await assert.rejects(getBazaarListings(206, async () => { throw new TypeError('x'); }), /could not be reached/);
});

test('traveller details survive a key without access', async () => {
  const client = { request: async (path) => { if (path === '/user/travel') return { travel: { method: 'Airstrip' } }; throw new Error('no'); } };
  assert.deepEqual(await loadTraveller(client), { method: 'Airstrip', capacity: null });
});

test('compares what a seller keeps in each place', () => {
  const base = { marketPrice: 100_000, fee: 0.05, skipUnits: 10 };
  const listings = [{ price: 60_000, quantity: 1 }, { price: 98_000, quantity: 40 }];
  const usual = compareVenues({ ...base, listings, lowestOnMarket: 100_001 });
  assert.equal(usual.bazaar.keep, 97_999, 'one odd cheap unit does not set the price');
  assert.equal(usual.market.keep, 95_000);
  const flooded = compareVenues({ ...base, listings: [{ price: 90_000, quantity: 99 }], lowestOnMarket: 100_001 });
  assert.ok(flooded.market.keep > flooded.bazaar.keep, 'a flooded bazaar can still lose');
  assert.equal(compareVenues({ ...base, listings: [], lowestOnMarket: 80_001 }).bazaar.price, 80_000);
});

test('bazaar sellers see deals the item market fee would hide', () => {
  const listings = [{ seller: 1, quantity: 50, price: 94_000 }, { seller: 2, quantity: 50, price: 99_001 }];
  const search = { item: item('Thing', 100_000), listings, lowestOnMarket: 100_001, fee: 0.05, cash: 0, limit: 1000, minProfit: 100_000, skipUnits: 10 };
  assert.equal(findDeals(search).length, 0);
  const deals = findDeals({ ...search, bazaar: true });
  assert.equal(deals.length, 1);
  assert.deepEqual([deals[0].venue, deals[0].resale, deals[0].profit], ['bazaar', 99_000, 250_000]);
});
