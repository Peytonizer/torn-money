import { RENTAL } from '../config.js';
import { bestToLet } from '../core/rentals.js';
import { db } from '../data/db.js';
import { getPropertyMarket, getPropertyTypes } from '../data/rentals.js';
import { loadSettings } from '../data/settings.js';
import { loadSpare } from './flip-finder.js';
import { fill, h, how, money, number, percent, shortMoney, table } from './dom.js';

const REUSE_MS = 30 * 60_000; // Torn refreshes these hourly
const recent = new Map(); // property type id to {at, market}

export async function rentalsPage(page, { items, catalogue, client, isCurrent }) {
  const status = h('p', { className: 'muted', role: 'status' }, 'Loading properties…');
  const output = h('div');
  page.append(h('h1', {}, 'Property rentals'),
    h('p', { className: 'muted' }, 'Would buying a property to rent out beat your other options?'), status, output);
  try {
    const [spare, types] = await Promise.all([loadSpare({ items, catalogue }), getPropertyTypes(client, RENTAL.types)]);
    const { cash } = loadSettings();
    const rows = [];
    for (const [i, type] of types.entries()) {
      if (!isCurrent()) return;
      status.textContent = `Checking ${type.name} (${i + 1} of ${types.length})…`;
      const saved = recent.get(type.id);
      const market = saved && Date.now() - saved.at < REUSE_MS ? saved.market : await getPropertyMarket(client, type.id, RENTAL.pages);
      if (market !== saved?.market) recent.set(type.id, { at: Date.now(), market });
      rows.push({ type, market, best: bestToLet({ ...market, hurdleApr: spare.hurdleApr, rules: RENTAL }) });
      if (isCurrent()) draw(rows, spare, cash, i === types.length - 1);
    }
    status.textContent = '';
    // Kept for the deposit plan, which would otherwise need all these requests again.
    const [top] = rows.filter((row) => row.best).sort((a, b) => a.best.needed - b.best.needed);
    if (top) await db.set('cache', 'bestRental', { at: Date.now(), name: top.type.name, cost: top.best.cost, rent: top.best.rent, upkeep: top.best.upkeep });
  } catch (error) {
    if (!isCurrent()) return;
    status.className = 'bad';
    status.textContent = error.message;
  }

  function draw(rows, spare, cash, done) {
    const judged = rows.filter((row) => row.best).sort((a, b) => a.best.needed - b.best.needed);
    const unknown = rows.filter((row) => !row.best);
    const missed = rows.filter((row) => row.market.missed);
    const [top] = judged;
    const bar = `${percent(spare.hurdleApr).slice(1)} a year, which is ${spare.against === 'bank' ? 'what the bank pays you' : 'the best you could do elsewhere'}`;
    fill(output, h('section', { className: 'panel' },
      done && top && h('p', {}, top.best.needed <= 1
        ? [h('strong', {}, `Best chance: ${top.type.name}. `), `It has to be let at least ${Math.ceil(top.best.needed * 100)}% of the year to match ${bar}.`]
        : [h('strong', {}, 'Not worth it right now. '), `Even let every day of the year, none would match ${bar}.`]),
      judged.length > 0 && table([
        { label: 'Property', cell: (row) => row.type.name },
        { label: 'Best one costs', num: true, cell: ({ best }) => h('div', {}, shortMoney(best.cost), cash > 0 && best.cost > cash && h('div', { className: 'warn small' }, 'over your cash')) },
        { label: 'Happiness', num: true, extra: true, cell: ({ best }) => `${number(best.happy)}${best.modifications.includes('Airstrip') ? ', airstrip' : ''}` },
        { label: 'Likely rent a day', num: true, cell: ({ best }) => money(best.rent) },
        { label: 'Similar for rent', num: true, cell: ({ best }) => number(best.similar) },
        { label: 'Upkeep a day', num: true, extra: true, cell: ({ best }) => money(best.upkeep) },
        { label: 'A year, if never empty', num: true, cell: ({ best }) => percent(best.fullRate) },
        { label: 'Must be let for', num: true, cell: ({ best }) => h('strong', { className: best.needed <= 1 ? 'good' : 'bad' }, best.needed <= 1 ? `${Math.ceil(best.needed * 100)}%` : 'Not enough') },
      ], judged, undefined, { cards: true }),
      unknown.length > 0 && h('p', { className: 'muted small' }, `Too few similar rentals to judge: ${unknown.map((row) => row.type.name).join(', ')}.`),
      missed.length > 0 && h('p', { className: 'warn small' }, `Too many listings to read them all, so a better one may exist: ${missed.map((row) => `${row.type.name} (${number(row.market.missed)} not read)`).join(', ')}.`),
      h('p', { className: 'muted small' }, 'Nobody publishes how long properties sit empty. Many similar ones for rent means more competition for tenants.'),
      how('rentals', `The likely rent is the third lowest asked for a property with about the same happiness or a little less, and no airstrip or medical facility that yours would lack. It needs at least ${RENTAL.least} of those. Asking rents are not agreed rents. A tenant pays the upkeep, according to the Torn wiki, and this assumes you pay it while the place is empty. Any fee on rent or on selling is not included, because no source was found for one. It also ignores changes in the property’s price. Only the ${RENTAL.types} dearest kinds are checked, and Torn’s listings can be an hour old.`)));
  }
}
