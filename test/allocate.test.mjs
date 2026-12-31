import assert from 'node:assert/strict';
import test from 'node:test';
import { BANK_RULES as rules } from '../js/config.js';
import {
  allocate, bankApr, bestPlan, blockOption, blocksOwned, nextMerit, parsePayout, payoutValue, sharesForBlocks,
} from '../js/core/allocate.js';

const stock = (id, requirement, price, value, shares = 0, frequency = 31) => ({ id, requirement, price, value, shares, frequency });
const near = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} vs ${expected}`);

test('each block costs double the last and pays the same', () => {
  assert.deepEqual([1, 2, 3].map((n) => sharesForBlocks(100, n)), [100, 300, 700]);
  assert.deepEqual([0, 99, 100, 299, 300, 700].map((n) => blocksOwned(100, n)), [0, 0, 1, 1, 2, 3]);
  const one = blockOption(stock('A', 100, 10, 50), 1);
  const second = blockOption(stock('A', 100, 10, 50, 100), 2);
  near(second.rate, one.rate / 2);
  assert.equal(blockOption(stock('A', 100, 10, 50, 60), 1).cost, 400, 'part-owned blocks cost less');
});

test('payout text is read, and unknown text is not guessed', () => {
  assert.deepEqual(parsePayout('$50,000,000'), { type: 'cash', quantity: 50000000 });
  assert.deepEqual(parsePayout('100 points'), { type: 'points', quantity: 100 });
  assert.deepEqual(parsePayout('1x Drug Pack'), { type: 'item', quantity: 1, name: 'Drug Pack' });
  assert.deepEqual(parsePayout("1x Lawyer's Business Card"), { type: 'item', quantity: 1, name: "Lawyer's Business Card" });
  for (const text of ['100 energy', '10% Bank Interest Bonus', 'Private jet access']) assert.equal(parsePayout(text).type, 'unknown');
  const prices = { itemPrices: new Map([['drug pack', 1000]]), pointPrice: 30, fee: 0.05 };
  assert.equal(payoutValue(parsePayout('1x Drug Pack'), prices), 950);
  assert.equal(payoutValue(parsePayout('100 points'), prices), 3000);
  assert.equal(payoutValue(parsePayout('1x Random Property'), prices), null);
  assert.equal(payoutValue(parsePayout('100 energy'), { ...prices, override: 7 }), 7);
});

test('the bank formula matches published figures', () => {
  near(bankApr(0.49, 10, false, rules), 0.735);
  near(bankApr(0.49, 10, true, rules), 0.8085);
  near(nextMerit({ deposit: 2e9, baseApr: 0.49, merits: 9, hasTci: false, rules }).gain, 49e6);
  assert.equal(nextMerit({ deposit: 2e9, baseApr: 0.49, merits: 10, hasTci: false, rules }), null);
});

test('plans match brute force', () => {
  let state = 7;
  const next = () => { state = (state * 1664525 + 1013904223) % 4294967296; return state / 4294967296; };
  for (let round = 0; round < 40; round++) {
    const stocks = Array.from({ length: 4 }, (_, i) => stock(i, 1 + Math.floor(next() * 40), 1, 1 + next() * 5, Math.floor(next() * 50)));
    const capital = 50 + Math.floor(next() * 250);
    const bankRoom = Math.floor(next() * 150);
    const apr = next() * 0.8;
    let best = 0;
    (function search(i, left, income) {
      if (i === stocks.length) { best = Math.max(best, income + Math.min(left, bankRoom) * apr); return; }
      const owned = blocksOwned(stocks[i].requirement, stocks[i].shares);
      search(i + 1, left, income);
      for (let target = owned + 1; ; target++) {
        const option = blockOption(stocks[i], target);
        if (option.cost > left) break;
        search(i + 1, left - option.cost, income + option.income);
      }
    }(0, capital, 0));
    const plan = allocate({ capital, stocks, apr, bankRoom });
    near(plan.income, best);
    near(plan.purchases.reduce((sum, item) => sum + item.cost, 0) + plan.deposit + plan.spare, capital);
    assert.ok(plan.spare >= 0);
  }
});

test('TCI is bought only when the better bank rate pays for it', () => {
  const tci = stock('TCI', 1_500_000, 1133, 0);
  const base = { stocks: [], tci, baseApr: 0.49, merits: 10, bankRoom: 2e9, rules };
  assert.equal(bestPlan({ ...base, capital: 2e9 }).buysTci, false, 'it would eat the deposit');
  const rich = bestPlan({ ...base, capital: 4e9 });
  assert.equal(rich.buysTci, true, 'cash beyond the bank limit has nothing better to do here');
  near(rich.income, 2e9 * 0.8085);
  const owned = bestPlan({ ...base, capital: 1e9, tci: { ...tci, shares: 1_500_000 } });
  near(owned.income, 1e9 * 0.8085);
});

test('realistic sizes solve quickly, and no cash gives an empty plan', () => {
  const stocks = Array.from({ length: 35 }, (_, i) => stock(i, 1e5 * (i + 1), 100 + i * 20, 1e6 * (i + 1)));
  const started = performance.now();
  const plan = allocate({ capital: 60e9, stocks, apr: 0.7, bankRoom: 2e9 });
  assert.ok(performance.now() - started < 1000);
  assert.ok(plan.purchases.length > 5 && plan.spare >= 0);
  assert.deepEqual(allocate({ capital: 0, stocks, apr: 0.7, bankRoom: 2e9 }).purchases, []);
});
