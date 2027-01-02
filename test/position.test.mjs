import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPosition } from '../js/data/position.js';

const catalogue = { getBankMeritId: async () => 4, getCompanies: async () => [{ id: 28, name: 'Oil Rig', specials: [{ name: 'Oil Mogul', cost: 3, rating: 5, effect: '1 hour' }] }] };
const now = () => 1000;

test('a full position is read, leaving out company and faction money', async () => {
  const replies = {
    '/user/money': { money: { wallet: 1, vault: 10, cayman_bank: 100, company: 5000, faction: { money: 9000 }, city_bank: { until: 2000, amount: 2363, profit: 363, invested_at: 500 } } },
    '/user/stocks': { stocks: [
      { id: 15, shares: 20, bonus: { progress: 3, available: false }, transactions: [{ shares: 5, price: 10 }, { shares: 15, price: 20 }] },
      { id: 16, shares: 9, bonus: { progress: 0, available: true }, transactions: [{ shares: 5, price: 10 }] },
    ] },
    '/user/job': { job: { type: 'company', type_id: 28, rating: 7 } },
    '/user/jobpoints': { jobpoints: { companies: [{ company: { id: 28 }, points: 40 }, { company: { id: 9 }, points: 900 }] } },
    '/user/merits': { merits: { upgrades: [{ id: 3, level: 9 }, { id: 4, level: 6 }] } },
  };
  const result = await loadPosition({ client: { request: async (path) => replies[path] }, catalogue, now });
  assert.deepEqual(result.position, {
    cash: 111, bankBusy: true, deposit: { principal: 2000, profit: 363, payout: 2363, until: 2000, start: 500 }, shares: { 15: 20, 16: 9 }, merits: 6, rig: { rating: 7, points: 40, cost: 3, hours: 1, limitBoost: 0 },
    holdings: { 15: { progress: 3, available: false, paid: 350 }, 16: { progress: 0, available: true, paid: null } } });
  assert.deepEqual(result.problems, []);
});

test('a key without access leaves typed values alone', async () => {
  const client = { request: async (path) => {
    if (path === '/user/merits') return { merits: { upgrades: [] } };
    throw new Error('Access level of this key is not high enough');
  } };
  const result = await loadPosition({ client, catalogue, now });
  assert.deepEqual(result.position, { merits: 0 });
  assert.equal(result.problems.length, 2);
  assert.match(result.jobProblem, /Access level/);
});
