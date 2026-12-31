import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BANK_RULES as rules, DEFAULT_SETTINGS } from '../js/config.js';
import { dailyRate } from '../js/core/backtest.js';
import { evaluateFlip, flipRecord, relativePrice, schedule, shareBudget, shortlisted } from '../js/core/flips.js';
import { dayFromDate, isoDay } from '../js/core/series.js';
import { spareMoney } from '../js/core/spare.js';
import { createScanner, scanTargets } from '../js/data/scanner.js';

const { events } = JSON.parse(readFileSync(new URL('../data/events.json', import.meta.url)));
const today = dayFromDate(2027, 1, 4);
const years = [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027];
const item = { id: 1, name: 'Bauble', type: 'Collectible', marketPrice: 1e5, circulation: 1e6 };
function random(seed) {
  let state = seed;
  return () => { state = (state * 1664525 + 1013904223) % 4294967296; return state / 4294967296; };
}
function build(priceOn) {
  const series = [];
  for (let day = dayFromDate(2017, 1, 1); day < today; day++) series.push({ day, price: priceOn(day), circulation: 1e6 });
  return series;
}
function festive(seed) {
  const noise = random(seed);
  return build((day) => {
    const when = new Date(day * 86400000);
    const glut = (when.getUTCMonth() === 11 && when.getUTCDate() > 20) || (when.getUTCMonth() === 0 && when.getUTCDate() < 25);
    return Math.round((glut ? 6e4 : 1e5) * (0.97 + 0.06 * noise()));
  });
}
const test1 = (series, event) => evaluateFlip({ item, series, event, years, fee: 0.05, hurdleDaily: dailyRate(0.32, 90), today, liquidityCap: 0.001 });

test('a real glut is shortlisted once, as a buy now', () => {
  const series = festive(3);
  const records = events.map((event) => [event, test1(series, event)]).filter(([, row]) => shortlisted(row)).map(([event, row]) => flipRecord(row, event));
  assert.ok(records.length >= 1);
  const { now, soon } = schedule(records, events, today);
  assert.equal(now.length + soon.length, 1, 'one entry per item, however many events find it');
  const [entry] = [...now, ...soon];
  assert.ok(entry.buyDay >= dayFromDate(2026, 12, 25) && entry.buyDay <= dayFromDate(2027, 1, 25), isoDay(entry.buyDay));
  assert.ok(entry.usualRelative < 0.75);
  assert.ok(relativePrice(series, today - 2) < 0.75);
});

test('random items rarely reach the shortlist, even against every event', () => {
  let found = 0;
  const items = 40;
  for (let seed = 1; seed <= items; seed++) {
    const next = random(seed * 104729);
    let level = 0;
    const series = build(() => { level = level * 0.98 + (next() - 0.5) * 0.1; return Math.round(1e5 * Math.exp(level)); });
    if (events.some((event) => shortlisted(test1(series, event)))) found++;
  }
  console.log(`random items shortlisted: ${found} of ${items}`);
  assert.ok(found <= items * 0.1, `${found} of ${items}`);
});

test('the budget is spread, capped and never overspent', () => {
  const entries = [{ units: 1000, price: 1e6 }, { units: 10, price: 1e6 }, { units: 1000, price: 1e6 }, { units: 1000, price: 1e6 }];
  const shared = shareBudget(entries, 90e6, 1 / 3);
  assert.deepEqual(shared.map((entry) => entry.spend / 1e6), [30, 10, 30, 20]);
  assert.equal(shareBudget(entries, 0, 1 / 3)[0].buyUnits, 0);
});

