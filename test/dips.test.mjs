import assert from 'node:assert/strict';
import test from 'node:test';
import { DIP_RULES } from '../js/config.js';
import { dailyRate } from '../js/core/backtest.js';
import { dipNow, dipTrades, testDips, usualPrices } from '../js/core/dips.js';

const today = 21_000;
function random(seed) {
  let state = seed;
  return () => { state = (state * 1664525 + 1013904223) % 4294967296; return state / 4294967296; };
}
const build = (price, days = 1200) => Array.from({ length: days }, (_, i) => ({ day: today - days + i, price: Math.round(price(today - days + i)), circulation: 1e6 }));
const run = (series, fee = 0) => testDips({ series, fee, hurdleDaily: dailyRate(0.32, 90), today, ...DIP_RULES });

/** Drops 18% about once a month and recovers over a week. */
function bouncy(seed) {
  const next = random(seed);
  let gap = 0;
  return build(() => {
    if (gap === 0 && next() < 1 / 30) gap = 0.18; else gap = Math.max(0, gap - 0.025);
    return 1e5 * (1 - gap) * (0.99 + 0.02 * next());
  });
}

test('finds an item that reliably bounces back', () => {
  const result = run(bouncy(7));
  assert.ok(result, 'found');
  assert.ok(result.hold <= 14 && result.n >= 5 && result.gain > 0.05, JSON.stringify(result));
  const taxed = run(bouncy(7), 0.05);
  assert.ok(!taxed || taxed.gain < result.gain - 0.04);
});

test('rejects drops that do not recover, and flat items', () => {
  const next = random(5);
  let level = 1e6;
  const stairs = build(() => { if (next() < 1 / 30) level *= 0.85; return level * (0.99 + 0.02 * next()); });
  assert.equal(run(stairs), null);
  assert.equal(run(build(() => 100)), null);
});

test('one odd daily average is not a dip you could have bought', () => {
  const series = build((day) => (day % 40 === 0 ? 70_000 : 1e5));
  const trades = dipTrades({ series, usual: usualPrices(series, today - 1000), drop: 0.12, hold: 7, fee: 0, until: today });
  assert.equal(trades.length, 0);
});

test('random walks rarely pass', () => {
  let found = 0;
  const count = 200;
  for (let seed = 1; seed <= count; seed++) {
    const next = random(seed * 7919);
    let level = 0;
    if (run(build(() => { level += (next() + next() + next() - 1.5) * 0.08; return 1e5 * Math.exp(level); }))) found++;
  }
  console.log(`random walks passing the dip test: ${found} of ${count}`);
  assert.ok(found <= count * 0.05, `${found} of ${count}`);
});

test('spots a dip that is on now, and only while it is fresh', () => {
  const series = build((day) => (day >= today - 2 ? 80_000 : 1e5));
  const now = dipNow({ series, drop: 0.12, today });
  assert.equal(now.usual, 1e5);
  assert.equal(now.limit, 94_000);
  assert.ok(Math.abs(now.below - 0.2) < 1e-9);
  assert.equal(dipNow({ series, drop: 0.25, today }), null);
  assert.equal(dipNow({ series, drop: 0.12, today: today + 5 }), null, 'old data');
});
