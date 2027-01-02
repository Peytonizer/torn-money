import assert from 'node:assert/strict';
import test from 'node:test';
import { BANK_RULES, EDUCATION_RULES } from '../js/config.js';
import { courseKind, coursesLeft, rankCourses, timeFactor } from '../js/core/education.js';
import { bankGain, levelFor, meritsFor, spendMerits } from '../js/core/merit-spend.js';
import { floorCandidates, floorFlip } from '../js/core/resell.js';
import { bestPerHour, judgeUpgrade } from '../js/core/upgrades.js';

const shops = (price) => [{ country: 'Torn', shop: 'Pawn Shop', sell_price: price }];

test('items under a shop price are found in bazaars, and near it on the market', () => {
  const items = [
    { id: 1, marketPrice: 120, shops: shops(100) }, { id: 2, marketPrice: 120, shops: shops(100) },
    { id: 3, marketPrice: 100.5, shops: shops(100) }, { id: 4, marketPrice: 5, shops: [] },
  ];
  const found = floorCandidates({ items, lowest: new Map([[1, 90], [2, 110], [4, 1]]), near: 0.01 });
  assert.deepEqual(found.map((row) => row.item.id), [1, 3]);
});

test('a shop flip takes every listing below the shop, and part of one if cash runs out', () => {
  const listings = [{ price: 95, quantity: 10 }, { price: 80, quantity: 5 }, { price: 100, quantity: 50 }];
  const all = floorFlip({ listings, shopPrice: 100, cash: 0, minProfit: 1 });
  assert.deepEqual([all.units, all.cost, all.profit], [15, 1350, 150]);
  const some = floorFlip({ listings, shopPrice: 100, cash: 600, minProfit: 1 });
  assert.deepEqual([some.units, some.cost, some.profit], [7, 590, 110]);
  assert.equal(floorFlip({ listings, shopPrice: 100, cash: 0, minProfit: 151 }), null);
  assert.equal(floorFlip({ listings, shopPrice: 80, cash: 0, minProfit: 0 }), null, 'an equal price is no profit');
});

test('upgrades are judged on the same flying time, and shares on what they tie up', () => {
  assert.equal(bestPerHour([{ bag: [1], perHour: 5 }, { bag: [], perHour: 9 }, { bag: [1], perHour: -3 }]), 5);
  assert.equal(bestPerHour([{ bag: [1], perHour: -3 }]), 0);
  assert.deepEqual(judgeUpgrade({ before: 100, after: 150, hours: 2, cost: 1000 }), { perHour: 50, perDay: 100, payback: 10 });
  assert.equal(judgeUpgrade({ before: 100, after: 100, hours: 2, cost: 1000 }).payback, null);
  const shares = judgeUpgrade({ before: 100, after: 150, hours: 2, invested: 365_000, apr: 0.2 });
  assert.deepEqual([shares.perDay, shares.payback], [-100, null]);
});

test('merits go to the bank only after the levels the user wants', () => {
  assert.equal(meritsFor(10), 55);
  assert.equal(levelFor(27, 10), 6);
  const levels = new Map([[1, 4], [2, 10], [3, 0]]);
  const run = (goals, available) => spendMerits({ levels, goals, available, bankId: 1, most: 10 });
  const keep = run({}, 11);
  assert.deepEqual([keep.reset, keep.bank, keep.left, keep.toFull], [false, 6, 0, 34]);
  const give = run({ 2: 0 }, 11); // 11 + 10 + 55 = 76 merits for the bank
  assert.deepEqual([give.reset, give.bank, give.left, give.toFull], [true, 10, 21, 0]);
  const raise = run({ 3: 4 }, 11); // ten of the eleven go to the new upgrade
  assert.deepEqual([raise.reset, raise.bank, raise.left], [false, 4, 1]);
  assert.equal(run({ 3: 5 }, 11).short, 4);
  assert.equal(run({ 3: 5 }, 11).bank, 4, 'the bank never drops without a reset');
  const gain = bankGain({ deposit: 1e9, baseApr: 0.4, from: 4, to: 6, hasTci: false, rules: BANK_RULES });
  assert.ok(Math.abs(gain - 4e7) < 1);
});

const course = (id, days, effect, stats, before = []) => ({ id, name: `C${id}`, duration: days * 86400, rewards: { effect, working_stats: { manual_labor: stats, intelligence: null, endurance: 0 } }, prerequisites: { cost: 100, courses: before } });
const categories = [{ name: 'A', courses: [
  course(1, 7, null, 70), course(2, 14, 'Gain a 15% hunting bonus', 14, [1]), course(3, 21, 'Gain 2% productivity for your company', 0, [1, 2]), course(4, 1 / 86400, null, 9),
] }];

test('courses count every step to them once, with time savings', () => {
  const factor = timeFactor({ meritLevel: 10, ownsWsu: true, rules: EDUCATION_RULES });
  assert.ok(Math.abs(factor - 0.7) < 1e-9);
  const all = coursesLeft({ categories, complete: [], factor: 1 });
  const third = all.find((row) => row.id === 3);
  assert.deepEqual([third.path.map((step) => step.id), third.days, third.cost, third.stats], [[1, 2, 3], 42, 300, 84]);
  assert.equal(all.find((row) => row.id === 4).days, null, 'a length that is not in seconds is not guessed at');
  assert.deepEqual(coursesLeft({ categories, complete: [1], current: 2, factor: 1 }).map((row) => [row.id, row.days]), [[3, 21], [4, null]]);
  assert.deepEqual(rankCourses(all, 'stats').map((row) => row.id), [1, 2, 3]);
  assert.deepEqual(rankCourses(all, 'money').map((row) => row.id), [2]);
});

test('courses are sorted by what Torn says they do', () => {
  for (const [effect, kind] of [
    [null, 'stats'], ['Unlock the museum, sets of artifacts and other collectibles can be exchanged here for points', 'money'],
    ['Gain 2% productivity for your company', 'company'], ['Gain a 1% passive bonus to speed', 'battle'], ['Gain a further 1% boost in all gym gains', 'battle'],
    ['Gain a 5% discount when buying properties from the estate agents', 'money'], ['Ability to withdraw and deliver blood', 'other'],
  ]) assert.equal(courseKind(effect), kind, String(effect));
});
