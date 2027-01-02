import { SALE_FEES, SHOP_MARGIN, SOLD_WINDOW } from '../config.js';
import { bestSale, shopOffer } from '../core/deals.js';
import { soldDays } from '../core/demand.js';
import { eventWindow } from '../core/events.js';
import { latest, priceAt, toDay, yearOf } from '../core/series.js';
import { getBuyers, getVenues } from '../data/selling.js';
import { dateTicks, lineChart } from './chart.js';
import { date, fill, folded, h, money, number, passedOver, percent, select, shortMoney, table } from './dom.js';

const RANGES = [[365, '1 year'], [1096, '3 years'], [1826, '5 years'], [0, 'All']];
const CHECKPOINTS = [-60, -30, 0, 30, 60, 90];

/** Everything about one item: where to sell it, who buys it, and what its price has done. */
export async function itemPage(page, { items, events, client, getHistory, id, params, isCurrent }) {
  const today = toDay(Date.now() / 1000);
  const item = items.find((candidate) => String(candidate.id) === id);
  if (!item) {
    page.append(h('h1', {}, 'Item not found'), h('p', {}, 'It may not be tradeable. Try the search box at the top.'));
    return;
  }
  let event = events.find((candidate) => candidate.id === params.get('event')) ?? events.at(-1);
  let range = 1096;
  let series = null;
  const history = getHistory(item.id);
  const answer = h('div', { role: 'status' });
  const exits = h('section', { className: 'panel' }, h('h2', {}, 'Who buys it?'), h('p', { className: 'muted' }, 'Checking traders…'));
  const output = h('div', {}, h('p', { className: 'muted', role: 'status' }, 'Loading past prices…'));
  const controls = h('div', { className: 'controls' },
    select('Event to mark', events.map((entry) => [entry.id, entry.name]), event.id, (picked) => { event = events.find((entry) => entry.id === picked); draw(); }),
    select('Show', RANGES, range, (value) => { range = Number(value); draw(); }));

  async function compare() {
    fill(answer, h('p', { className: 'muted' }, `Checking ${item.name}…`));
    try {
      const { bazaar, market } = await getVenues({ client, item, fee: SALE_FEES.market.fee });
      const extra = Math.abs(bazaar.keep - market.keep);
      const best = bazaar.keep >= market.keep ? 'your bazaar' : 'the item market';
      const offer = shopOffer(item);
      // Capped at the average, because a gap in today's listings does not mean buyers will pay more.
      const { shop } = bestSale({ item, price: Math.min(Math.max(bazaar.keep, market.keep), item.marketPrice || Infinity), fee: 0, margin: SHOP_MARGIN });
      if (isCurrent()) {
        fill(answer,
          shop ? h('p', {}, h('strong', { className: 'good' }, `Sell ${item.name} to the ${shop}: `), `it pays ${money(offer.price)} each at once, and listing would leave you with about the same or less.`)
            : h('p', {}, h('strong', { className: 'good' }, `Sell ${item.name} in ${best}: `), `you keep ${money(extra)} more each (${percent(extra / Math.min(bazaar.keep, market.keep))}).`),
          h('dl', { className: 'facts' },
            offer && h('div', {}, h('dt', {}, `${offer.shop}, paid at once`), h('dd', {}, `Keep ${money(offer.price)}`)),
            h('div', {}, h('dt', {}, `Bazaar, listed at ${money(bazaar.price)}`), h('dd', {}, `Keep ${money(bazaar.keep)}`)),
            h('div', {}, h('dt', {}, `Item market, listed at ${money(market.price)}`), h('dd', {}, `Keep ${money(market.keep)}`))),
          !shop && (bazaar.keep >= market.keep ? bazaar : market).odd.length > 0 && h('p', { className: 'muted small' }, passedOver((bazaar.keep >= market.keep ? bazaar : market).odd)),
          h('p', { className: 'muted small' }, 'Prices sit just under the competition, but that is no promise of a sale. Item market prices can be an hour old.'));
      }
    } catch (error) {
      if (isCurrent()) fill(answer, h('p', { className: 'bad' }, error.message));
    }
  }

  /** Who would take it today, for stock that is not selling. */
  async function showBuyers() {
    const [buyers, series] = await Promise.all([getBuyers(item.id).catch((error) => ({ error })), history.catch(() => null)]);
    if (!isCurrent()) return;
    const sold = series?.length ? soldDays(series, SOLD_WINDOW) : null;
    const ago = (time) => `${Math.max(0, Math.round((Date.now() / 1000 - time) / 3600))} h ago`;
    fill(exits, h('h2', {}, 'Who buys it?'),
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

  function draw() {
    if (!series?.length) return;
    const from = range ? today - range : series[0]?.day ?? today;
    const shown = series.filter((row) => row.day >= from);
    const bands = [];
    for (let year = yearOf(from) - 1; year <= yearOf(today); year++) {
      const { startDay, endDay } = eventWindow(event, year);
      bands.push({ from: startDay, to: endDay });
    }
    const chart = (field, label, formatValue, height) => lineChart({
      points: shown.map((row) => ({ day: row.day, value: row[field] })),
      bands, ticks: dateTicks(shown[0]?.day ?? from, today), formatX: date, label, formatValue, height,
    });
    const now = latest(series, 'price');
    const yearAgo = priceAt(series, today - 365);
    const circulation = latest(series, 'circulation');
    const years = [];
    for (let year = yearOf(today); year >= yearOf(series[0]?.day ?? today); year--) {
      const { startDay } = eventWindow(event, year);
      const prices = CHECKPOINTS.map((offset) => (startDay + offset > today ? null : priceAt(series, startDay + offset)));
      if (prices.some((price) => price !== null)) years.push({ year, prices });
    }
    output.replaceChildren(
      h('section', { className: 'panel' },
        h('h2', {}, 'Price history'),
        controls,
        h('dl', { className: 'facts' },
          h('div', {}, h('dt', {}, now ? `Average price, ${date(now.day)}` : 'Average price'), h('dd', {}, now ? money(now.value) : 'No sales')),
          h('div', {}, h('dt', {}, 'Change over a year'), h('dd', {}, now && yearAgo ? percent(now.value / yearAgo - 1) : 'Unknown')),
          h('div', {}, h('dt', {}, 'Units in the game'), h('dd', {}, circulation ? number(circulation.value) : 'Unknown'))),
        chart('price', `${item.name} daily average price`, shortMoney, 320),
        h('p', { className: 'muted small' }, `Daily averages. Shaded: ${event.name}.`),
        folded('circulation', 'Units in the game over time', chart('circulation', `${item.name} units in circulation`, (value) => new Intl.NumberFormat('en-AU', { notation: 'compact', maximumSignificantDigits: 5 }).format(value), 180))),
      h('section', { className: 'panel' },
        h('h2', {}, `Price around ${event.name}, by year`),
        table([
          { label: 'Year', cell: (row) => String(row.year) },
          ...CHECKPOINTS.map((offset, i) => ({
            label: offset === 0 ? 'First day' : `${Math.abs(offset)} days ${offset < 0 ? 'before' : 'after'}`,
            num: true,
            cell: (row) => (row.prices[i] === null ? '–' : money(row.prices[i])),
          })),
        ], years),
        h('p', {}, h('a', { href: `#/buy/seasonal?item=${item.id}&event=${event.id}` }, `Would buying it around ${event.name} have beaten the bank?`))),
    );
  }

  page.append(h('h1', {}, item.name),
    h('p', { className: 'muted' }, item.marketPrice ? `Worth about ${money(item.marketPrice)} on average.` : 'Torn has no average price for it.'),
    h('section', { className: 'panel' }, h('h2', {}, 'Where should I sell it?'), answer), exits, output);
  compare().then(showBuyers);
  try {
    series = await history;
    if (!isCurrent()) return;
    if (series.length) draw();
    else fill(output, h('p', { className: 'muted' }, 'Torn has no price history for it.'));
  } catch (error) {
    if (isCurrent()) fill(output, h('p', { className: 'bad' }, error.message));
  }
}
