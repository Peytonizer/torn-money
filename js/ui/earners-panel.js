import { torn } from '../api/torn.js';
import { EARNER_RULES } from '../config.js';
import { earners } from '../core/earners.js';
import { loadSettings } from '../data/settings.js';
import { fill, h, how, number, percent, shortMoney, table } from './dom.js';

/** What is making money now. Properties need a Limited key, so without one they are left out. */
export function earnersPanel({ stocks, isCurrent }) {
  const element = h('section', { className: 'panel' });
  const settings = loadSettings();
  const base = { now: Date.now() / 1000, deposit: settings.deposit, stocks, sales: settings.sales, trades: settings.trades, wage: settings.wage, rules: EARNER_RULES };

  function draw(rentals, problem) {
    const rows = earners({ ...base, rentals });
    // A few sales in a few days say little about a usual day, so they are shown but not added in.
    const settled = rows.filter((row) => !row.early);
    const early = rows.filter((row) => row.early).map((row) => row.name.toLowerCase());
    const total = settled.reduce((sum, row) => sum + row.perDay, 0);
    const basis = (row) => {
      if (row.sales !== undefined) return `${number(row.sales)} sale${row.sales === 1 ? '' : 's'} in ${number(Math.ceil(row.days))} day${Math.ceil(row.days) === 1 ? '' : 's'}`;
      if (row.name === 'Wage') return 'What you entered in Jobs';
      if (row.name === 'Bank deposit') return 'Your running deposit';
      if (row.name === 'Rentals') return `${row.count} let or up for rent`;
      return `${row.count} stock${row.count === 1 ? '' : 's'}, at today’s prices`;
    };
    fill(element, h('h2', {}, 'What’s making you money'),
      rows.length ? [
        settled.length > 0 && h('p', {}, h('strong', {}, `About ${shortMoney(total)} a day`), ` in all. The biggest earner is your ${settled[0].name.toLowerCase()}.`,
          early.length > 0 && ` That leaves out ${early.join(' and ')}: too few sales logged so far.`),
        table([
          { label: 'From', cell: (row) => row.name },
          { label: 'A day', num: true, cell: (row) => h('span', { className: row.perDay > 0 ? 'good' : row.perDay < 0 ? 'bad' : '' }, shortMoney(row.perDay)) },
          { label: 'Cash tied up', num: true, cell: (row) => (row.capital === null ? 'Unknown' : row.capital ? shortMoney(row.capital) : 'None') },
          { label: 'Return a year', num: true, cell: (row) => (row.rate !== null ? percent(row.rate) : row.sales !== undefined ? 'Too early' : '–') },
          { label: 'Based on', cell: basis },
        ], rows, undefined, { cards: true }),
      ] : h('p', { className: 'muted' }, 'Nothing to measure yet. Load your position on the Stocks page, or log some trades.'),
      !rows.some((row) => row.sales !== undefined) && h('p', { className: 'muted' }, 'Flips and trips appear once you ', h('a', { href: '#/sell/trades' }, 'log them'), '.'),
      settings.deposit && !settings.deposit.start && h('p', { className: 'muted' }, 'Your deposit is left out until you refresh it on the ', h('a', { href: '#/progress/stocks' }, 'Stocks page'), '.'),
      problem && h('p', { className: 'muted small' }, `Rentals could not be checked. ${problem}`),
      how('earners', `Flips and travel cover the last ${EARNER_RULES.window} days of your trade log, or since your first entry. Cash in things you have not sold counts as tied up. A yearly return needs at least ${EARNER_RULES.minSales} sales over ${EARNER_RULES.minDays} days, because a few quick wins would look far better than they are. Anything you do not log is missing, and so are fares. Stock payouts ignore changes in share prices. Rentals use the value Torn gives your property.`));
  }
  draw([]);
  torn.request('/user/properties', { filters: 'ownedByUser', limit: 100 })
    .then(({ properties }) => { if (isCurrent()) draw(properties); }, (error) => { if (isCurrent()) draw([], error.message); });
  return element;
}
