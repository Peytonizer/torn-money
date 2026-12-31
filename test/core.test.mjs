import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { backtest, dailyRate, hurdleReturn, nextTrade, rateConfidence, trade } from '../js/core/backtest.js';
import { applyCalendar, eventWindow } from '../js/core/events.js';
import { maxUnits } from '../js/core/liquidity.js';
import { dayFromDate, isoDay, median, priceAt } from '../js/core/series.js';

const { events } = JSON.parse(readFileSync(new URL('../data/events.json', import.meta.url)));
const byId = (id) => events.find((event) => event.id === id);
const years = [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
const today = dayFromDate(2026, 12, 31);
const hurdleDaily = dailyRate(0.3, 90);

function build(priceOn) {
  const series = [];
  for (let day = dayFromDate(2016, 1, 1); day <= today; day++) {
    series.push({ day, price: priceOn(day), circulation: 1000 });
  }
  return series;
}
// Small deterministic generator, so a failure can be reproduced.
function random(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}
const run = (series, event = byId('christmas')) => backtest({ series, event, years, fee: 0.05, hurdleDaily, today });

test('priceAt averages traded days and never invents a price', () => {
  const series = [{ day: 1, price: 10 }, { day: 2, price: null }, { day: 3, price: 20 }, { day: 9, price: 5 }];
  assert.equal(priceAt(series, 2), 15);
  assert.equal(priceAt(series, 6), null);
  assert.equal(median([3, 1, 2, 10]), 2.5);
});

test('event rules reproduce the published 2026 calendar', () => {
  const expected = {
    valentines: ['2026-02-14', '2026-02-14'], 'st-patricks': ['2026-03-17', '2026-03-17'],
    easter: ['2026-04-02', '2026-04-08'], 420: ['2026-04-20', '2026-04-20'],
    museum: ['2026-05-18', '2026-05-18'], beer: ['2026-08-07', '2026-08-07'],
    'trick-or-treat': ['2026-10-25', '2026-11-01'], 'black-friday': ['2026-11-27', '2026-11-27'],
    christmas: ['2026-12-19', '2026-12-31'],
  };
  for (const [id, dates] of Object.entries(expected)) {
    const { startDay, endDay } = eventWindow(byId(id), 2026);
    assert.deepEqual([isoDay(startDay), isoDay(endDay)], dates, id);
  }
  assert.equal(isoDay(eventWindow(byId('easter'), 2027).startDay + 3), '2027-03-28');
});

test('the live calendar overrides only its own year', () => {
  const seconds = (day) => day * 86400;
  const start = dayFromDate(2027, 12, 20);
  const [christmas] = applyCalendar([byId('christmas')], [
    { title: 'Christmas town', start: seconds(start), end: seconds(start + 10) },
  ]);
  assert.deepEqual(eventWindow(christmas, 2027), { startDay: start, endDay: start + 9 });
  assert.equal(isoDay(eventWindow(christmas, 2026).startDay), '2026-12-19');
});

test('fees and the hurdle are applied', () => {
  const series = build((day) => (day < today - 100 ? 100 : 200));
  assert.ok(Math.abs(trade(series, today - 200, today - 50, 0.05).netReturn - 0.9) < 1e-9);
  assert.ok(Math.abs(hurdleReturn(dailyRate(0.73, 90), 90) - (0.73 * 90) / 365) < 1e-9);
});

test('a planted post-Christmas recovery is found', () => {
  const noise = random(1);
  const result = run(build((day) => {
    const date = new Date(day * 86400000);
    const glut = (date.getUTCMonth() === 11 && date.getUTCDate() >= 15) || (date.getUTCMonth() === 0 && date.getUTCDate() <= 10);
    return Math.round((glut ? 600 : 1000) * (0.97 + 0.06 * noise()));
  }));
  assert.equal(result.confidence, 'strong');
  assert.ok(result.medianExcess > 0.3);
  assert.ok(result.suggested.buyOffset >= -7 && result.suggested.buyOffset <= 28);
});

test('an item that just rises is not called seasonal', () => {
  const noise = random(2);
  const start = dayFromDate(2016, 1, 1);
  const result = run(build((day) => Math.round(1e6 * 1.0025 ** (day - start) * (0.98 + 0.04 * noise()))));
  assert.ok(result.medianExcess > 0, 'it does beat the hurdle');
  assert.ok(!['strong'].includes(result.confidence), `got ${result.confidence}, placebo ${result.placeboPct}`);
});

test('pure noise is rarely rated', () => {
  let strong = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const next = random(seed * 7919);
    let level = 0;
    // A mean-reverting walk, so noise has the runs and slumps real prices have.
    const series = build(() => { level = level * 0.98 + (next() - 0.5) * 0.1; return Math.round(1e5 * Math.exp(level)); });
    if (run(series).confidence === 'strong') strong++;
  }
  assert.ok(strong <= 2, `${strong} of 40 noise series rated strong`);
});

test('unfinished and missing years are excluded', () => {
  const event = byId('christmas');
  const series = build(() => 100);
  const result = backtest({ series, event, years: [2024, 2025, 2026], fee: 0, hurdleDaily, today });
  assert.ok(result.perYear.every((item) => item.sellDay <= today));
  assert.equal(run(build((day) => (day < dayFromDate(2024, 6, 1) ? null : 100))).status, 'insufficient');
});

test('nextTrade keeps a buy window that is open now', () => {
  const next = nextTrade(byId('christmas'), { buyOffset: 10, sellOffset: 80 }, dayFromDate(2027, 1, 2));
  assert.equal(isoDay(next.buyDay), '2026-12-29');
  const later = nextTrade(byId('christmas'), { buyOffset: 10, sellOffset: 80 }, dayFromDate(2027, 1, 20));
  assert.equal(isoDay(later.buyDay), '2027-12-29');
});

test('confidence needs a positive edge, and size is capped', () => {
  assert.equal(rateConfidence({ n: 9, hitRate: 1, placeboPct: 1, medianExcess: -0.01 }), 'none');
  assert.equal(maxUnits(50_000, 0.001), 50);
  assert.equal(maxUnits(null, 0.001), 0);
});
