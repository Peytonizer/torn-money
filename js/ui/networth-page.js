import { torn } from '../api/torn.js';
import { BANK_RULES, GOAL_YEAR, SALE_FEES } from '../config.js';
import { goalYear, project, reaches, samePace } from '../core/networth.js';
import { toDay } from '../core/series.js';
import { valueStocks } from '../core/spare.js';
import { db } from '../data/db.js';
import { createNetWorth } from '../data/networth.js';
import { loadPosition } from '../data/position.js';
import { loadSettings, saveSettings } from '../data/settings.js';
import { dateTicks, lineChart } from './chart.js';
import { earnersPanel } from './earners-panel.js';
import { amountInput, date, fill, h, shortMoney, table } from './dom.js';

const signed = (value) => `${value > 0 ? '+' : ''}${shortMoney(value)}`;
const tone = (value) => (value > 0 ? 'good' : value < 0 ? 'bad' : '');

export async function netWorthPage(page, { items, catalogue, isCurrent }) {
  const now = Date.now() / 1000;
  const today = toDay(now);
  const { year, firstDay, lastDay } = goalYear(today, GOAL_YEAR);
  // Until the goal year starts there is nothing to measure in it, so compare with this January.
  const sinceDay = firstDay <= today ? firstDay : goalYear(today, 0).firstDay;
  const status = h('p', { className: 'status', role: 'status' }, 'Loading your net worth. The first time takes a little longer.');
  page.append(h('h1', {}, 'Net worth'), status);

  let worth;
  let market;
  let settings = loadSettings();
  let positionProblems = [];
  try {
    if (settings.autoFill) {
      const { position, problems } = await loadPosition({ client: torn, catalogue });
      positionProblems = problems;
      saveSettings({ ...loadSettings(), ...position });
    } else if (settings.deposit && settings.deposit.until <= now) {
      saveSettings({ ...loadSettings(), deposit: null, bankBusy: false });
    }
    settings = loadSettings();
    const [listed, terms, pointPrice, loaded] = await Promise.all([
      catalogue.getStocks(), catalogue.getBankTerms(), catalogue.getPointPrice(),
      createNetWorth({ client: torn, db }).load({ today, firstDay, sinceDay }),
    ]);
    worth = loaded;
    const itemPrices = new Map(items.map((item) => [item.name.toLowerCase(), item.marketPrice]));
    market = { terms, stocks: valueStocks(listed, settings, { itemPrices, pointPrice, fee: SALE_FEES[settings.saleVenue].fee }) };
  } catch (error) {
    if (!isCurrent()) return;
    status.className = 'status bad';
    status.textContent = `${error.message} A custom key needs the user selections basic, networth and personalstats for this page.`;
    return;
  }
  if (!isCurrent()) return;
  status.remove();

  const output = h('div');
  const update = (changes) => {
    settings = { ...loadSettings(), ...changes };
    saveSettings(settings);
    draw();
  };
  const goals = h('section', { className: 'panel' }, h('h2', {}, 'Your goal'),
    h('div', { className: 'controls' },
      h('label', { className: 'field' }, `Target for the end of ${year}`, amountInput({
        value: settings.netWorthTarget || null, label: `Target for the end of ${year}`, placeholder: 'e.g. 10b', blank: 0, onvalue: (netWorthTarget) => update({ netWorthTarget }),
      })),
      h('label', { className: 'field' }, 'Other profit a day', amountInput({
        value: settings.extraPerDay || null, label: 'Other profit a day', placeholder: 'e.g. 5m', blank: 0, onvalue: (extraPerDay) => update({ extraPerDay }),
      }))),
    h('p', { className: 'muted small' }, 'Other profit is what you keep from flips, travel, crimes, wages and so on, after spending. Leave out bank interest and stock payouts, which are already counted.'));
  const verdict = h('p', { role: 'status' });
  goals.append(verdict);
  const breakdown = worth.groups && worth.before && h('section', { className: 'panel' },
    h('h2', {}, `What changed since ${date(sinceDay)}`),
    table([
      { label: 'Part', cell: ([name]) => name },
      { label: 'Then', num: true, cell: ([name]) => shortMoney(worth.before[name]) },
      { label: 'Now', num: true, cell: ([, value]) => shortMoney(value) },
      { label: 'Change', num: true, cell: ([name, value]) => h('span', { className: tone(value - worth.before[name]) }, signed(value - worth.before[name])) },
    ], Object.entries(worth.groups).filter(([name, value]) => value || worth.before[name])),
    h('p', { className: 'muted small' }, 'Moving money, such as from cash into the bank, shows as a fall in one and a rise in the other. Other includes loans, fees and anything Torn does not list separately.'));

  const earning = earnersPanel({ stocks: market.stocks, isCurrent });

  function draw() {
    const inputs = { ...market, total: worth.total, today, lastDay, now, settings, rules: BANK_RULES, bankFigure: worth.bankFigure, extraPerDay: settings.extraPerDay };
    const plan = project(inputs);
    const idle = project({ ...inputs, reinvest: false, extraPerDay: 0 });
    const pace = samePace({ history: worth.history, total: worth.total, today, lastDay });
    const start = worth.history.find((point) => point.day === sinceDay);
    const gained = start && worth.total - start.value;
    const target = settings.netWorthTarget;
    const daysLeft = lastDay - today;

    if (!target) fill(verdict);
    else if (plan.final >= target) {
      const day = reaches(plan.points, target);
      fill(verdict, h('strong', { className: 'good' }, 'On track. '), day === today ? 'You are already there.' : `The estimate passes ${shortMoney(target)} around ${date(day)}.`);
    } else {
      fill(verdict, h('strong', {}, `${shortMoney(target - plan.final)} short. `),
        daysLeft > 0 && `You would need about ${shortMoney((target - plan.final) / daysLeft)} a day${settings.extraPerDay ? ' more' : ' of other profit'} to get there.`);
    }

    const sources = [
      ['Bank interest', plan.gains.bank], ['Stock payouts', plan.gains.stocks], ['Other profit you entered', plan.gains.extra],
    ];
    const chartPoints = [...worth.history, ...plan.points];
    fill(output,
      h('section', { className: 'panel' },
        h('h2', {}, `Estimate: about ${shortMoney(plan.final)} by ${date(lastDay)}`),
        h('dl', { className: 'facts' },
          h('div', {}, h('dt', {}, worth.live ? 'Now' : `On ${date(worth.history.at(-1).day)}`), h('dd', {}, shortMoney(worth.total))),
          gained !== undefined && h('div', {}, h('dt', {}, `Since ${date(sinceDay)}`), h('dd', { className: tone(gained) }, signed(gained))),
          h('div', {}, h('dt', {}, 'Still to come'), h('dd', { className: tone(plan.final - worth.total) }, signed(plan.final - worth.total)))),
        lineChart({
          points: chartPoints, estimateFrom: today, ticks: dateTicks(chartPoints[0].day, lastDay), formatValue: shortMoney,
          formatX: (day) => `${date(day)}${day > today ? ' (estimate)' : ''}`, label: `Net worth, with an estimate to ${date(lastDay)}`,
        }),
        h('p', { className: 'muted small' }, 'Solid is what Torn recorded. Dashed is the estimate.'),
        positionProblems.length > 0 && h('p', { className: 'warn' }, `Some of your position could not be refreshed, so the estimate may use old figures. ${[...new Set(positionProblems)].join(' ')}`),
        !plan.bankKnown && h('p', { className: 'warn' }, 'Your bank deposit is left out, because its end date is unknown. Load it with a Limited key on the Stocks page.'),
        !worth.live && h('p', { className: 'muted' }, `Today's figure needs a Limited key, so this uses the latest daily record. ${worth.problems.join(' ')}`)),
      earning, goals,
      h('section', { className: 'panel' },
        h('h2', {}, 'Where the growth comes from'),
        table([{ label: 'Source', cell: ([name]) => name }, { label: `By ${date(lastDay)}`, num: true, cell: ([, value]) => signed(value) }], sources),
        h('h3', {}, 'Compare with'),
        table([
          { label: 'If you…', cell: ([name]) => name },
          { label: 'You would finish on', num: true, cell: ([, value]) => shortMoney(value) },
        ], [
          ['Follow the plan (the estimate above)', plan.final],
          pace && ['Gain the same each day as over the last year', pace.final],
          ['Collect stock payouts, but never renew the bank or buy more', idle.final],
        ].filter(Boolean)),
        h('h3', {}, 'What this assumes'),
        h('ul', { className: 'plan' },
          h('li', {}, 'Each time a deposit ends, you put everything into the best mix of bank and stock blocks, as on the ', h('a', { href: '#/progress/stocks' }, 'Stocks page'), '.'),
          h('li', {}, 'Bank rates, payouts, item prices and share prices stay as they are today. Nobody can predict those.'),
          plan.shareValue > 0 && h('li', {}, `Share prices are a big unknown: you would hold about ${shortMoney(plan.shareValue)} of them, so a 10% move in their prices changes the result by ${shortMoney(plan.shareValue / 10)}.`),
          settings.rig?.cost && h('li', {}, 'You stay in your oil rig and spend your job points on every deposit.'),
          h('li', {}, plan.upfront ? 'Torn already counts your whole deposit profit in your net worth, so new deposits are treated the same way.' : 'A deposit’s profit counts only once it ends, so one still running at the end of the year adds nothing yet.'),
          h('li', {}, 'Payouts you have not given a value on the Stocks page count for nothing.'))),
      breakdown);
  }
  page.append(output);
  draw();
}
