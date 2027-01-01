import { ITEM_CHECKS, SALE_FEES, SELL_RULES, UNEVEN_TYPES } from '../config.js';
import { schedule } from '../core/flips.js';
import { judge } from '../core/sell.js';
import { toDay } from '../core/series.js';
import { db } from '../data/db.js';
import { loadInventory } from '../data/inventory.js';
import { loadKey, loadSettings } from '../data/settings.js';
import { date, fill, h, money, number, percent, shortMoney, table } from './dom.js';
import { bazaarPanel } from './bazaar-panel.js';
import { venuePrompt } from './venue.js';

const REUSE_MS = 15 * 60_000; // Torn only refreshes an inventory this often
let recent = null; // {key, at, stock}, kept so moving between pages does not ask again

function explain(row) {
  const { judged } = row;
  const past = `${judged.fell} of ${judged.n} times`;
  return {
    planned: () => `Hold until about ${date(row.holdUntil)}: ${row.held ? 'you bought it to flip' : `it usually rises around ${row.season}`}`,
    due: () => 'Your flip is due',
    high: () => `Dearer than usual. After past rises like this, it was cheaper two weeks later ${past}`,
    recovers: () => 'Cheaper than usual, and it has usually recovered',
    low: () => 'Cheaper than usual, but past dips have not reliably recovered',
    rising: () => `Dearer than usual, but past rises often lasted: it was cheaper two weeks later only ${past}`,
    untested: () => 'Dearer than usual, but there are too few past rises to judge',
    usual: () => 'Around its usual price',
    unknown: () => 'Not enough recent sales to judge',
  }[judged.reason]();
}

