import { torn } from '../api/torn.js';
import { DEAL_BATCH, DEAL_FRESH_SECONDS, DEAL_TYPES, MIN_DEAL_PROFIT, MIN_DEAL_RATE, QUICK_FLIP_UNITS, SALE_FEES, SHOP_CHECKS, SHOP_DAY_LIMIT, UNEVEN_TYPES } from '../config.js';
import { dealCandidates, dealTargets } from '../core/deals.js';
import { canGetOut } from '../core/demand.js';
import { maxUnits } from '../core/liquidity.js';
import { bestResale, shopFlips } from '../core/resell.js';
import { BAZAAR_PAGE, getBazaarListings, getLowestInBazaars } from '../data/outside.js';
import { getBuyers, getListPrice, getLowestOnMarket } from '../data/selling.js';
import { loadSettings } from '../data/settings.js';
import { addTrade } from './trades.js';
import { fill, h, how, itemLink, itemPicker, money, number, percent, shortMoney, table } from './dom.js';

// Items checked and found wanting: id to {at, price}. They are skipped until their lowest price changes.
const passed = new Map();
const PASS_MS = 10 * 60_000;

/** What traders would pay, next to what it cost: the way out if nobody buys it at full price. */
const wayOut = (offer, cost) => (offer === null ? h('span', { className: 'bad' }, 'Too few traders buy it')
  : h('span', { className: canGetOut(offer, cost) ? 'good' : 'bad' }, `${money(offer)} each (${percent(offer / cost - 1)})`));
const WAY_OUT = 'Traders would pay';
const wayOutNote = '“Traders would pay” is the third best price among players who buy this item and traded in the last two days. If it is under what you paid, you could get stuck.';

/** Items a city shop sells for less than players pay. */
export function shopPanel({ items, catalogue, isCurrent, onresult = () => {}, onbought = () => {} }) {
  const body = h('div', {}, h('p', { className: 'muted', role: 'status' }, 'Checking the city shops…'));
  const panel = h('section', { className: 'panel' }, body);
  const { saleVenue, cash } = loadSettings();
  const { fee } = SALE_FEES[saleVenue];

  async function load() {
    const rows = shopFlips({ shops: await catalogue.getCityShops(), items, fee, dayLimit: SHOP_DAY_LIMIT, cash, skipTypes: UNEVEN_TYPES }).slice(0, SHOP_CHECKS);
    const quotes = new Map();
    let problem = null;
    const gain = (row) => row.units * (quotes.get(row.item.id).keep - row.cost);
    const safe = (row) => gain(row) > 0 && canGetOut(quotes.get(row.item.id).offer, row.cost);
    function draw() {
      const waiting = problem ? 'Not available' : 'Checking…';
      const ready = !problem && rows.every((row) => quotes.has(row.item.id));
      if (ready) rows.sort((a, b) => Number(safe(b)) - Number(safe(a)) || gain(b) - gain(a));
      if (ready || problem) onresult(ready ? rows.filter(safe).map((row) => ({ ...row, profit: gain(row) })) : []);
      fill(body,
        rows.length === 0 ? h('p', {}, 'Nothing in the city shops sells for more than it costs right now.') : [
          ready && h('p', {}, safe(rows[0])
            ? [h('strong', {}, 'Best today: '), `buy ${number(rows[0].units)} ${rows[0].item.name} at ${rows[0].shop}, for about ${shortMoney(gain(rows[0]))} profit.`]
            : 'None of these is safe to buy today: they make no profit at live prices, or could be hard to sell.'),
          table([
            { label: 'Item', cell: (row) => itemLink(row.item) },
            { label: 'Shop', cell: (row) => row.shop },
            { label: 'Shop price', num: true, cell: (row) => money(row.cost) },
            { label: saleVenue === 'bazaar' ? 'List in your bazaar at' : 'List on the item market at', num: true, cell: (row) => (quotes.has(row.item.id) ? money(quotes.get(row.item.id).price) : waiting) },
            { label: 'Buy', num: true, cell: (row) => number(row.units) },
            { label: 'Profit after any fee', num: true, cell: (row) => (quotes.has(row.item.id) ? h('strong', { className: gain(row) > 0 ? 'good' : 'bad' }, money(gain(row))) : waiting) },
            { label: WAY_OUT, num: true, cell: (row) => (quotes.has(row.item.id) ? wayOut(quotes.get(row.item.id).offer, row.cost) : waiting) },
            { label: '', cell: (row) => h('button', { type: 'button', onclick: (event) => {
              addTrade({ itemId: row.item.id, units: row.units, paid: row.cost, listPrice: quotes.get(row.item.id)?.price });
              event.target.disabled = true;
              event.target.textContent = 'Added';
              onbought();
            } }, 'I bought these') },
          ], rows, undefined, { cards: true }),
          problem && h('p', { className: 'warn' }, `Live prices stopped loading. ${problem}`)],
        how('shops', `Players report a limit of ${SHOP_DAY_LIMIT} shop items a day across all shops, so pick one row rather than adding them up. Shop stock runs out and refills. ${wayOutNote}`));
    }
    if (!isCurrent()) return;
    draw();
    for (const row of [...rows]) {
      try {
        const quote = await getListPrice({ client: torn, item: row.item, saleVenue });
        // A gap in today's listings does not mean buyers will pay more than usual.
        const price = Math.min(quote.price, quote.average);
        const { offer } = await getBuyers(row.item.id);
        quotes.set(row.item.id, { price, keep: price * (1 - fee), offer });
      } catch (error) {
        problem = error.message;
      }
      if (!isCurrent()) return;
      draw();
      if (problem) return;
    }
  }
  load().catch((error) => { onresult([]); if (isCurrent()) fill(body, h('p', { className: 'bad' }, error.message)); });
  return panel;
}

