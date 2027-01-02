import { SALE_FEES } from '../config.js';
import { openingValue } from '../core/deals.js';
import { loadSettings } from '../data/settings.js';
import { fill, h, how, money, percent, table } from './dom.js';

async function loadContainers(items, fee) {
  const { containers } = await (await fetch('data/containers.json')).json();
  const prices = new Map(items.map((item) => [item.name, item.marketPrice]));
  return containers.map((container) => openingValue({ container, prices, fee })).filter(Boolean).sort((a, b) => b.rate - a.rate);
}

/** Which boxes and packs are worth more opened than they cost. */
export async function boxesPanel(page, { items, isCurrent }) {
  const settings = loadSettings();
  const usesBazaar = settings.saleVenue === 'bazaar';
  const fee = settings.saleVenue === 'anonymous' ? SALE_FEES.anonymous.fee : SALE_FEES.market.fee;
  const boxes = h('section', { className: 'panel' }, h('p', { className: 'muted', role: 'status' }, 'Loading the odds…'));
  page.append(boxes);
  try {
    const [withFee, noFee] = await Promise.all([loadContainers(items, fee), loadContainers(items, 0)]);
    if (!isCurrent()) return;
    const bazaar = new Map(noFee.map((row) => [row.name, row]));
    const worth = (usesBazaar ? noFee : withFee).filter((row) => row.gain > 0);
    const freeWorth = noFee.filter((row) => row.gain > 0).length;
    fill(boxes,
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
      h('p', { className: 'muted small' }, 'These are averages over many openings. One box can be worth far more or less.'),
      how('boxes', 'Uses Torn’s published odds. Weapon and armour caches are left out: their contents sell on bonuses that average prices do not show.'));
  } catch {
    if (isCurrent()) fill(boxes, h('p', { className: 'bad' }, 'The odds could not be loaded. Reload the page to try again.'));
  }
}

const gain = (row) => h('span', { className: row.gain > 0 ? 'good' : 'bad' }, `${money(row.gain)} (${percent(row.rate)})`);
