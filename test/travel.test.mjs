import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { COUNTRIES, FLY_METHODS } from '../js/config.js';
import { bestSale, compareVenues, findRival, shopOffer, dealTargets, openingValue } from '../js/core/deals.js';
import { itemRuns, planTrips } from '../js/core/travel.js';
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

test('deal targets are affordable everyday items, most valuable supply first', () => {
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
  const base = { marketPrice: 100_000, fee: 0.05, oddUnits: 10 };
  const listings = [{ price: 60_000, quantity: 1 }, { price: 98_000, quantity: 40 }];
  const usual = compareVenues({ ...base, listings, market: [{ price: 100_001, quantity: 1 }] });
  assert.equal(usual.bazaar.keep, 97_999, 'one odd cheap unit does not set the price');
  assert.equal(usual.market.keep, 95_000);
  const flooded = compareVenues({ ...base, listings: [{ price: 90_000, quantity: 99 }], market: [{ price: 100_001, quantity: 1 }] });
  assert.ok(flooded.market.keep > flooded.bazaar.keep, 'a flooded bazaar can still lose');
  assert.equal(compareVenues({ ...base, listings: [], market: [{ price: 80_001, quantity: 1 }] }).bazaar.price, 80_000);
});

test('one oddly cheap seller does not set the price', () => {
  // Live Patagonian Fossil listings, 1 January 2027.
  const offers = [[600_597, 27], [662_499, 2], [664_499, 4], [664_499, 17]].map(([price, quantity]) => ({ price, quantity }));
  const { rival, odd } = findRival(offers, 659_902, 104);
  assert.equal(rival.price, 662_499);
  assert.deepEqual(odd, [offers[0]]);
  assert.equal(findRival(offers, 659_902, 20).rival.price, 600_597, 'a big stock will still be there');
  assert.equal(findRival(offers, 610_000, 104).rival.price, 600_597, 'near the average is not odd, even if others ask more');
  assert.equal(findRival(offers.slice(0, 1), 659_902, 104).rival.price, 600_597, 'with nobody else there is nothing to compare');
  const pair = [{ price: 600, quantity: 1 }, { price: 610, quantity: 1 }, { price: 980, quantity: 9 }];
  assert.equal(findRival(pair, 1000, 10).rival.price, 980, 'two cheap ones together are both passed over');
  const falling = [600, 610, 620, 630, 980].map((price) => ({ price, quantity: 1 }));
  assert.equal(findRival(falling, 1000, 10).rival.price, 600, 'four sellers agreeing is the market');
  assert.equal(findRival([], 1000, 10).rival, null);
});

test('runs for one item show every shelf, with savings for using it yourself', () => {
  const countries = [{ code: 'a', name: 'A', minutes: 30, fare: 100 }, { code: 'b', name: 'B', minutes: 60, fare: 100 }, { code: 'c', name: 'C', minutes: 60, fare: 100 }];
  const stocks = {
    a: { update: 0, stocks: [{ id: 1, quantity: 50, cost: 700 }, { id: 2, quantity: 50, cost: 1 }] },
    b: { update: 0, stocks: [{ id: 1, quantity: 0, cost: 600 }] }, c: { update: 0, stocks: [{ id: 2, quantity: 9, cost: 1 }] },
  };
  const trips = planTrips({
    stocks, countries, items: new Map([[1, { name: 'Xanax', marketPrice: 1000, limit: 99 }]]), prices: new Map([[1, 900]]),
    method: { time: 1, paysFare: true }, bookTime: 1, capacity: 10, cash: Infinity, fee: 0, ticketPrice: 0, thinLoads: 1, now: 0,
  });
  const runs = itemRuns({ trips, stocks, countries, itemId: 1, buyPrice: 950 });
  assert.deepEqual(runs.map((run) => [run.trip.country, run.cost, run.units, run.cheapest, run.saved]), [['A', 700, 10, false, 2400], ['B', 600, 0, true, null]]);
  assert.equal(runs[0].trip.profit, 1900);
});

test('sells to a shop when listing would barely beat it', () => {
  const bond = { ...item('Bond', 90_019), shops: [
    { country: 'Cayman Islands', shop: null, buy_price: 75_000, sell_price: 99_000 }, { country: 'Torn', shop: 'Pawn Shop', buy_price: null, sell_price: 90_000 }, { country: 'Torn', shop: 'Docks', buy_price: 5, sell_price: null }] };
  assert.deepEqual(shopOffer(bond), { shop: 'Pawn Shop', price: 90_000 }, 'nobody can sell to a shop abroad');
  assert.equal(shopOffer(item('Plain', 1)), null);
  const sale = (price, fee) => bestSale({ item: bond, price, fee, margin: 0.01 });
  assert.deepEqual(sale(90_009, 0), { price: 90_000, keep: 90_000, shop: 'Pawn Shop' });
  assert.equal(sale(94_000, 0.05).shop, 'Pawn Shop', 'the fee counts');
  assert.deepEqual(sale(95_000, 0), { price: 95_000, keep: 95_000, shop: null });
  const [trip] = plan({ stocks: { cay: { update: 940, stocks: [{ id: 9, quantity: 500, cost: 75_000 }] } }, items: new Map([[9, { ...bond, limit: 99 }]]), shopMargin: 0.01 });
  assert.equal(trip.bag[0].shop, 'Pawn Shop');
  assert.equal(trip.profit, 15 * 15_000, 'no sale fee at a shop');
});
