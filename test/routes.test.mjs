import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { TABS, parseRoute } from '../js/core/routes.js';

test('addresses from before the tabs still open the right page', () => {
  for (const [old, now] of [
    ['', '#/today'], ['#/today', '#/today'], ['#/nonsense', '#/today'], ['#/constructor', '#/today'],
    ['#/networth', '#/progress/networth'], ['#/stocks', '#/progress/stocks'], ['#/merits', '#/progress/merits'], ['#/battlestats', '#/progress/battlestats'],
    ['#/items', '#/sell/items'], ['#/trades', '#/sell/trades'], ['#/museum', '#/travel/museum'], ['#/travel', '#/travel/flights'],
    ['#/deals', '#/buy/bargains'], ['#/deals?item=206', '#/item/206'], ['#/prices', '#/today'],
    ['#/prices?item=206&event=museum', '#/item/206?event=museum'], ['#/flips?item=206&event=museum', '#/buy/seasonal?item=206&event=museum'],
    ['#/item/abc', '#/today'], ['#/settings', '#/settings'], ['#/buy/constructor', '#/buy/bargains'],
  ]) assert.equal(parseRoute(old).path, now, old);
});

test('every link in the app goes straight to a page that exists', () => {
  const folder = new URL('../js/ui/', import.meta.url);
  const sources = [...readdirSync(folder).map((name) => new URL(name, folder)), new URL('../js/main.js', import.meta.url), new URL('../index.html', import.meta.url)];
  let links = 0;
  for (const file of sources) {
    for (const [, quoted] of readFileSync(file, 'utf8').matchAll(/['"`](#\/[a-z][^'"`\s]*)['"`]/g)) {
      const link = quoted.replace(/\$\{[^}]*\}/g, '1');
      const [address] = link.split('?');
      const { path } = parseRoute(link);
      const tabOnly = Object.hasOwn(TABS, address.slice(2));
      assert.ok(path.split('?')[0] === address || tabOnly, `${file.pathname.split('/').at(-1)}: ${link} opens ${path}`);
      links++;
    }
  }
  assert.ok(links > 15);
});
