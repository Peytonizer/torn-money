import assert from 'node:assert/strict';
import test from 'node:test';
import { BANK_RULES as rules } from '../js/config.js';
import { bestSwap, holdReturn, nearMiss, saleOption, yearlyIncome } from '../js/core/swap.js';

const stock = (id, requirement, price, value, shares = 0, extra = {}) => ({ id, acronym: id, requirement, price, value, shares, frequency: 7, ...extra });
const run = (stocks, capital, options = {}) => bestSwap({ stocks, capital, tci: null, baseApr: 0.49, merits: 10, bankRoom: 0, rules, saleFee: 0.001, minGain: 0.03, extraSaleGain: 0.1, ...options });

// Prices and payouts seen on 31 December 2026.
const ewm = (shares) => stock('EWM', 1e6, 291.73, 1_015_320, shares);
const prn = (shares = 0) => stock('PRN', 1e6, 641.94, 3_931_761, shares);

test('a weak block is swapped once there is enough cash to finish the trade', () => {
  assert.equal(run([ewm(1e6), prn()], 0).swap, null, 'EWM alone cannot buy PRN');
  const { swap } = run([ewm(1e6), prn()], 355e6);
  assert.deepEqual(swap.sales.map((sale) => [sale.stock.id, sale.keep]), [['EWM', 0]]);
  assert.equal(swap.plan.purchases[0].stock.id, 'PRN');
  assert.ok(Math.abs(swap.gain - (3_931_761 - 1_015_320) * (365 / 7)) < 1);
});

test('nothing is sold when the best holding is already held', () => {
  assert.equal(run([ewm(0), prn(1e6)], 0).swap, null);
  assert.equal(run([ewm(1e6), prn()], 700e6).swap, null, 'enough cash to own both');
});

test('the last of several blocks goes first', () => {
  const { swap } = run([ewm(3e6), prn()], 100e6);
  assert.equal(swap.sales[0].keep, 1);
  assert.equal(swap.sales[0].shares, 2e6);
  assert.ok(Math.abs(holdReturn(ewm(3e6), 0) - holdReturn(ewm(1e6), 0) / 2) < 1e-12);
});

test('two small blocks can be combined', () => {
  const stocks = [stock('A', 100, 1e6, 1e5, 100), stock('B', 100, 1e6, 1e5, 100), stock('C', 100, 1.9e6, 5e6)];
  assert.deepEqual(run(stocks, 0).swap.sales.map((sale) => sale.stock.id).sort(), ['A', 'B']);
});

test('marginal gains, perks and unvalued payouts are left alone', () => {
  const near = [stock('A', 100, 1e6, 1e5, 100), stock('B', 100, 0.99e6, 1.02e5)];
  assert.equal(run(near, 0).swap, null);
  const unknown = [stock('A', 100, 1e6, null, 100), stock('P', 100, 1e6, null, 100, { frequency: 0 }), stock('B', 100, 1e6, 9e6)];
  const result = run(unknown, 0);
  assert.equal(result.swap, null);
  assert.equal(result.considered, 0);
});

test('a part-earned payout counts against selling', () => {
  const costs = (progress) => saleOption(stock('A', 100, 1e6, 7e6, 100, { progress }), 0, 0.001).oneOff;
  assert.ok(Math.abs(costs(6) - costs(0) - 6e6) < 1e-6);
});

test('a large portfolio is checked quickly', () => {
  const stocks = Array.from({ length: 22 }, (_, i) => stock(`S${i}`, 1e6, 100 + i * 40, 5e5 * (1 + (i % 5)), i < 12 ? 3e6 : 0));
  const started = performance.now();
  run(stocks, 2.4e9, { bankRoom: 2e9 });
  const took = performance.now() - started;
  assert.ok(took < 1500, `${Math.round(took)} ms`);
});

test('near-ties go to the swap with fewer sales, and the other is shown', () => {
  // Invented figures: selling B and C together beats selling A by about 1%.
  const stocks = [
    stock('A', 100, 2.9e6, 959_000, 100), stock('B', 100, 1.7e6, 518_000, 100),
    stock('C', 100, 1.1e6, 422_000, 100), stock('D', 100, 6.3e6, 4_000_000),
  ];
  const { swap, runnerUp } = run(stocks, 360e6);
  assert.deepEqual(swap.sales.map((sale) => sale.stock.id), ['A']);
  assert.deepEqual(runnerUp.sales.map((sale) => sale.stock.id).sort(), ['B', 'C']);
  assert.ok(runnerUp.gain > swap.gain && runnerUp.gain < swap.gain * 1.1);
});

test('keeping the bank full never dips into the deposit, and says what a better plan is short by', () => {
  // Invented figures: 100 in cash over a 1,000 limit, and a block that costs 120 but pays well.
  const stocks = [stock('NEW', 1, 120, 2)];
  const options = { bankRoom: 1000, baseApr: 0.6, merits: 0 };
  const full = run(stocks, 1100, { ...options, fillBank: true });
  const free = run(stocks, 1100, options);
  assert.equal(full.base.deposit, 1000);
  assert.deepEqual(full.base.purchases, []);
  assert.equal(full.base.spare, 100);
  assert.equal(free.base.deposit, 980);
  const close = nearMiss({ full, free, capital: 1100, bankRoom: 1000, within: 0.1 });
  assert.equal(close.short, 20);
  assert.ok(Math.abs(close.extra - (yearlyIncome(free) - yearlyIncome(full))) < 1e-9 && close.extra > 0);
  assert.equal(nearMiss({ full, free, capital: 1100, bankRoom: 1000, within: 0.01 }), null);
  const enough = run(stocks, 1120, { ...options, fillBank: true });
  assert.deepEqual([enough.base.deposit, enough.base.purchases[0].stock.id], [1000, 'NEW'], 'the shortfall is all it takes');
  assert.equal(nearMiss({ full: enough, free: run(stocks, 1120, options), capital: 1120, bankRoom: 1000, within: 0.1 }), null);
});

test('a small balance all goes to the bank when it comes first', () => {
  const { base } = run([stock('NEW', 1, 120, 2)], 500, { bankRoom: 1000, fillBank: true });
  assert.deepEqual([base.deposit, base.purchases.length, base.spare], [500, 0, 0]);
});
