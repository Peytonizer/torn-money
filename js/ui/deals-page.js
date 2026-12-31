import { SALE_FEES } from '../config.js';
import { openingValue } from '../core/deals.js';
import { getVenues } from '../data/selling.js';
import { loadSettings } from '../data/settings.js';
import { resalePanel, shopPanel } from './sell-today.js';
import { venueSelect } from './venue.js';
import { fill, h, itemPicker, money, passedOver, percent, table } from './dom.js';

export async function loadContainers(items, fee) {
  const { containers } = await (await fetch('data/containers.json')).json();
  const prices = new Map(items.map((item) => [item.name, item.marketPrice]));
  return containers.map((container) => openingValue({ container, prices, fee })).filter(Boolean).sort((a, b) => b.rate - a.rate);
}

export async function dealsPage(page, { items, client, catalogue, params, reload, isCurrent }) {
  const settings = loadSettings();
  const usesBazaar = settings.saleVenue === 'bazaar';
  const fee = settings.saleVenue === 'anonymous' ? SALE_FEES.anonymous.fee : SALE_FEES.market.fee;
  let busy = false;
  const boxes = h('section', { className: 'panel' }, h('h2', {}, 'Boxes and packs'));
  const answer = h('div', { role: 'status' });
  const linked = items.find((item) => String(item.id) === params.get('item'));
  const sellPanel = h('section', { className: 'panel' }, h('h2', {}, 'Where should I sell?'),
    h('p', {}, 'Bazaars have no fee. The item market takes 5%. Pick an item to compare what you would keep.'),
    h('div', { className: 'controls' }, itemPicker(items, compare, linked), venueSelect(reload)), answer);

  async function compare(item) {
    if (busy) return;
    busy = true;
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
          h('p', { className: 'muted small' }, 'Prices sit just under the competition, so they should sell fairly soon. Item market prices can be an hour old.'));
      }
    } catch (error) {
      if (isCurrent()) fill(answer, h('p', { className: 'bad' }, error.message));
    }
    busy = false;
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
