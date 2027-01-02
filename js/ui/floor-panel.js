import { torn } from '../api/torn.js';
import { DEAL_FRESH_SECONDS, FLOOR_RULES } from '../config.js';
import { floorCandidates, floorFlip } from '../core/resell.js';
import { getBazaarListings, getLowestInBazaars } from '../data/outside.js';
import { getMarketListings } from '../data/selling.js';
import { loadSettings } from '../data/settings.js';
import { fill, h, how, itemLink, money, number, shortMoney, table } from './dom.js';
import { addTrade } from './trades.js';

const where = (offer) => (offer.seller
  ? h('a', { href: `https://www.torn.com/bazaar.php?userId=${Number(offer.seller)}`, target: '_blank', rel: 'noopener noreferrer' }, `${number(offer.units)} at ${money(offer.price)}`)
  : `${number(offer.units)} at ${money(offer.price)}, item market`);

/** Anything on sale for less than a city shop pays. It can be sold on at once, so it cannot get stuck. */
export function floorPanel({ items, isCurrent, most = FLOOR_RULES.checks.page, onresult = () => {} }) {
  const body = h('div', {}, h('p', { className: 'muted', role: 'status' }, 'Comparing every item with what shops pay…'));
  const element = h('section', { className: 'panel' }, h('h2', {}, 'Sell straight to a shop'), body);

  async function load() {
    const { cash } = loadSettings();
    const all = floorCandidates({ items, lowest: await getLowestInBazaars(), near: FLOOR_RULES.near });
    const checking = all.slice(0, most);
    const found = [];
    function draw(done, problem = null) {
      const busy = done < checking.length && !problem;
      fill(body,
        busy && h('p', { className: 'muted', role: 'status' }, `Checking ${checking[done].item.name} (${done + 1} of ${checking.length})…`),
        found.length ? table([
          { label: 'Item', cell: (row) => itemLink(row.item) },
          { label: 'Buy', cell: (row) => h('div', {}, row.offers.map((offer) => h('div', {}, where(offer)))) },
          { label: 'Cost', num: true, cell: (row) => shortMoney(row.cost) },
          { label: 'Then sell to', cell: (row) => `${row.offer.shop}, ${money(row.offer.price)} each` },
          { label: 'Profit', num: true, cell: (row) => h('strong', { className: 'good' }, money(row.profit)) },
          { label: '', cell: (row) => h('button', { type: 'button', onclick: (event) => {
            addTrade({ itemId: row.item.id, units: row.units, paid: Math.round(row.cost / row.units), listPrice: row.offer.price });
            event.target.disabled = true;
            event.target.textContent = 'Added';
          } }, 'I bought these') },
        ], found.sort((a, b) => b.profit - a.profit), undefined, { cards: true })
          : !busy && !problem && h('p', {}, 'Nobody is selling below a shop’s price right now. That is normal, because others look for these too.'),
        problem && h('p', { className: 'warn' }, `Checking stopped. ${problem}`),
        how('floors', `Finds anything listed for less than a city shop pays, in bazaars or on the item market, for at least ${shortMoney(FLOOR_RULES.minProfit)} profit. The shop pays at once and takes no fee. Be quick, and check the price in both places before you buy: item market listings can be an hour old. If you have never sold this item to the shop, sell one first.`));
    }
    if (!isCurrent()) return;
    draw(0);
    for (const [i, { item, offer }] of checking.entries()) {
      try {
        const [bazaars, market] = await Promise.all([getBazaarListings(item.id), getMarketListings(torn, item.id)]);
        const freshSince = Date.now() / 1000 - DEAL_FRESH_SECONDS;
        const flip = floorFlip({ listings: [...bazaars.filter((listing) => listing.checked >= freshSince), ...market], shopPrice: offer.price, cash, minProfit: FLOOR_RULES.minProfit });
        if (flip) found.push({ item, offer, ...flip });
      } catch (error) {
        if (isCurrent()) { draw(i, error.message); onresult(found); }
        return;
      }
      if (!isCurrent()) return;
      draw(i + 1);
    }
    onresult([...found]);
  }
  load().catch((error) => { onresult([]); if (isCurrent()) fill(body, h('p', { className: 'bad' }, error.message)); });
  return { element };
}
