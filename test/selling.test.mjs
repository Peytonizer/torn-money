import assert from 'node:assert/strict';
import test from 'node:test';
import { getListPrice } from '../js/data/selling.js';

const client = (prices) => ({ request: async () => ({ itemmarket: { listings: prices.map((price) => ({ price, amount: 60 })) } }) });

test('the listing price undercuts the competition where the user sells', async () => {
  const getBazaar = async () => [{ price: 700, quantity: 2 }, { price: 900, quantity: 50 }];
  const item = { id: 1, marketPrice: 1000, circulation: 50_000 };
  // Two odd cheap ones are looked past, so the rival is the 900.
  assert.deepEqual(await getListPrice({ client: client([1100, 950]), item, saleVenue: 'bazaar', getBazaar }), { price: 899, keep: 899, odd: [{ price: 700, quantity: 2 }], average: 1000, listed: true });
  const market = await getListPrice({ client: client([1100, 950]), item, saleVenue: 'market', getBazaar: () => assert.fail('not needed') });
  assert.equal(market.price, 949);
  assert.ok(Math.abs(market.keep - 949 * 0.95) < 1e-9);
});

test('with nobody selling, the average is used and said to be', async () => {
  const quote = await getListPrice({ client: client([]), item: { id: 2, marketPrice: 1000 }, saleVenue: 'market' });
  assert.deepEqual([quote.price, quote.listed], [1000, false]);
});

test('a repeat within ten minutes is not asked again', async () => {
  await getListPrice({ client: { request: () => assert.fail('asked again') }, item: { id: 2, marketPrice: 1000 }, saleVenue: 'market' });
});