export async function itemsPage(page, { items, events, client, getHistory, scanner, reload, isCurrent }) {
  const today = toDay(Date.now() / 1000);
  const settings = loadSettings();
  const { fee } = SALE_FEES[settings.saleVenue];
  const status = h('p', { className: 'status', role: 'status' }, 'Loading your items…');
  const output = h('div');
  page.append(h('h1', {}, 'My items'),
    h('p', { className: 'muted' }, 'What you own, and whether now is a good time to sell it. Keep whatever you plan to use.'),
    venuePrompt(reload) ?? '', bazaarPanel({ items, isCurrent }), status, output);

  let stock;
  let findings = scanner.state;
  try {
    if (!recent || recent.key !== loadKey() || Date.now() - recent.at > REUSE_MS) {
      recent = { key: loadKey(), at: Date.now(), stock: await loadInventory(client, (done, total) => { status.textContent = `Loading your items: ${done} of ${total} categories.`; }) };
      if (recent.stock.failed.length) recent.at = 0; // ask again next time
    }
    ({ stock } = recent);
    // The checks only start on Today, so opened first, this page reads what the last ones saved.
    if (findings.status === 'idle') findings = { records: [], dips: [], ...await db.get('cache', 'scan') };
  } catch (error) {
    recent = null;
    if (!isCurrent()) return;
    status.className = 'status bad';
    status.textContent = `${error.message} A custom key needs the user selections inventory and display for this page.`;
    return;
  }
  if (!isCurrent()) return;

  const inSeason = new Map(schedule(findings.records, events, today).now.map((entry) => [entry.itemId, entry]));
  const flips = new Map(settings.trades.map((trade) => [trade.itemId, trade]));
  const dips = new Map(findings.dips.map((dip) => [dip.itemId, dip]));
  const rows = items.filter((item) => stock.owned.has(item.id)).map((item) => {
    const { units, displayed } = stock.owned.get(item.id);
    const flip = flips.get(item.id);
    const season = inSeason.get(item.id);
    return {
      item, units, displayed, worth: units * item.marketPrice * (1 - fee), judged: null,
      held: Boolean(flip), season: season?.event.name, holdUntil: flip?.sellDay ?? season?.sellDay ?? null,
    };
  }).sort((a, b) => b.worth - a.worth);
  const even = rows.filter((row) => !UNEVEN_TYPES.includes(row.item.type) && row.item.marketPrice > 0);
  const checking = even.slice(0, ITEM_CHECKS);
  const rest = rows.filter((row) => !checking.includes(row));
  const total = even.reduce((sum, row) => sum + row.worth, 0);
  const units = (row) => `${number(row.units)}${row.displayed ? ` (${number(row.displayed)} on display)` : ''}`;

  function group(title, verdict, empty) {
    const found = checking.filter((row) => row.judged?.verdict === verdict);
    return h('section', { className: 'panel' }, h('h2', {}, title),
      found.length ? table([
        { label: 'Item', cell: (row) => h('a', { href: `#/prices?item=${row.item.id}` }, row.item.name) },
        { label: 'You have', num: true, cell: units },
        { label: 'Worth, after fees', num: true, cell: (row) => shortMoney(row.worth) },
        { label: 'Price now', num: true, cell: (row) => money(row.judged.price ?? row.item.marketPrice) },
        { label: 'Against usual', num: true, cell: (row) => (row.judged.change === undefined ? 'Not checked' : percent(row.judged.change)) },
        ...(verdict === 'sell' ? [{ label: 'Sell for at least', num: true, cell: (row) => (row.judged.floor ? money(row.judged.floor) : 'Your choice') }] : []),
        { label: 'Why', cell: (row) => explain(row) },
        ...(verdict === 'hold' ? [] : [{ label: '', cell: (row) => h('a', { className: 'button', href: `#/deals?item=${row.item.id}` }, 'Where to sell') }]),
      ], found, undefined, { cards: true }) : h('p', { className: 'muted' }, empty));
  }

  function draw(done) {
    const busy = done < checking.length;
    status.textContent = busy ? `Checking prices: ${done} of ${checking.length} items.` : '';
    fill(output,
      stock.failed.length > 0 && h('p', { className: 'warn' }, `Some of your items could not be loaded: ${stock.failed.join(', ')}. ${stock.problems.join(' ')}`),
      rows.length === 0 ? h('p', {}, 'Torn lists nothing you could sell.') : [
        h('p', {}, h('strong', {}, `About ${shortMoney(total)} `), `if you sold it all at average prices, after any fee. Weapons and armour are left out of that, because theirs depends on each one’s stats.`),
        group('Good to sell now', 'sell', busy ? 'Nothing yet.' : 'Nothing is unusually dear today. That is normal, so look again in a few days.'),
        group('Better to hold', 'hold', busy ? 'Nothing yet.' : 'Nothing to hold for.'),
        group('No strong reason either way', 'neutral', busy ? 'Nothing yet.' : 'Nothing here.'),
        rest.length > 0 && h('section', { className: 'panel' }, h('h2', {}, 'Everything else'),
          h('p', { className: 'muted small' }, `Only your ${ITEM_CHECKS} most valuable kinds of item are checked. These are the rest, plus weapons and armour, which average prices cannot judge.`),
          h('details', {}, h('summary', {}, `Show ${number(rest.length)} more`),
            table([
              { label: 'Item', cell: (row) => row.item.name },
              { label: 'You have', num: true, cell: units },
              { label: 'Worth, after fees', num: true, cell: (row) => (UNEVEN_TYPES.includes(row.item.type) ? 'Varies' : row.item.marketPrice ? shortMoney(row.worth) : 'Unknown') },
            ], rest))),
        h('p', { className: 'muted small' }, 'Prices are daily averages, so check Torn before listing. Selling a lot at once can push the price down. Plushies, flowers and artefacts can be worth more as a set: see ', h('a', { href: '#/museum' }, 'Museum'), '. Items already in your bazaar or on the item market are not included.'),
      ]);
  }

  draw(0);
  for (const [i, row] of checking.entries()) {
    const series = await getHistory(row.item.id).catch(() => []);
    if (!isCurrent()) return;
    row.judged = judge({ series, today, rules: SELL_RULES, holdUntil: row.holdUntil, dip: dips.get(row.item.id) });
    // Redrawing each time would shut anything the user has opened, and flicker.
    if (i % 5 === 4 || i === checking.length - 1) draw(i + 1);
  }
}
