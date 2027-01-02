import { HURDLE_TERM_DAYS, POINT_HOLDS, REFILL_POINTS, XANAX_ENERGY } from '../config.js';
import { dailyRate } from '../core/backtest.js';
import { dearerThan, energyCosts, holdTest } from '../core/points.js';
import { toDay } from '../core/series.js';
import { POINTS } from '../data/history.js';
import { loadSettings } from '../data/settings.js';
import { dateTicks, lineChart } from './chart.js';
import { date, fill, h, how, money, number, percent, shortMoney, table } from './dom.js';
import { loadSpare } from './flip-finder.js';

export async function pointsPage(page, { items, catalogue, getHistory, client, isCurrent }) {
  const today = toDay(Date.now() / 1000);
  const status = h('p', { className: 'status', role: 'status' }, 'Loading points prices…');
  const output = h('div');
  page.append(h('h1', {}, 'Points'), h('p', { className: 'muted' }, 'Use them, hold them or sell them?'), status, output);
  try {
    // The player's own details are extra: the prices are useful without them.
    const [price, points, spare, bars, held] = await Promise.all([
      catalogue.getPointPrice(), getHistory(POINTS), loadSpare({ items, catalogue }),
      client.request('/user/bars').then((body) => body.bars, () => null),
      client.request('/user/money').then((body) => body.money.points, () => null),
    ]);
    if (!isCurrent()) return;
    if (!price) throw new Error('No points are for sale right now. Try again later.');
    status.remove();
    const apr = spare.hurdleApr;
    const rival = spare.against === 'bank' ? 'the bank' : 'your best other option';
    const tests = POINT_HOLDS.days.map((days) => holdTest({ points, days, hurdleDaily: dailyRate(apr, HURDLE_TERM_DAYS), today, years: POINT_HOLDS.years }));
    const main = tests.find((test) => test.days === HURDLE_TERM_DAYS);
    const rank = dearerThan({ points, price, today });
    const xanax = items.find((item) => item.name === 'Xanax')?.marketPrice;
    const energy = energyCosts({ pointPrice: price, refillPoints: REFILL_POINTS, bar: bars?.energy.maximum, xanaxPrice: xanax, xanaxEnergy: XANAX_ENERGY });
    const cheaper = energy.perRefill && energy.perXanax && energy.perRefill < energy.perXanax;
    const hold = main.n > 0 && main.beat / main.n > 0.5;
    const shown = points.filter((row) => row.day >= today - 1826);
    fill(output,
      h('section', { className: 'panel' },
        h('h2', {}, `${money(price)} each`),
        held > 0 && h('p', {}, `Your ${number(held)} points are worth ${shortMoney(held * price)}.`),
        rank && h('p', {}, `That is dearer than on ${Math.round(rank.share * 100)}% of the past year’s days.`),
        h('ul', { className: 'plan' },
          main.n > 0 && h('li', {}, h('strong', {}, hold ? 'Hold: it has usually paid. ' : 'Hold: usually not worth it. '), `Over ${main.days} days, points beat ${rival} in ${main.beat} of ${main.n} past stretches.`),
          energy.perRefill ? h('li', {}, h('strong', {}, cheaper ? 'Use: good value if you want energy. ' : 'Use: Xanax is cheaper energy. '), `A refill costs ${money(energy.refill)} and fills your ${number(bars.energy.maximum)} bar, so ${money(energy.perRefill)} for each energy${energy.perXanax ? `. Xanax works out at ${money(energy.perXanax)}` : ''}.`)
            : h('li', {}, h('strong', {}, 'Use: '), `an energy or nerve refill costs ${money(energy.refill)}. Your key cannot show the size of your bars.`),
          bars && h('li', {}, h('strong', {}, 'Nerve: '), `a refill also costs ${money(energy.refill)}, or ${money(energy.refill / bars.nerve.maximum)} for each of your ${number(bars.nerve.maximum)} nerve. Worth it only if your crimes make more than that.`),
          main.n > 0 && !hold && h('li', {}, h('strong', {}, 'Sell: '), 'any you will not use, and put the money to work.'))),
      h('section', { className: 'panel' },
        h('h2', {}, 'Has holding paid off?'),
        table([
          { label: 'Days held', cell: (test) => String(test.days) },
          { label: 'Typical', num: true, cell: (test) => (test.typical === null ? '–' : percent(test.typical)) },
          { label: 'To beat', num: true, cell: (test) => percent(test.bar) },
          { label: 'Times it did', num: true, cell: (test) => `${test.beat} of ${test.n}` },
        ], tests),
        lineChart({ points: shown.map((row) => ({ day: row.day, value: row.price })), ticks: dateTicks(shown[0].day, today), formatX: date, formatValue: shortMoney, label: 'Daily average points price, last five years', height: 260 }),
        how('points', `Looks back up to ${POINT_HOLDS.years} years in stretches that do not overlap, and compares each with ${percent(apr).slice(1)} a year, which is what ${rival} pays you today. Past rises may not repeat. It assumes points sell without a fee. Refills cost ${REFILL_POINTS} points, once a day each, according to the Torn wiki, and are worth most on an empty bar. Xanax gives ${XANAX_ENERGY} energy, but has a long cooldown and can be overdosed on, which the comparison leaves out.`)),
      h('p', {}, h('a', { href: '#/travel/museum' }, 'See if museum sets are a cheaper way to get points')));
  } catch (error) {
    if (!isCurrent()) return;
    status.className = 'status bad';
    status.textContent = error.message;
  }
}
