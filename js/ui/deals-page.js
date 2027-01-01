import { SALE_FEES, SOLD_WINDOW } from '../config.js';
import { soldDays } from '../core/demand.js';
import { openingValue } from '../core/deals.js';
import { getBuyers, getVenues } from '../data/selling.js';
import { loadSettings } from '../data/settings.js';
import { resalePanel, shopPanel } from './sell-today.js';
import { venueSelect } from './venue.js';
import { fill, h, itemPicker, money, passedOver, percent, table } from './dom.js';

export async function loadContainers(items, fee) {
  const { containers } = await (await fetch('data/containers.json')).json();
  const prices = new Map(items.map((item) => [item.name, item.marketPrice]));
  return containers.map((container) => openingValue({ container, prices, fee })).filter(Boolean).sort((a, b) => b.rate - a.rate);
}

export async function dealsPage(page, { items, client, catalogue, getHistory, params, reload, isCurrent }) {
  const settings = loadSettings();
  const usesBazaar = settings.saleVenue === 'bazaar';
  const fee = settings.saleVenue === 'anonymous' ? SALE_FEES.anonymous.fee : SALE_FEES.market.fee;
  let busy = false;
  const boxes = h('section', { className: 'panel' }, h('h2', {}, 'Boxes and packs'));
  const answer = h('div', { role: 'status' });
  const exits = h('div');
  const linked = items.find((item) => String(item.id) === params.get('item'));
  const sellPanel = h('section', { className: 'panel' }, h('h2', {}, 'Where should I sell?'),
    h('p', {}, 'Bazaars have no fee. The item market takes 5%. Pick an item to compare what you would keep.'),
    h('div', { className: 'controls' }, itemPicker(items, compare, linked), venueSelect(reload)), answer, exits);

  async function compare(item) {
    if (busy) return;
    busy = true;
    fill(exits);
    fill(answer, h('p', { className: 'muted' }, `Checking ${item.name}…`));
    try {
      const { bazaar, market } = await getVenues({ client, item, fee: SALE_FEES.market.fee });
      const extra = Math.abs(bazaar.keep - market.keep);
      const best = bazaar.keep >= market.keep ? 'your bazaar' : 'the item market';
      if (isCurrent()) {
        fill(answer,
          h('p', {}, h('strong', { className: 'good' }, `Sell ${item.name} in ${best}: `), `you keep ${money(extra)} more each (${percent(extra / Math.min(bazaar.keep, market.keep))}).`),
          h('dl', { className: 'facts' },
            h('div', {}, h('dt', {}, `Bazaar, listed at ${money(bazaar.price)}`), h('dd', {}, `Keep ${money(bazaar.keep)}`)),
            h('div', {}, h('dt', {}, `Item market, listed at ${money(market.price)}`), h('dd', {}, `Keep ${money(market.keep)}`))),
          (bazaar.keep >= market.keep ? bazaar : market).odd.length > 0 && h('p', { className: 'muted small' }, passedOver((bazaar.keep >= market.keep ? bazaar : market).odd)),
          h('p', { className: 'muted small' }, 'Prices sit just under the competition, but that is no promise of a sale. Item market prices can be an hour old.'));
      }
    } catch (error) {
      if (isCurrent()) fill(answer, h('p', { className: 'bad' }, error.message));
    }
    await showBuyers(item);
    busy = false;
  }

  /** Who would take it today, for stock that is not selling. */
  async function showBuyers(item) {
    const [buyers, series] = await Promise.all([getBuyers(item.id).catch((error) => ({ error })), getHistory(item.id).catch(() => null)]);
    if (!isCurrent()) return;
    const sold = series?.length ? soldDays(series, SOLD_WINDOW) : null;
    const ago = (time) => `${Math.max(0, Math.round((Date.now() / 1000 - time) / 3600))} h ago`;
    fill(exits, h('h3', {}, 'Need to sell it today?'),
      sold !== null && h('p', {}, `${item.name} sold on ${sold} of the last ${SOLD_WINDOW} days.`, sold < SOLD_WINDOW * 0.9 && ' That is slow, so a trader may be your best way out.'),
      buyers.error ? h('p', { className: 'muted' }, buyers.error.message)
        : buyers.traders.length ? [
          h('p', {}, 'These players say they buy it. Check their price with them before you trade.'),
          table([
            { label: 'Trader', cell: (row) => h('a', { href: `https://www.torn.com/profiles.php?XID=${Number(row.id)}`, target: '_blank', rel: 'noopener noreferrer' }, `Player ${Number(row.id)}`) },
            { label: 'Pays', num: true, cell: (row) => money(row.price) },
            { label: 'Against the average', num: true, cell: (row) => (item.marketPrice ? percent(row.price / item.marketPrice - 1) : 'Unknown') },
            { label: 'Last traded', num: true, cell: (row) => (row.lastTrade ? ago(row.lastTrade) : 'Unknown') },
          ], buyers.traders.slice(0, 5), undefined, { cards: true }),
          h('p', { className: 'muted small' }, 'From price lists on weav3r.dev. A price far above the rest is often a mistake.')]
          : h('p', {}, 'No active trader lists it. Try pricing it under the cheapest seller.'));
  }

  page.append(h('h1', {}, 'Deals'), h('p', { className: 'muted' }, 'Things to buy and sell again today, where to sell what you have, and boxes worth opening.'),
    sellPanel,
    shopPanel({ items, catalogue, isCurrent }), resalePanel({ items, isCurrent, picker: true }),
    boxes);

  if (linked) compare(linked);
  try {
    const [withFee, noFee] = await Promise.all([loadContainers(items, fee), loadContainers(items, 0)]);
    if (!isCurrent()) return;
    const bazaar = new Map(noFee.map((row) => [row.name, row]));
    const worth = (usesBazaar ? noFee : withFee).filter((row) => row.gain > 0);
    const freeWorth = noFee.filter((row) => row.gain > 0).length;
    fill(boxes, h('h2', {}, 'Boxes and packs'),
      h('p', {}, worth.length
        ? `Selling the contents ${usesBazaar ? 'in your bazaar' : 'on the item market'}, these pay more than they cost on average: ${worth.map((row) => row.name).join(', ')}.`
        : `Selling the contents ${usesBazaar ? 'in your bazaar' : 'on the item market'}, no box is worth opening on average right now.`),
      !usesBazaar && freeWorth > worth.length && h('p', {}, h('strong', {}, 'Tip: '), `selling the contents in a bazaar, with no fee, would make ${freeWorth} worth opening.`),
      table([
        { label: 'Box', cell: (row) => row.name },
        { label: 'Costs', num: true, cell: (row) => money(row.price) },
        { label: 'Gain, contents sold on item market', num: true, cell: (row) => gain(row) },
        { label: 'Gain, contents sold in a bazaar', num: true, cell: (row) => gain(bazaar.get(row.name)) },
      ], withFee, undefined, { cards: true }),
      h('p', { className: 'muted small' }, 'These are averages over many openings, using Torn’s published odds. One box can be worth far more or less. Weapon and armour caches are left out: their contents sell on bonuses that average prices do not show.'));
  } catch {
    if (isCurrent()) fill(boxes, h('h2', {}, 'Boxes and packs'), h('p', { className: 'bad' }, 'The odds could not be loaded. Reload the page to try again.'));
  }
}

const gain = (row) => h('span', { className: row.gain > 0 ? 'good' : 'bad' }, `${money(row.gain)} (${percent(row.rate)})`);