let bargains = { at: 0, deals: [] };
// Others are looking too, so a search is soon out of date.
const lastBargains = () => (Date.now() - bargains.at < PASS_MS ? bargains.deals : []);
const safe = (deal) => canGetOut(deal.offer, each(deal));
const each = (deal) => deal.cost / deal.units;
/** Bargains worth buying from the last search, for Today. */
export const recentBargains = () => lastBargains().filter(safe);

/** Searches bazaars for stock that can be bought and listed again at once for more. */
export function resalePanel({ items, isCurrent }) {
  const settings = loadSettings();
  const bazaar = settings.saleVenue === 'bazaar';
  const fee = settings.saleVenue === 'anonymous' ? SALE_FEES.anonymous.fee : SALE_FEES.market.fee;
  const targets = dealTargets(items, DEAL_TYPES, settings.cash);
  const limit = (item) => Math.min(QUICK_FLIP_UNITS, maxUnits(item.circulation, settings.liquidityCap));
  let busy = false;
  let found = lastBargains();
  const status = h('p', { className: 'status', role: 'status' });
  const results = h('div');
  const button = h('button', { className: 'primary', onclick: () => run(shortlist) }, 'Find bargains');

  async function shortlist() {
    status.textContent = 'Looking over every bazaar…';
    const lowest = await getLowestInBazaars();
    const skip = (item) => {
      const last = passed.get(item.id);
      return last && last.price === lowest.get(item.id) && Date.now() - last.at < PASS_MS;
    };
    const all = dealCandidates({ targets, lowest, limit, minRate: MIN_DEAL_RATE, minProfit: MIN_DEAL_PROFIT }).filter((item) => !skip(item));
    return { batch: all.slice(0, DEAL_BATCH), lowest, left: Math.max(0, all.length - DEAL_BATCH) };
  }

  function draw() {
    bargains.deals = found;
    fill(results, found.length > 0 && table([
      { label: 'Item', cell: (deal) => itemLink(deal.item) },
      { label: 'Buy all of these', cell: (deal) => h('div', {}, deal.offers.map((offer) => h('div', {}, h('a', { href: `https://www.torn.com/bazaar.php?userId=${Number(offer.seller)}`, target: '_blank', rel: 'noopener noreferrer' }, `${number(offer.quantity)} at ${money(offer.price)}`)))) },
      { label: 'Cost', num: true, cell: (deal) => shortMoney(deal.cost) },
      { label: 'Then list at', num: true, cell: (deal) => `${money(deal.price)}, ${deal.venue === 'bazaar' ? 'your bazaar' : 'item market'}` },
      { label: 'Profit after any fee', num: true, cell: (deal) => h('strong', { className: 'good' }, `${money(deal.profit)} (${percent(deal.rate)})`) },
      { label: WAY_OUT, num: true, cell: (deal) => wayOut(deal.offer, each(deal)) },
      { label: 'Seen', num: true, cell: (deal) => `${Math.max(0, Math.round((Date.now() / 1000 - Math.min(...deal.offers.map((offer) => offer.checked))) / 60))} min ago` },
      { label: '', cell: (deal) => h('button', { type: 'button', onclick: () => {
        addTrade({ itemId: deal.item.id, units: deal.units, paid: Math.round(deal.cost / deal.units), listPrice: deal.price, listed: true });
        found = found.filter((other) => other !== deal);
        draw();
      } }, 'Bought and listed') },
    ], found.sort((a, b) => Number(safe(b)) - Number(safe(a)) || b.profit - a.profit), undefined, { cards: true }));
  }

  async function run(choose) {
    if (busy) return;
    busy = true;
    button.disabled = true;
    status.className = 'status';
    try {
      const { batch, lowest, left } = await choose();
      if (!isCurrent()) return;
      const names = new Set(batch.map((item) => item.id));
      found = found.filter((deal) => !names.has(deal.item.id));
      for (const [i, item] of batch.entries()) {
        status.textContent = `Checking ${item.name} (${i + 1} of ${batch.length})…`;
        const listings = await getBazaarListings(item.id);
        const search = {
          listings, more: listings.length >= BAZAAR_PAGE, average: item.marketPrice, fee, bazaar, cash: settings.cash,
          limit: limit(item),
          freshSince: Date.now() / 1000 - DEAL_FRESH_SECONDS, minRate: MIN_DEAL_RATE, minProfit: MIN_DEAL_PROFIT,
        };
        // Torn is only asked about the item market when bazaars alone suggest a deal.
        const deal = bestResale({ ...search, lowestOnMarket: null })
          && bestResale({ ...search, lowestOnMarket: await getLowestOnMarket(torn, item.id) });
        if (deal) {
          found.push({ item, ...deal, offer: (await getBuyers(item.id)).offer });
          bargains.at = Date.now();
        }
        else if (lowest) passed.set(item.id, { at: Date.now(), price: lowest.get(item.id) });
        if (!isCurrent()) return;
        draw();
      }
      const scope = lowest ? `Looked over ${number(targets.length)} items, and closely at ${number(batch.length)}. ` : '';
      const more = left > 0 ? ` ${number(left)} more could be worth a look: tap again to check them.` : '';
      status.textContent = scope + (found.some(safe) ? `${number(found.filter(safe).length)} worth buying. Be quick, others are looking too.`
        : found.length ? 'Some are cheap, but traders would not give your money back, so they could be hard to sell.'
        : 'Nothing worth buying. That is normal: most cheap listings are too few to be worth it.') + more;
    } catch (error) {
      if (!isCurrent()) return;
      status.className = 'status bad';
      status.textContent = error.message;
    }
    button.disabled = false;
    busy = false;
  }

  draw();
  return h('section', { className: 'panel' }, h('h2', {}, 'Sell on to players'),
    h('p', {}, `Buy these, then list them straight away as the cheapest seller. Only shows at least ${MIN_DEAL_RATE * 100}% and ${shortMoney(MIN_DEAL_PROFIT)} profit${settings.cash ? `, using up to ${shortMoney(settings.cash)}` : ''}.`),
    h('div', { className: 'controls' }, button, itemPicker(items, (item) => run(async () => ({ batch: [item], lowest: null, left: 0 })), null, 'Or check one item')),
    status, results,
    h('p', { className: 'muted small' }, 'Buy every listing shown, because one left behind would undercut you. Start small.'),
    how('bargains', 'The price to list at is $1 under the next cheapest seller, and never above Torn’s average. Torn does not publish how fast items sell. ', wayOutNote, ' Listings come from ', h('a', { href: 'https://weav3r.dev', rel: 'noopener' }, 'weav3r.dev'), '; item market prices can be an hour old.'));
}
