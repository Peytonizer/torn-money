import { BAZAAR_SKIP_UNITS, DEAL_BATCH, DEAL_TYPES, MIN_DEAL_PROFIT, SALE_FEES } from '../config.js';
import { compareVenues, dealTargets, findDeals, openingValue } from '../core/deals.js';
import { maxUnits } from '../core/liquidity.js';
import { getBazaarListings } from '../data/outside.js';
import { loadSettings } from '../data/settings.js';
import { venueSelect } from './venue.js';
import { fill, h, itemPicker, money, number, percent, shortMoney, table } from './dom.js';

const PAUSE_MS = 1000; // weav3r.dev is free, and refuses more after about 40 quick requests

export async function loadContainers(items, fee) {
  const { containers } = await (await fetch('data/containers.json')).json();
  const prices = new Map(items.map((item) => [item.name, item.marketPrice]));
  return containers.map((container) => openingValue({ container, prices, fee })).filter(Boolean).sort((a, b) => b.rate - a.rate);
}

export async function dealsPage(page, { items, client, params, reload, isCurrent }) {
  const settings = loadSettings();
  const usesBazaar = settings.saleVenue === 'bazaar';
  const fee = settings.saleVenue === 'anonymous' ? SALE_FEES.anonymous.fee : SALE_FEES.market.fee;
  const targets = dealTargets(items, DEAL_TYPES, settings.cash);
  let busy = false;
  let position = 0;
  let found = [];
  let checkedCount = 0;
  const status = h('p', { className: 'status', role: 'status' });
  const results = h('div');
  const boxes = h('section', { className: 'panel' }, h('h2', {}, 'Boxes and packs'));
  const answer = h('div', { role: 'status' });
  const linked = items.find((item) => String(item.id) === params.get('item'));
  const sellPanel = h('section', { className: 'panel' }, h('h2', {}, 'Where should I sell?'),
    h('p', {}, 'Bazaars have no fee. The item market takes 5%. Pick an item to compare what you would keep.'),
    h('div', { className: 'controls' }, itemPicker(items, compare, linked), venueSelect(reload)), answer);

  const lowestListing = async (item) => {
    const { itemmarket } = await client.request(`/market/${item.id}/itemmarket`);
    return itemmarket.listings.length ? Math.min(...itemmarket.listings.map((listing) => listing.price)) : null;
  };

  async function compare(item) {
    if (busy) return;
    busy = true;
    fill(answer, h('p', { className: 'muted' }, `Checking ${item.name}…`));
    try {
      const [listings, lowestOnMarket] = await Promise.all([getBazaarListings(item.id), lowestListing(item)]);
      const { bazaar, market } = compareVenues({ listings, lowestOnMarket, marketPrice: item.marketPrice, fee: SALE_FEES.market.fee, skipUnits: BAZAAR_SKIP_UNITS });
      const extra = Math.abs(bazaar.keep - market.keep);
      const best = bazaar.keep >= market.keep ? 'your bazaar' : 'the item market';
      if (isCurrent()) {
        fill(answer,
          h('p', {}, h('strong', { className: 'good' }, `Sell ${item.name} in ${best}: `), `you keep ${money(extra)} more each (${percent(extra / Math.min(bazaar.keep, market.keep))}).`),
          h('dl', { className: 'facts' },
            h('div', {}, h('dt', {}, `Bazaar, listed at ${money(bazaar.price)}`), h('dd', {}, `Keep ${money(bazaar.keep)}`)),
            h('div', {}, h('dt', {}, `Item market, listed at ${money(market.price)}`), h('dd', {}, `Keep ${money(market.keep)}`))),
          h('p', { className: 'muted small' }, 'Prices sit just under the competition, so they should sell fairly soon. Item market prices can be an hour old.'));
      }
    } catch (error) {
      if (isCurrent()) fill(answer, h('p', { className: 'bad' }, error.message));
    }
    busy = false;
  }

  const button = h('button', { className: 'primary', onclick: () => run(targets.slice(position, position + DEAL_BATCH), true) }, `Check ${Math.min(DEAL_BATCH, targets.length)} items`);
  page.append(h('h1', {}, 'Deals'), h('p', { className: 'muted' }, 'Where to sell, bazaar listings cheap enough to resell, and boxes worth opening.'),
    sellPanel,
    h('section', { className: 'panel' }, h('h2', {}, 'Bazaar deals'),
      h('p', {}, settings.cash ? `Looks for listings you can afford with ${shortMoney(settings.cash)}.` : 'Enter your cash on the Stocks page to hide deals you cannot afford.'),
      h('div', { className: 'controls' }, button, itemPicker(items, (item) => run([item], false))),
      status, results,
      h('p', { className: 'muted small' }, 'Good deals go within seconds, so check the price in Torn before you buy. Only you can buy: this page just links to the bazaar. Listings come from ', h('a', { href: 'https://weav3r.dev', rel: 'noopener' }, 'weav3r.dev'), '; item market prices can be an hour old.')),
    boxes);

  function drawDeals() {
    fill(results, found.length > 0 && table([
      { label: 'Item', cell: (deal) => deal.item.name },
      { label: 'Buy', num: true, cell: (deal) => `${number(deal.units)} at ${money(deal.price)}` },
      { label: 'Cost', num: true, cell: (deal) => shortMoney(deal.cost) },
      { label: 'Resell', num: true, cell: (deal) => `${deal.venue === 'bazaar' ? 'Your bazaar' : 'Item market'}, ${money(deal.resale)}` },
      { label: 'Profit after any fee', num: true, cell: (deal) => h('strong', { className: 'good' }, `${money(deal.profit)} (${percent(deal.rate)})`) },
      { label: 'Seen', num: true, cell: (deal) => `${Math.max(0, Math.round((Date.now() / 1000 - deal.checked) / 60))} min ago` },
      { label: '', cell: (deal) => h('a', { className: 'button', href: `https://www.torn.com/bazaar.php?userId=${Number(deal.seller)}`, target: '_blank', rel: 'noopener noreferrer' }, 'Open bazaar') },
    ], found.sort((a, b) => b.profit - a.profit), undefined, { cards: true }));
  }

  async function run(batch, advance) {
    if (busy) return;
    busy = true;
    button.disabled = true;
    status.className = 'status';
    const names = new Set(batch.map((item) => item.id));
    found = found.filter((deal) => !names.has(deal.item.id));
    try {
      for (const [i, item] of batch.entries()) {
        status.textContent = `Checking ${item.name} (${i + 1} of ${batch.length})…`;
        const listings = await getBazaarListings(item.id);
        const search = { item, listings, fee, cash: settings.cash, bazaar: usesBazaar, skipUnits: BAZAAR_SKIP_UNITS, limit: maxUnits(item.circulation, settings.liquidityCap), minProfit: MIN_DEAL_PROFIT };
        // The item market is only asked about when the average price suggests a deal.
        if (findDeals({ ...search, lowestOnMarket: null }).length) {
          found.push(...findDeals({ ...search, lowestOnMarket: await lowestListing(item) }));
        }
        if (!isCurrent()) return;
        checkedCount++;
        if (advance) position++;
        drawDeals();
        if (i < batch.length - 1) await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
      }
      status.textContent = found.length ? `${found.length} found in ${number(checkedCount)} items checked.` : `Nothing worth buying in ${number(checkedCount)} item${checkedCount === 1 ? '' : 's'} checked. That is normal: try again later.`;
    } catch (error) {
      if (!isCurrent()) return;
      status.className = 'status bad';
      status.textContent = error.message;
    }
    if (position >= targets.length) position = 0;
    button.textContent = position ? `Check the next ${Math.min(DEAL_BATCH, targets.length - position)}` : `Check ${Math.min(DEAL_BATCH, targets.length)} items`;
    button.disabled = false;
    busy = false;
  }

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
