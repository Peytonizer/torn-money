import { torn } from '../api/torn.js';
import { COUNTRIES } from '../config.js';
import { itemRuns } from '../core/travel.js';
import { getForeignStocks } from '../data/outside.js';
import { getCheapest, getListPrice } from '../data/selling.js';
import { loadSettings } from '../data/settings.js';
import { fill, h, how, money, number, passedOver, shortMoney, table } from './dom.js';
import { currentTrips, departure, hours } from './trips.js';

/** Every country that sells Xanax: what it costs, when to leave, and what a trip for it alone makes. */
export function xanaxPanel({ items, isCurrent }) {
  const xanax = items.find((item) => item.name === 'Xanax');
  const body = h('div', {}, h('p', { className: 'muted', role: 'status' }, 'Checking Xanax…'));
  const element = h('section', { className: 'panel' }, body);
  let drawing = 0;

  async function draw() {
    const mine = ++drawing;
    const { saleVenue, cash } = loadSettings();
    try {
      if (!xanax) throw new Error('Torn did not list Xanax.');
      // Live prices are extra: without them the average still gives a fair answer.
      const [quote, buy] = await Promise.all([
        getListPrice({ client: torn, item: xanax, saleVenue }).catch(() => null), getCheapest({ client: torn, itemId: xanax.id }).catch(() => null),
      ]);
      const price = Math.min(quote?.price ?? Infinity, xanax.marketPrice);
      const [trips, stocks] = [await currentTrips(items, new Map([[xanax.id, price]]), xanax.id), await getForeignStocks()];
      if (!isCurrent() || mine !== drawing) return;
      const runs = itemRuns({ trips, stocks, countries: COUNTRIES, itemId: xanax.id, buyPrice: buy?.price ?? null });
      const best = runs.find((run) => run.units > 0 && run.trip.perHour > 0);
      const low = runs.find((run) => run.cheapest);
      const signed = (value) => h('strong', { className: value > 0 ? 'good' : 'bad' }, money(value));
      fill(body,
        runs.length === 0 ? h('p', {}, 'No country is reported to be selling Xanax right now.') : [
          best ? h('p', {}, h('strong', {}, `Best run: ${best.trip.country}. `), departure(best.trip).text)
            : h('p', {}, 'No Xanax run can be recommended right now. A shelf may be empty with no forecast, or you may not have the cash or the margin.'),
          h('p', {}, `Cheapest abroad: ${money(low.cost)} in ${low.trip.country}. `, buy && `Cheapest in Torn: ${money(buy.price)} (${buy.place}). `,
            quote ? `List yours at ${money(quote.price)}.` : 'Live selling prices are not available, so this uses the average.'),
          quote?.odd.length > 0 && h('p', { className: 'muted small' }, `${passedOver(quote.odd)}.`),
          table([
            { label: 'Country', cell: (run) => run.trip.country },
            { label: 'Costs there', num: true, cell: (run) => h('span', { className: run.cheapest ? 'good' : '' }, `${money(run.cost)}${run.cheapest ? ' (cheapest)' : ''}`) },
            { label: 'On the shelf', num: true, cell: (run) => `${run.stock ? number(run.stock) : 'Sold out'}, ${number(run.trip.ageMinutes)} min ago` },
            { label: 'Leave', num: true, cell: (run) => h('span', { className: departure(run.trip).tone }, departure(run.trip).short) },
            { label: 'Chance of stock on landing', num: true, cell: (run) => departure(run.trip).odds ?? 'Unknown' },
            { label: 'Bring back', num: true, extra: true, cell: (run) => (run.units ? `${number(run.units)}, for ${shortMoney(run.trip.cost)}` : '–') },
            { label: 'Round trip', num: true, extra: true, cell: (run) => hours(run.trip.minutes) },
            { label: 'Profit if you sell', num: true, cell: (run) => (run.units ? h('div', {}, signed(run.trip.profit), h('div', { className: 'small muted' }, `For all ${number(run.units)}`)) : '–') },
            { label: 'Likely profit per hour', num: true, cell: (run) => (run.units ? signed(run.trip.perHour) : '–') },
            { label: 'Saved if you use them', num: true, cell: (run) => (run.saved === null ? '–' : signed(run.saved)) },
          ], runs, undefined, { cards: true })],
        how('xanax', `For a trip that buys only Xanax${cash > 0 ? `, with your ${shortMoney(cash)} cash` : ''}. Profit and savings are after fares, if the stock is there. Profit per hour also allows for the chance it is not, and for any wait. “Saved” compares with buying the same number at the cheapest price in Torn, so it is too low if that seller only has a few.`));
    } catch (error) {
      if (isCurrent() && mine === drawing) fill(body, h('p', { className: 'bad' }, error.message));
    }
  }
  return { element, draw };
}
