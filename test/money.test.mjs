import assert from 'node:assert/strict';
import test from 'node:test';
import { depositWays, roomToFall } from '../js/core/deposit.js';
import { earners } from '../js/core/earners.js';
import { jobWorth, perkCash, rankCompanies } from '../js/core/jobs.js';
import { dearerThan, energyCosts, holdTest } from '../js/core/points.js';

const rules = { meritStep: 0.05, maxMerits: 10, tciBonus: 0.1, tciHoldDays: 7, depositLimit: 2000 };
const tci = { requirement: 10, shares: 0, price: 50 }; // 500 in all
const base = { capital: 3000, cash: 600, lead: 20, days: 90, baseApr: 0.5, merits: 0, tci, limit: 2000, rules, saleFee: 0.001 };
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} is not ${expected}`);

test('TCI just for the deposit adds a tenth of the interest, less the fee', () => {
  const ways = depositWays(base);
  const [brief, plain] = ['brief', 'plain'].map((kind) => ways.find((way) => way.kind === kind));
  near(plain.interest, 2000 * 0.5 * 90 / 365);
  near(brief.interest, plain.interest * 1.1);
  near(brief.yearly - plain.yearly, 2000 * 0.05 - 0.5 * 365 / 90);
  assert.equal(brief.wait, 0);
  // At exactly that fall in price, the gain is gone.
  near(roomToFall({ brief, plain, lasts: 90 }) * 500, plain.interest * 0.1 - 0.5);
});

test('TCI is left alone when its cost comes out of the deposit', () => {
  const ways = depositWays({ ...base, capital: 2100 });
  assert.equal(ways[0].kind, 'plain');
  assert.equal(ways.find((way) => way.kind === 'brief').deposit, 1600);
});

test('without the cash or the time beforehand, the deposit waits a week', () => {
  for (const change of [{ cash: 400 }, { lead: 3 }]) {
    const brief = depositWays({ ...base, ...change }).find((way) => way.kind === 'brief');
    assert.equal(brief.wait, 7);
    near(brief.yearly, (brief.interest - 0.5) * 365 / 97);
  }
});

test('keeping TCI gives up what the money could earn elsewhere', () => {
  const ways = depositWays({ ...base, otherIncome: (money) => money * 0.3 });
  assert.equal(ways[0].kind, 'brief');
  assert.ok(ways.find((way) => way.kind === 'keep').yearly < ways[0].yearly);
  assert.deepEqual(depositWays({ ...base, tci: { ...tci, shares: 10 } }).map((way) => way.kind), ['owned']);
  assert.deepEqual(depositWays({ ...base, tci: undefined }).map((way) => way.kind), ['plain']);
  assert.equal(depositWays({ ...base, capital: 400 }).length, 1, 'too dear to buy at all');
});

const DAY = 86400;
const now = 1000 * DAY;
const limits = { window: 90, minSales: 2, minDays: 30 };
const sale = (bought, sold, source) => ({ units: 1, paid: 100, price: 110, fee: 0, soldAt: now - sold * DAY, trade: { boughtAt: now - bought * DAY, source } });
const quiet = { now, deposit: null, stocks: [], sales: [], trades: [], rules: limits };

test('earnings are compared by the day and by the cash they tie up', () => {
  const rows = earners({
    ...quiet, wage: 3,
    deposit: { principal: 1000, profit: 90, start: now - 10 * DAY, until: now + 80 * DAY },
    stocks: [{ requirement: 10, shares: 10, price: 5, value: 70, frequency: 7 }, { requirement: 10, shares: 9, price: 5, value: 70, frequency: 7 }],
    rentals: [{ status: 'rented', cost_per_day: 6, market_price: 100, upkeep: { property: 1, staff: 1 } }, { status: 'for_rent', cost_per_day: 6, market_price: 100, upkeep: { property: 1, staff: 1 } }, { status: 'in_use', market_price: 5000 }],
  });
  assert.deepEqual(rows.map(({ name, perDay, capital }) => [name, perDay, capital]), [
    ['Stock payouts', 10, 50], ['Rentals', 4, 200], ['Wage', 3, 0], ['Bank deposit', 1, 1000],
  ]);
});

test('unsold stock counts as cash tied up, and trips are kept apart', () => {
  const held = { units: 2, paid: 100, boughtAt: now - 20 * DAY };
  const rows = earners({ ...quiet, sales: [sale(40, 30), sale(40, 30), sale(4, 2, 'abroad')], trades: [held] });
  const flips = rows.find((row) => row.name === 'Flips');
  assert.equal(flips.profit, 20);
  assert.equal(flips.days, 40);
  near(flips.capital, (2 * 100 * 10 + 200 * 20) / 40);
  near(flips.rate, 20 / 6000 * 365);
  const travel = rows.find((row) => row.name === 'Travel');
  assert.equal(travel.sales, 1);
  assert.ok(travel.early && !flips.early);
  assert.equal(travel.rate, null, 'one sale is not enough for a yearly return');
  assert.deepEqual(earners(quiet), []);
});

test('holding points is tested on stretches that do not overlap', () => {
  const points = Array.from({ length: 1000 }, (_, day) => ({ day, price: 100 + day }));
  const result = holdTest({ points, days: 90, hurdleDaily: 0, today: 1000, years: 1 });
  assert.equal(result.n, 4);
  assert.equal(result.beat, 4);
  assert.equal(holdTest({ points, days: 90, hurdleDaily: 0.01, today: 1000, years: 1 }).beat, 0);
  assert.equal(holdTest({ points: [], days: 90, hurdleDaily: 0, today: 1000, years: 1 }).typical, null);
  near(dearerThan({ points, price: 1000, today: 1000, days: 200 }).share, 0.5);
  assert.deepEqual(energyCosts({ pointPrice: 100, refillPoints: 30, bar: 150, xanaxPrice: 5000, xanaxEnergy: 250 }), { refill: 3000, perRefill: 20, perXanax: 20 });
  assert.equal(energyCosts({ pointPrice: 100, refillPoints: 30, xanaxEnergy: 250 }).perRefill, null);
});

const prices = { itemPrices: new Map([['first aid kit', 50]]), pointPrice: 10, fee: 0 };
test('only perks that plainly pay something are priced', () => {
  assert.equal(perkCash('$1,000', prices), 1000);
  assert.equal(perkCash('Gain 3x First Aid Kit', prices), 150);
  assert.equal(perkCash('5 points', prices), 50);
  for (const text of ['Reduce costs by $500', '3 energy', '10 points of strength', '2x Mystery', '50% investment banking limit']) assert.equal(perkCash(text, prices), null, text);
});

test('a job point is only spent once, on its best use', () => {
  const type = { id: 1, name: 'Shop', specials: [
    { name: 'A', effect: '$100', cost: 10, rating: 1 }, { name: 'B', effect: '$300', cost: 10, rating: 3 }, { name: 'C', effect: '$900', cost: 1, rating: 9 },
  ] };
  const bank = { principal: 0, apr: 0.5, spare: 0 };
  const worth = jobWorth({ type, rating: 5, pay: 20, own: 1, prices, bank, rules });
  assert.equal(worth.best.name, 'B');
  assert.equal(worth.total, 5 * 30 + 20 + 1);
  assert.equal(worth.perks.length, 2);
  const rig = { id: 2, name: 'Oil Rig', specials: [{ name: 'Oil Mogul', cost: 3, rating: 5, effect: 'by 1 hour' }, { name: 'Fat Cat', cost: 0, rating: 10, effect: '50% limit' }] };
  const oil = jobWorth({ type: rig, rating: 10, prices, bank: { principal: 2000, apr: 0.73, spare: 400 }, rules });
  near(oil.points, 2000 * 0.73 / 365 / 24 / 3 * 10);
  near(oil.room, 400 * 0.73 / 365);
});

test('companies are ranked by what they take in for each worker', () => {
  const company = (name, hired, weekly) => ({ name, employees: { hired }, income: { weekly } });
  assert.deepEqual(rankCompanies([company('a', 10, 700), company('b', 1, 140), company('c', 0, 900)]).map(({ name, perWorker }) => [name, perWorker]), [['b', 20], ['a', 10]]);
});
