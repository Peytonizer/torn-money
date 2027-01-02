import { BANK_RULES, SHARE_SALE_FEE } from '../config.js';
import { allocate, bankApr } from '../core/allocate.js';
import { depositWays, roomToFall } from '../core/deposit.js';
import { letNeeded } from '../core/rentals.js';
import { earlyFinish } from '../core/oilrig.js';
import { db } from '../data/db.js';
import { date, fill, h, how, number, shortMoney, table } from './dom.js';

const DAY = 86400;
const rate = (value) => `${(value * 100).toFixed(1)}%`;

/** How to make the next deposit. `start` is when the money is free, in Unix seconds. */
export function depositPlan({ settings, stocks, tci, terms, limit, capital, start, now }) {
  const others = stocks.filter((stock) => stock !== tci);
  const saved = new Map();
  // The best stock blocks the money could buy instead, as dollars a year.
  const otherIncome = (money) => {
    if (money < 1) return 0;
    if (!saved.has(money)) saved.set(money, allocate({ capital: money, stocks: others, apr: 0, bankRoom: 0, steps: 1000 }).income);
    return saved.get(money);
  };
  // Later deposits start with no job points saved, as the net worth estimate assumes.
  const rig = settings.rig && { ...settings.rig, points: 0 };
  const lasts = (days) => ((earlyFinish({ now: start, until: start + days * DAY, rig })?.end ?? start + days * DAY) - start) / DAY;
  const lead = (start - now) / DAY;
  const options = terms.map((term) => {
    const real = lasts(term.days);
    const ways = depositWays({
      capital, cash: settings.cash, lead, days: term.days, lasts: real, baseApr: term.baseApr, merits: settings.merits, tci, limit, rules: BANK_RULES, saleFee: SHARE_SALE_FEE, otherIncome,
    });
    return { ...term, lasts: real, ways, usual: ways.find((way) => way.kind === 'plain' || way.kind === 'owned') };
  });
  const yearly = (option) => (option.usual.interest * 365) / option.lasts;
  const longest = options.reduce((best, option) => (yearly(option) > yearly(best) ? option : best));
  const second = options.filter((option) => option !== longest).sort((a, b) => yearly(b) - yearly(a))[0];
  const rental = h('p', {}, h('a', { href: '#/progress/rentals' }, 'Check rentals'), ' to see if one could beat this.');
  db.get('cache', 'bestRental').then((found) => {
    if (!(found?.rent > 0) || longest.usual.deposit < 1) return;
    // Measured against this deposit, which is not always the bar the Rentals page uses.
    const bar = yearly(longest) / longest.usual.deposit;
    const need = Math.ceil(letNeeded({ ...found, hurdleApr: bar }) * 100);
    fill(rental, h('strong', {}, 'Rentals: '), need > 100
      ? `a ${found.name}, the best you last found, could not match this deposit even if let all year. `
      : `a ${found.name} at ${shortMoney(found.cost)} would have to be let ${need}% of the year to match this deposit’s ${rate(bar)} a year. `,
    `Checked ${date(Math.floor(found.at / DAY / 1000))}. `, h('a', { href: '#/progress/rentals' }, 'Check again'));
  }).catch(() => {}); // only a convenience, so the link stays if it cannot be read

  function tciAdvice() {
    const { ways } = longest;
    const find = (kind) => ways.find((way) => way.kind === kind);
    if (find('owned')) return h('p', {}, h('strong', {}, 'TCI: '), 'you already own it, so the deposit gets its better rate.');
    const plain = find('plain');
    const brief = find('brief');
    if (!brief) return tci && h('p', {}, h('strong', {}, 'TCI: '), `not this time. It costs ${shortMoney(tci.requirement * tci.price)}, more than you will have.`);
    const gain = ((brief.yearly - plain.yearly) * (longest.lasts + brief.wait)) / 365;
    const keep = find('keep');
    const [best] = ways;
    const smaller = brief.deposit < plain.deposit && ` Its ${shortMoney(brief.cost)} cost is tied up when you deposit, so you could only bank ${shortMoney(brief.deposit)}.`;
    if (best === plain) return h('p', {}, h('strong', {}, 'TCI: '), `leave it. Buying it for the deposit would leave you ${shortMoney(-gain)} worse off.`, smaller, brief.wait > 0 && ' It would also hold the deposit up for a week.');
    const fall = roomToFall({ brief, plain, lasts: longest.lasts });
    const day = Math.floor(start / DAY);
    return h('div', {},
      h('p', {}, h('strong', { className: 'good' }, best === brief ? `TCI: buy it just for the deposit, for about ${shortMoney(gain)} more. ` : `TCI: buy it and keep it, for about ${shortMoney(keep.yearly - plain.yearly)} more a year. `), smaller),
      h('ul', { className: 'plan' },
        h('li', {}, brief.wait ? `When the money is free, buy ${number(tci.requirement - tci.shares)} TCI for ${shortMoney(brief.cost)}.` : `By ${date(day - BANK_RULES.tciHoldDays - 1)}, buy ${number(tci.requirement - tci.shares)} TCI for ${shortMoney(brief.cost)}. That leaves a day to spare.`),
        h('li', {}, brief.wait ? `Wait ${BANK_RULES.tciHoldDays} full days, then deposit ${shortMoney(best.deposit)}.` : `Around ${date(day)}, deposit ${shortMoney(best.deposit)} for ${longest.days} days.`),
        best === brief && h('li', {}, `Check the rate Torn shows includes the bonus, then sell TCI for a ${SHARE_SALE_FEE * 100}% fee and use that money as planned above.`)),
      fall > 0 && best === brief && h('p', { className: 'warn' }, `If TCI’s price drops more than ${rate(fall)} while you hold it, you lose the gain.`));
  }

  return h('div', {},
    h('h3', {}, 'Making the deposit'),
    h('p', {}, h('strong', {}, `Length: ${longest.days} days. `), second && yearly(longest) > 0 && `It earns ${shortMoney(yearly(longest) - yearly(second))} a year more than renewing ${second.days}-day deposits. The table is for ${shortMoney(longest.usual.deposit)}.`),
    tciAdvice(), rental,
    how('deposit', `The TCI bonus reportedly needs ${BANK_RULES.tciHoldDays} days’ ownership and is fixed when you deposit, so the shares can be sold afterwards. That comes from the Torn wiki and a 2022 forum answer, not from Torn itself. Each choice counts the interest, the sale fee, any waiting, and what the leftover money could earn in stock blocks.${rig?.cost ? ' It assumes you stay in your oil rig and spend job points on every deposit.' : ''}`),
    table([
      { label: 'Days', cell: (option) => String(option.days) },
      { label: 'Rate', num: true, cell: (option) => rate(bankApr(option.baseApr, settings.merits, option.usual.kind === 'owned', BANK_RULES)) },
      { label: 'Profit', num: true, cell: (option) => shortMoney(option.usual.interest) },
      { label: 'Renewed all year', num: true, cell: (option) => shortMoney(yearly(option)) },
    ], options));
}
