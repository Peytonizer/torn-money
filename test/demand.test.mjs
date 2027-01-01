import assert from 'node:assert/strict';
import test from 'node:test';
import { canGetOut, dependableOffer, soldDays } from '../js/core/demand.js';
import { getTraders } from '../js/data/outside.js';

test('days without a sale are not counted, nor are old ones', () => {
  const series = Array.from({ length: 60 }, (_, day) => ({ day, price: day % 3 ? 5 : null }));
  assert.equal(soldDays(series, 30), 20);
  assert.equal(soldDays([], 30), 0);
});

test('a way out needs three traders and the cost back', () => {
  assert.equal(dependableOffer([{ price: 90 }, { price: 900 }, { price: 95 }, { price: 80 }]), 90);
  assert.equal(dependableOffer([{ price: 90 }, { price: 95 }]), null);
  assert.deepEqual([canGetOut(90, 90), canGetOut(89, 90), canGetOut(null, 0)], [true, false, false]);
});

test('traders are sorted by price, without their names', async () => {
  const reply = async () => ({ ok: true, status: 200, json: async () => ({ traders: [{ player_id: 1, player_name: 'x', price: 5, last_trade: 9 }, { player_id: 2, price: 8, last_trade: null }, { player_id: 3, price: 0 }] }) });
  assert.deepEqual(await getTraders(1, 48, reply), [{ id: 2, price: 8, lastTrade: null }, { id: 1, price: 5, lastTrade: 9 }]);
});
