import assert from 'node:assert/strict';
import test from 'node:test';
import { earlyFinish, pointWorth, rigPerks } from '../js/core/oilrig.js';

const companies = [
  { id: 28, name: 'Oil Rig', specials: [
    { name: 'Oil Mogul', cost: 3, rating: 5, effect: 'Reduce bank investment time by 1 hour' },
    { name: 'Fat Cat', cost: 0, rating: 10, effect: '50% investment banking limit' },
  ] },
  { id: 9, name: 'Farm', specials: [] },
];
const job = (rating, type_id = 28) => ({ type: 'company', type_id, rating });
const HOUR = 3600;
const noon = Date.UTC(2026, 11, 31, 12) / 1000;

test('perks depend on the star rating and the company type', () => {
  assert.deepEqual(rigPerks(job(10), companies, 60), { rating: 10, points: 60, cost: 3, hours: 1, limitBoost: 0.5 });
  assert.equal(rigPerks(job(9), companies, 60).limitBoost, 0);
  assert.equal(rigPerks(job(4), companies, 60).cost, null);
  assert.equal(rigPerks(job(10, 9), companies, 60), null);
  assert.equal(rigPerks({ type: 'job', name: 'Army' }, companies, 60), null);
  assert.equal(rigPerks(null, companies, 0), null);
});

test('points are spent in whole uses, then daily at 18:00', () => {
  const rig = rigPerks(job(10), companies, 61);
  // 61 points: 20 hours off, 1 point over. 11 points at 18:00: 3 more hours, and so on.
  const result = earlyFinish({ now: noon, until: noon + 48 * HOUR, rig });
  assert.equal(result.usesNow, 20);
  assert.equal(result.pointsNow, 60);
  assert.equal(result.endIfSpentNow, noon + 28 * HOUR);
  assert.equal(result.end, noon + 25 * HOUR, 'the next points arrive after it has ended');
});

test('a long deposit ends about 14% sooner in rate terms at 10 stars', () => {
  const rig = rigPerks(job(10), companies, 0);
  const { end } = earlyFinish({ now: noon, until: noon + 90 * 24 * HOUR, rig });
  const days = (end - noon) / (24 * HOUR);
  assert.ok(Math.abs(days - 90 / (1 + 10 / 72)) < 0.5, `${days} days`);
});

test('spare points never push the end before now, and are not wasted', () => {
  const rig = rigPerks(job(10), companies, 900);
  const result = earlyFinish({ now: noon, until: noon + 5.5 * HOUR, rig });
  assert.equal(result.end, noon);
  assert.equal(result.pointsNow, 18);
  assert.equal(earlyFinish({ now: noon, until: noon - 1, rig }), null);
  assert.equal(earlyFinish({ now: noon, until: noon + HOUR, rig: rigPerks(job(4), companies, 9) }), null);
});

test('a point is worth the interest it brings forward', () => {
  assert.ok(Math.abs(pointWorth(2e9, 0.7353, rigPerks(job(7), companies, 0)) - 55959) < 5);
});

test('saving points and spending them at the end finishes no later than spending daily', () => {
  const rig = rigPerks(job(7), companies, 50);
  const until = noon + 90 * 24 * HOUR;
  const { end } = earlyFinish({ now: noon, until, rig });
  const awards = Math.floor((end - (noon + 6 * HOUR)) / (24 * HOUR)) + 1; // the first is at 18:00
  const saved = { ...rig, points: rig.points + awards * rig.rating };
  assert.ok(earlyFinish({ now: end, until, rig: saved }).endIfSpentNow <= end + HOUR);
});
