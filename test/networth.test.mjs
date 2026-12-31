import assert from 'node:assert/strict';
import test from 'node:test';
import { countedDeposit, goalYear, project, reaches, samePace } from '../js/core/networth.js';
import { createNetWorth, sampleDays } from '../js/data/networth.js';

const DAY = 86400;
const today = Date.UTC(2027, 0, 1) / (DAY * 1000);
const now = today * DAY + 100;
const rules = { meritStep: 0.05, maxMerits: 10, tciBonus: 0.1, depositLimit: 1000 };
const terms = [{ days: 90, baseApr: 0.365 }, { days: 7, baseApr: 0.1 }];
const block = { id: 1, acronym: 'AAA', requirement: 100, frequency: 10, price: 10, shares: 100, value: 20 };
const mine = (changes) => ({ cash: 0, merits: 0, bankBusy: false, deposit: null, rig: null, ...changes });
const run = (changes) => project({ total: 5000, today, lastDay: today + 100, now, settings: mine(), stocks: [], terms, rules, bankFigure: 0, ...changes });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} is not ${expected}`);

test('the goal year holds until it ends, then moves on', () => {
  assert.equal(goalYear(today - 1, 2027).year, 2027);
  assert.deepEqual(goalYear(today + 364, 2027), { year: 2027, firstDay: today, lastDay: today + 364 });
  assert.equal(goalYear(today + 365, 2027).year, 2028);
});

test('blocks pay without anything being done', () => {
  const result = run({ stocks: [block], reinvest: false });
  near(result.gains.stocks, 200);
  near(result.final, 5200);
  assert.equal(result.points.length, 101);
});

test('a deposit adds only the profit Torn has not counted yet', () => {
  const deposit = { principal: 500, profit: 80, payout: 580, until: now + 10 * DAY };
  const settings = mine({ deposit, bankBusy: true });
  near(run({ settings, bankFigure: 500, reinvest: false }).final, 5080);
  near(run({ settings, bankFigure: 580, reinvest: false }).final, 5000);
  assert.deepEqual(countedDeposit(deposit, 580), { counted: 580, upfront: true });
});

test('a deposit is renewed when it ends, and one still running has not paid', () => {
  // 90 days at 36.5% a year is 9%. The first ends on day 90 and the second is still going at day 100.
  const result = run({ settings: mine({ cash: 1000 }), stocks: [] });
  near(result.gains.bank, 90);
  near(result.points[89].value, 5000);
  near(result.points[91].value, 5090);
  near(run({ settings: mine({ cash: 1000 }), lastDay: today + 185 }).gains.bank, 180); // the limit stops it compounding
});

test('money over the bank limit buys blocks, and buying them is not itself a gain', () => {
  const stock = { ...block, shares: 0 };
  const result = run({ settings: mine({ cash: 2000 }), stocks: [stock], lastDay: today + 10 });
  near(result.gains.stocks, 20);
  near(result.final, 5020);
  near(result.shareValue, 1000);
});

test('cash that will fit in the bank waits for the deposit to end', () => {
  const deposit = { principal: 100, profit: 10, payout: 110, until: now + 50 * DAY };
  const settings = mine({ cash: 800, deposit, bankBusy: true });
  const cheap = { ...block, shares: 0, requirement: 10, value: 1 };
  assert.equal(run({ settings, stocks: [cheap], bankFigure: 100, lastDay: today + 40 }).gains.stocks, 0);
});

test('job points bring deposits forward', () => {
  const rig = { rating: 10, points: 0, cost: 1, hours: 1, limitBoost: 0 };
  const plain = run({ settings: mine({ cash: 1000 }), lastDay: today + 70 });
  const quick = run({ settings: mine({ cash: 1000, rig }), lastDay: today + 70 });
  assert.equal(plain.gains.bank, 0);
  near(quick.gains.bank, 90);
});

test('a deposit with no known end is left out, not guessed', () => {
  const result = run({ settings: mine({ cash: 1000, bankBusy: true }) });
  assert.equal(result.bankKnown, false);
  assert.equal(result.gains.bank, 0);
});

test('extra profit is added daily and the target date is found', () => {
  const result = run({ extraPerDay: 10, lastDay: today + 20 });
  near(result.gains.extra, 200);
  assert.equal(reaches(result.points, 5100), today + 10);
  assert.equal(reaches(result.points, 9000), null);
});

test('last year\'s pace needs about a year of history', () => {
  const history = [{ day: today - 360, value: 1400 }, { day: today - 100, value: 3000 }];
  assert.deepEqual(samePace({ history, total: 5000, today, lastDay: today + 100 }), { perDay: 10, final: 6000 });
  assert.equal(samePace({ history: history.slice(1), total: 5000, today, lastDay: today + 100 }), null);
});

test('samples cover the year without asking for days to come', () => {
  const days = sampleDays(today + 100, today);
  assert.ok(days.includes(today));
  assert.equal(days.at(-1), today + 99);
  assert.ok(days[0] <= today + 100 - 357 && days.length < 40);
  assert.ok(!sampleDays(today, today).includes(today));
});

function fakeTorn({ limited = true, id = 1 } = {}) {
  const asked = [];
  return { asked, request: async (path, params = {}) => {
    asked.push(path);
    if (path === '/user/basic') return { profile: { id } };
    if (path === '/user/networth') {
      if (!limited) throw new Error('Access level of this key is not high enough');
      return { networth: { total: 1000, points: 5, timestamp: now,
        money: { pending: 0, wallet: 10, vault: 20, bookie: 0, city_bank: 500, cayman_bank: 0, piggy_bank: 0, loans: -7, unpaid_fees: 0 },
        items: { inventory: 100, display_case: 0, bazaar: 50, trades: 0, item_market: 0, auction_house: 0, enlisted_cars: 0 },
        assets: { property: 200, stock_market: 122, company: 0 } } };
    }
    assert.ok(params.stat.split(',').length <= 10);
    return { personalstats: params.stat.split(',').map((name) => ({ name, value: name === 'networth' ? 900 : 10, timestamp: params.timestamp })) };
  } };
}
function fakeDb() {
  const store = new Map();
  return { get: async (_, key) => structuredClone(store.get(key)), set: async (_, key, value) => { store.set(key, structuredClone(value)); } };
}
const when = { today: today + 30, firstDay: today, sinceDay: today };

test('net worth history is downloaded once, and parts add up to the total', async () => {
  const client = fakeTorn();
  const store = fakeDb();
  const first = await createNetWorth({ client, db: store }).load(when);
  assert.equal(first.groups.Items, 150);
  assert.equal(Object.values(first.groups).reduce((a, b) => a + b), 1000);
  assert.equal(Object.values(first.before).reduce((a, b) => a + b), 900);
  client.asked.length = 0;
  const second = await createNetWorth({ client, db: store }).load(when);
  assert.deepEqual(client.asked.sort(), ['/user/basic', '/user/networth']);
  assert.deepEqual(second, first);
  const other = fakeTorn({ id: 2 });
  await createNetWorth({ client: other, db: store }).load(when);
  assert.ok(other.asked.length > 20, 'another player starts from nothing');
});

test('a Public key still gets the history', async () => {
  const result = await createNetWorth({ client: fakeTorn({ limited: false }), db: fakeDb() }).load(when);
  assert.equal(result.live, false);
  assert.equal(result.total, 900);
  assert.equal(result.groups, null);
});
