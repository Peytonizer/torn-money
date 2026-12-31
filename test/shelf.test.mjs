import assert from 'node:assert/strict';
import test from 'node:test';
import { SHELF_SPREAD, LEAVE_DELAYS } from '../js/config.js';
import { readShelf, stockChances } from '../js/core/shelf.js';
import { chooseDeparture } from '../js/core/travel.js';
import { getShelfHabits } from '../js/data/outside.js';

const now = 1_000_000;
// Sells 50 a minute, empty for 60 minutes, and refills every 100.
const entry = { wait: 3600, interval: 6000, sellRate: 50 };
const chance = (shelf, minutes) => stockChances(shelf, [minutes], SHELF_SPREAD)[0];

test('a shelf is there now, gone once sold, and back after its wait', () => {
  const shelf = readShelf(entry, 1000, now); // gone in about 20 minutes, back at about 80
  assert.deepEqual([shelf.wait, shelf.lasts], [60, 40]);
  assert.equal(chance(shelf, 0), 1);
  assert.ok(chance(shelf, 50) < 0.1);
  assert.ok(chance(shelf, 95) > 0.7);
});

test('an empty shelf counts from when it sold out', () => {
  const shelf = readShelf({ ...entry, soldOut: now - 30 * 60 }, 0, now); // back in about 30 minutes
  assert.equal(chance(shelf, 10), 0);
  assert.ok(chance(shelf, 40) > 0.9);
});

test('an overdue shelf could refill at any moment', () => {
  const shelf = readShelf({ ...entry, soldOut: now - 200 * 60 }, 0, now);
  assert.ok(chance(shelf, 15) > 0.9);
});

test('no forecast without the facts to make one', () => {
  assert.equal(readShelf(undefined, 5, now), null);
  assert.equal(readShelf({ interval: 6000 }, 5, now), null);
  assert.equal(readShelf(entry, 0, now), null, 'empty since when?');
  assert.equal(readShelf({ wait: 3600, interval: 6000 }, 5, now), null, 'selling how fast?');
  assert.equal(readShelf({ wait: 3600, sellRate: 5 }, 500, now).lasts, 100);
});

test('the same question always gets the same answer', () => {
  const shelf = readShelf(entry, 1000, now);
  assert.deepEqual(stockChances(shelf, [30, 60, 90], SHELF_SPREAD), stockChances(shelf, [30, 60, 90], SHELF_SPREAD));
});

const good = (name, profit, chances) => ({ name, profit, cost: 100, limit: 1000, chances });
const choose = (goods, changes) => chooseDeparture({
  goods, chances: (item, minutes) => item.chances && minutes.map(item.chances), minutes: 60, delays: LEAVE_DELAYS,
  capacity: 10, cash: Infinity, tripCost: 0, minGain: 0.2, ...changes,
});

test('waits only for a clearly better chance', () => {
  const later = choose([good('Xanax', 1000, (minute) => (minute >= 60 ? 0.9 : 0.1))]);
  assert.deepEqual([later.delay, later.chance, later.chanceNow], [30, 0.9, 0.1]);
  assert.equal(later.perHour, 9000 / 1.5, 'waiting time is charged for');
  assert.equal(choose([good('Xanax', 1000, (minute) => (minute >= 60 ? 0.9 : 0.8))]).delay, 0);
  assert.equal(choose([good('Xanax', 1000, (minute) => (minute >= 200 ? 0.5 : 0.3))]).delay, 0, 'too long for too little');
});

test('a sold-out item gives way to one that is likely there', () => {
  const plan = choose([good('Xanax', 1000, () => 0.1), good('Orchid', 500, () => 0.9)]);
  assert.equal(plan.good.name, 'Orchid');
  assert.ok(Math.abs(plan.expected - (0.1 * 10_000 + 0.9 * 0.9 * 5000)) < 1e-6);
  const both = choose([good('Xanax', 1000, () => 0.8), good('Orchid', 500, () => 0.9)]);
  assert.deepEqual([both.good.name, both.backup.name], ['Xanax', 'Orchid']);
  assert.equal(choose([good('Xanax', 1000, null), good('Dud', -5, () => 1)]), null);
});

test('a broken restock feed never stops the travel page', async () => {
  assert.equal(await getShelfHabits(async () => { throw new Error('offline'); }), null);
  assert.equal(await getShelfHabits(async () => new Response('{}')), null);
});
