import assert from 'node:assert/strict';
import test from 'node:test';
import { awardCost, awardStat, daysToGo } from '../js/core/award-effort.js';

test('award wording maps to Torn stat names', () => {
  const pairs = {
    'Win 5,000 attacks': 'attackswon', 'Travel to the United Kingdom 50 times': 'uktravel', 'Travel 1,000 times': 'traveltimes',
    'Use 50 Xanax': 'xantaken', 'Use 2,500 Hollow Point rounds': 'hollowammoused', 'Use 1,000 rounds of special ammunition': 'specialammoused',
    'Achieve 100 finishing hits with fists or kick': 'h2hhits', 'Achieve 100 finishing hits with piercing weapons': 'piercinghits',
    'Achieve 100 finishing hits with SMGs': 'smghits', 'Achieve a skill level of 100 in Card Skimming': 'cardskimmingskill',
    'Achieve a skill level of 100 in Arson': 'arsonskill', 'Gain 1,000,000 defense': 'defense', 'Attain 100,000 endurance': 'endurance',
    'Use 100 job points': 'jobpointsused', 'Use 5,000 medical items': 'medicalitemsused',
    'Win 250 races with a single car': null, 'Achieve 1,000 attacks and 1,000 defends': null, 'Be mugged for exactly $1': null, 'Use 100 widgets': null,
  };
  for (const [description, stat] of Object.entries(pairs)) assert.equal(awardStat(description), stat, description);
});

test('pace needs recent progress and a stat that agrees with the award', () => {
  const progress = { current: 80, target: 100 };
  assert.equal(daysToGo({ progress, before: 20, recent: 80, days: 60 }), 20);
  assert.equal(daysToGo({ progress, before: 80, recent: 80, days: 60 }), null);
  assert.equal(daysToGo({ progress, before: 200, recent: 900, days: 60 }), null, 'a different stat is refused');
  assert.equal(daysToGo({ progress, before: null, recent: 80, days: 60 }), null);
  assert.equal(daysToGo({ progress: { current: 10, target: 31 }, before: 4 * 86400, recent: 10 * 86400, days: 60 }), 210, 'seconds are read as days');
});

test('only awards that can be bought have a cost', () => {
  const items = [{ name: 'Beer', type: 'Alcohol', marketPrice: 900 }, { name: 'Gin', type: 'Alcohol', marketPrice: 2000 }, { name: 'Xanax', type: 'Drug', marketPrice: 800_000 }, { name: 'Junk', type: 'Other', marketPrice: 5 }, { name: 'None', type: 'Alcohol', marketPrice: 0 }];
  const cost = (description, current, target, pointPrice = 40_000) => awardCost({ description, progress: target ? { current, target } : null }, { items, pointPrice, refillPoints: 25 })?.cost ?? null;
  assert.equal(cost('Donate a total of $1,000,000 to the church', 100_000, 1_000_000), 900_000);
  assert.equal(cost('Drink 500 bottles of alcohol', 400, 500), 90_000);
  assert.equal(cost('Use 50 Xanax', 49, 50), 800_000);
  assert.equal(cost('Trash 5,000 items', 0, 5000), 25_000);
  assert.equal(cost('Refill your energy bar 250 times', 249, 250), 1_000_000);
  assert.equal(cost('Refill your energy bar 250 times', 249, 250, null), null);
  assert.equal(cost('Win 5 attacks', 0, 5), null);
  assert.equal(cost('Use 50 Xanax'), null, 'unknown progress is not guessed');
});
