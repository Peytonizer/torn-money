import assert from 'node:assert/strict';
import test from 'node:test';
import { createTornClient } from '../js/api/torn.js';
import { createHistory } from '../js/data/history.js';

const reply = (body) => ({ json: async () => body });

function fakeClock() {
  const clock = { time: 1_000_000, now: () => clock.time, sleep: async (ms) => { clock.time += ms; } };
  return clock;
}
function memoryDb() {
  const data = new Map();
  return { get: async (s, k) => structuredClone(data.get(`${s}/${k}`)), set: async (s, k, v) => { data.set(`${s}/${k}`, structuredClone(v)); } };
}

test('the key travels in a header, never the URL', async () => {
  let seen;
  const client = createTornClient({ ...fakeClock(), fetch: async (url, options) => { seen = { url, options }; return reply({}); } });
  client.setKey('SECRET');
  await client.request('/torn/items', { a: 1 });
  assert.equal(seen.options.headers.Authorization, 'ApiKey SECRET');
  assert.ok(!seen.url.includes('SECRET'));
});

test('no more than 80 requests go out in any minute', async () => {
  const clock = fakeClock();
  const times = [];
  const client = createTornClient({ ...clock, fetch: async () => { times.push(clock.time); return reply({}); } });
  client.setKey('k');
  await Promise.all(Array.from({ length: 170 }, () => client.request('/x')));
  assert.equal(times.length, 170);
  for (let i = 80; i < times.length; i++) assert.ok(times[i] - times[i - 80] >= 60_000);
});

test('a bad key is sent once and then never again', async () => {
  let calls = 0;
  const client = createTornClient({ ...fakeClock(), fetch: async () => { calls++; return reply({ error: { code: 2, error: 'Incorrect key' } }); } });
  client.setKey('bad');
  await assert.rejects(client.request('/x'), { code: 2 });
  await assert.rejects(client.request('/x'), { code: 2 });
  assert.equal(calls, 1);
});

test('a rate-limit error waits and retries once', async () => {
  let calls = 0;
  const client = createTornClient({ ...fakeClock(), fetch: async () => reply(++calls === 1 ? { error: { code: 5, error: 'Too many requests' } } : { ok: 1 }) });
  client.setKey('k');
  assert.deepEqual(await client.request('/x'), { ok: 1 });
});

test('history is paged in full, cached, then topped up', async () => {
  let nowSeconds = 86400 * 5000 + 10;
  const calls = [];
  const client = {
    async request(path, params) {
      calls.push(params);
      const rows = [];
      for (let day = Math.floor(nowSeconds / 86400) - 1; day >= 2500; day--) {
        const timestamp = day * 86400;
        if (timestamp <= params.to && timestamp >= (params.from ?? 0)) rows.push({ timestamp, price: day % 9 ? day : null, circulation: 1 });
      }
      return { itemhistory: rows.slice(0, params.limit) };
    },
  };
  const getHistory = createHistory({ client, db: memoryDb(), now: () => nowSeconds });
  const [rows, same] = await Promise.all([getHistory(1), getHistory(1)]);
  assert.equal(rows, same, 'parallel callers share one download');
  assert.equal(rows.length, 2500);
  assert.ok(rows.every((row, i) => i === 0 || row.day === rows[i - 1].day + 1));
  assert.equal(calls.length, 3);
  await getHistory(1);
  assert.equal(calls.length, 3, 'fresh cache is not refetched');
  nowSeconds += 86400 * 2;
  assert.equal((await getHistory(1)).length, 2502);
  assert.equal(calls.length, 4);
  assert.ok(calls[3].from > 86400 * 4990);
});

test('background requests leave room for the user', async () => {
  const clock = fakeClock();
  let sent = 0;
  const client = createTornClient({ ...clock, fetch: async () => { sent++; return reply({}); } });
  client.setKey('k');
  const start = clock.time;
  for (let i = 0; i < 60; i++) await client.requestInBackground('/x');
  assert.equal(clock.time, start);
  await client.request('/click');
  assert.equal(clock.time, start, 'a click is not held up');
  await client.requestInBackground('/x');
  assert.ok(clock.time - start >= 59_000);
  assert.equal(sent, 62);
});
