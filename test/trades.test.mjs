import assert from 'node:assert/strict';
import test from 'node:test';
import { judgeListing } from '../js/core/bazaar.js';
import { orderMoves } from '../js/core/plan.js';
import { itemRecords, recordSale, saleProfit, undoSale } from '../js/core/trades.js';

const start = { trades: [{ id: 'a', itemId: 1, units: 10, paid: 100, sellDay: 5, boughtAt: 0, listedAt: 3600 }], sales: [] };

test('part sales split a trade, and undo puts it back exactly', () => {
  const one = recordSale(start, 'a', { id: 's1', units: 4, price: 150, fee: 0.05, at: 7200 });
  assert.equal(one.trades[0].units, 6);
  assert.ok(Math.abs(saleProfit(one.sales[0]) - 4 * 42.5) < 1e-9);
  const two = recordSale(one, 'a', { id: 's2', units: 99, price: 150, fee: 0, at: 18000 });
  assert.deepEqual([two.trades.length, two.sales[1].units], [0, 6]);
  const back = undoSale(undoSale(two, 's2'), 's1');
  assert.deepEqual(back, { trades: [{ itemId: 1, paid: 100, sellDay: 5, boughtAt: 0, listedAt: 3600, id: 'a', units: 10 }], sales: [] });
  assert.equal(recordSale(start, 'missing', { units: 1 }).sales.length, 0);
});

test('selling speed only counts sales with a known listing time', () => {
  const sale = (listedAt, soldAt) => ({ itemId: 1, units: 1, price: 2, paid: 1, fee: 0, listedAt, soldAt });
  const record = itemRecords([sale(3600, 7200), sale(3600, 14400), sale(null, 999999)]).get(1);
  assert.deepEqual([record.n, record.timed, record.hours, record.profit], [3, 2, 2, 3]);
  assert.equal(itemRecords([sale(null, 5)]).get(1).hours, null);
});

test('the plan spends cash once, and puts what it cannot fund last', () => {
  const moves = [
    { name: 'dip', when: 'wait', profit: 900, cost: 10 }, { name: 'big', when: 'today', profit: 500, cost: 80 },
    { name: 'small', when: 'today', profit: 50, cost: 60 }, { name: 'reprice', when: 'free' },
  ];
  const plan = orderMoves(moves, 100);
  assert.deepEqual(plan.map((move) => [move.name, move.short]), [['reprice', 0], ['big', 0], ['dip', 0], ['small', 40]]);
  assert.ok(orderMoves(moves, 0).every((move) => move.short === 0));
});

test('own listings are only changed for a real gap', () => {
  const judge = (price, suggested = 1000, average = 1000) => judgeListing({ price, suggested, average, undercutBy: 0.005, raiseBy: 0.03 });
  assert.deepEqual(judge(1100), { verdict: 'undercut', price: 1000 });
  assert.equal(judge(1004).verdict, 'fine');
  assert.deepEqual(judge(900), { verdict: 'cheap', price: 1000 });
  assert.equal(judge(990, 2000, 1000).verdict, 'fine', 'never told to ask more than the average');
});