test('money over the bank limit is judged against stocks', () => {
  const stocks = [{ id: 1, acronym: 'X', requirement: 100, price: 1e6, shares: 0, value: 1e6 * 32 / 365 * 7, frequency: 7 }];
  const now = 1_000_000;
  const run = (changes) => spareMoney({ stocks, baseApr: 0.49, rules, now, settings: { ...DEFAULT_SETTINGS, merits: 10, ...changes } });
  const bank = run({ cash: 1e9 });
  assert.equal(bank.against, 'bank');
  assert.equal(bank.budget, 1e9);
  const over = run({ cash: 2.5e9 });
  assert.equal(over.budget, 5e8);
  assert.ok(Math.abs(over.hurdleApr - 0.32) < 1e-9);
  const rig = { rating: 7, points: 900, cost: 3, hours: 1, limitBoost: 0 };
  const deposit = { payout: 2.4e9, until: now + 100 * 3600 };
  const endable = run({ cash: 0, bankBusy: true, deposit, rig });
  assert.ok(endable.canEndNow);
  assert.ok(Math.abs(endable.budget - 4e8) < 1);
  const locked = run({ cash: 5, bankBusy: true, deposit, rig: { ...rig, points: 0 } });
  assert.equal(locked.budget, 5);
  assert.equal(locked.against, 'stocks');
});

test('the scan skips tiny items, resumes, and is not repeated', async () => {
  const items = [item, { ...item, id: 2, name: 'Dull' }, { ...item, id: 3, marketPrice: 10 }, { ...item, id: 4, type: 'Weapon' }];
  assert.deepEqual(scanTargets(items, 0.001).map((entry) => entry.id), [1, 2]);
  const store = new Map();
  const db = { get: async (s, k) => structuredClone(store.get(k)), set: async (s, k, v) => { store.set(k, structuredClone(v)); } };
  const loads = [];
  let broken = true;
  const getHistory = async (id) => {
    loads.push(id);
    if (id === 2 && broken) throw Object.assign(new Error('offline'), { code: 17 });
    return id === 1 ? festive(5) : build(() => 100);
  };
  const options = { items, events, settings: DEFAULT_SETTINGS, hurdleApr: 0.32 };
  const make = () => createScanner({ getHistory, db, now: () => today * 86400 });
  const first = make();
  await first.start(options);
  assert.equal(first.state.status, 'failed');
  assert.ok(first.state.records.length > 0);
  broken = false;
  const second = make();
  await second.start(options);
  assert.equal(second.state.status, 'done');
  const before = loads.length;
  await make().start(options);
  assert.equal(loads.length, before, 'a finished scan loads nothing');
  await make().start({ ...options, hurdleApr: 0.6 });
  assert.equal(loads.length, before + 2, 'a very different target rescans');
});

test('a move found by several events is named after the nearest one', () => {
  const record = (eventId, buyOffset, gain) => ({ itemId: 1, eventId, gain, suggested: { buyOffset, sellOffset: buyOffset + 60 } });
  const pair = [
    { id: 'far', name: 'Far', rule: { type: 'fixed', month: 11, day: 14, length: 1 } },
    { id: 'near', name: 'Near', rule: { type: 'fixed', month: 12, day: 20, length: 12 } },
  ];
  const pick = (records) => schedule(records, pair, today).now.map((entry) => entry.eventId);
  const far = record('far', 52, 0.72);
  assert.deepEqual(pick([far, record('near', 16, 0.70)]), ['near']);
  assert.deepEqual(pick([record('near', 16, 0.70), far]), ['near']);
  assert.deepEqual(pick([far, record('near', 16, 0.40)]), ['far'], 'a clearly better gain still wins');
});

test('changing where you sell stops the old scan and starts a new one', async () => {
  const items = [1, 2, 3, 4].map((id) => ({ ...item, id }));
  const store = new Map();
  const db = { get: async (s, k) => structuredClone(store.get(k)), set: async (s, k, v) => { store.set(k, structuredClone(v)); } };
  const loads = [];
  const scanner = createScanner({ db, now: () => today * 86400, getHistory: async (id) => { loads.push(id); return build(() => 100); } });
  const options = { items, events, settings: DEFAULT_SETTINGS, hurdleApr: 0.32 };
  const first = scanner.start(options);
  assert.equal(scanner.start(options), first, 'the same request joins the running scan');
  const second = scanner.start({ ...options, settings: { ...DEFAULT_SETTINGS, saleVenue: 'bazaar' } });
  await Promise.all([first, second]);
  assert.equal(scanner.state.status, 'done');
  assert.ok(loads.length < 8, `${loads.length} loads`);
  assert.match(store.get('scan').signature, /bazaar/);
  assert.equal(store.get('scan').tested.length, 4);
});
