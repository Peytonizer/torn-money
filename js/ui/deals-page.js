import { DEAL_BATCH, DEAL_TYPES, MIN_DEAL_PROFIT, SALE_FEES } from '../config.js';
import { dealTargets, findDeals, openingValue } from '../core/deals.js';
import { maxUnits } from '../core/liquidity.js';
import { getBazaarListings } from '../data/outside.js';
import { loadSettings } from '../data/settings.js';
import { fill, h, itemPicker, money, number, percent, shortMoney, table } from './dom.js';

const PAUSE_MS = 400; // weav3r.dev is a free community service

export async function loadContainers(items, fee) {
  const { containers } = await (await fetch('data/containers.json')).json();
  const prices = new Map(items.map((item) => [item.name, item.marketPrice]));
  return containers.map((container) => openingValue({ container, prices, fee })).filter(Boolean).sort((a, b) => b.rate - a.rate);
}

export async function dealsPage(page, { items, client, isCurrent }) {
  const settings = loadSettings();
  // Deals are bought in bazaars, so they are resold on the item market, with its fee.
  const fee = settings.saleVenue === 'anonymous' ? SALE_FEES.anonymous.fee : SALE_FEES.market.fee;
  const targets = dealTargets(items, DEAL_TYPES, settings.cash);
  let position = 0;
  let found = [];
  let checkedCount = 0;
  const status = h('p', { className: 'status', role: 'status' });
  const results = h('div');
  const boxes = h('section', { className: 'panel' }, h('h2', {}, 'Boxes and packs'));
  const button = h('button', { className: 'primary', onclick: () => run(targets.slice(position, position + DEAL_BATCH), true) }, `Check ${Math.min(DEAL_BATCH, targets.length)} items`);
  page.append(h('h1', {}, 'Deals'), h('p', { className: 'muted' }, 'Bazaar listings cheap enough to resell, and boxes worth opening.'),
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
      { label: 'Resell at', num: true, cell: (deal) => money(deal.resale) },
      { label: 'Profit after fee', num: true, cell: (deal) => h('strong', { className: 'good' }, `${money(deal.profit)} (${percent(deal.rate)})`) },
      { label: 'Seen', num: true, cell: (deal) => `${Math.max(0, Math.round((Date.now() / 1000 - deal.checked) / 60))} min ago` },
      { label: '', cell: (deal) => h('a', { className: 'button', href: `https://www.torn.com/bazaar.php?userId=${Number(deal.seller)}`, target: '_blank', rel: 'noopener noreferrer' }, 'Open bazaar') },
    ], found.sort((a, b) => b.profit - a.profit), undefined, { cards: true }));
  }

  async function run(batch, advance) {
    if (button.disabled) return;
    button.disabled = true;
    status.className = 'status';
    const names = new Set(batch.map((item) => item.id));
    found = found.filter((deal) => !names.has(deal.item.id));
    try {
      for (const [i, item] of batch.entries()) {
        status.textContent = `Checking ${item.name} (${i + 1} of ${batch.length})…`;
        const listings = await getBazaarListings(item.id);
        const search = { item, listings, fee, cash: settings.cash, limit: maxUnits(item.circulation, settings.liquidityCap), minProfit: MIN_DEAL_PROFIT };
        // The item market is only asked about when the average price suggests a deal.
        if (findDeals({ ...search, lowestOnMarket: null }).length) {
          const { itemmarket } = await client.request(`/market/${item.id}/itemmarket`);
          const lowestOnMarket = itemmarket.listings.length ? Math.min(...itemmarket.listings.map((listing) => listing.price)) : null;
          found.push(...findDeals({ ...search, lowestOnMarket }));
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
  }

  try {
    const [withFee, noFee] = await Promise.all([loadContainers(items, fee), loadContainers(items, 0)]);
    if (!isCurrent()) return;
    const bazaar = new Map(noFee.map((row) => [row.name, row]));
    const best = withFee[0];
    fill(boxes, h('h2', {}, 'Boxes and packs'),
      h('p', {}, best?.gain > 0
        ? `On average, opening ${withFee.filter((row) => row.gain > 0).map((row) => row.name).join(', ')} pays more than it costs, even after the item market fee.`
        : 'After the item market fee, no box is worth opening on average right now. You would need to sell the contents in a bazaar, with no fee, to come out ahead.'),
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
