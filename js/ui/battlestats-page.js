import { torn } from '../api/torn.js';
import { BATTLE_MODELS, BATTLE_SAMPLING, BATTLE_TARGETS, GOAL_YEAR } from '../config.js';
import { STATS, chooseModel, daysUntil, growth } from '../core/battlestats.js';
import { goalYear } from '../core/networth.js';
import { toDay } from '../core/series.js';
import { loadBattleStats } from '../data/battlestats.js';
import { db } from '../data/db.js';
import { loadSettings, saveSettings } from '../data/settings.js';
import { dateTicks, lineChart } from './chart.js';
import { amountInput, date, fill, h, shortNumber, table } from './dom.js';

const NAMES = { strength: 'Strength', defense: 'Defence', speed: 'Speed', dexterity: 'Dexterity', total: 'Total' };
const withTotal = (point) => ({ ...point, total: STATS.reduce((sum, stat) => sum + point[stat], 0) });

export async function battleStatsPage(page, { isCurrent }) {
  const today = toDay(Date.now() / 1000);
  const { lastDay } = goalYear(today, GOAL_YEAR);
  const status = h('p', { className: 'status', role: 'status' }, 'Loading your battle stats. The first time takes a little longer.');
  page.append(h('h1', {}, 'Battle stats'), h('p', { className: 'muted' }, 'Where your own stats could be, if you keep training the way you have been.'), status);

  let found;
  try {
    found = await loadBattleStats({ client: torn, db, today, sampling: BATTLE_SAMPLING });
  } catch (error) {
    if (!isCurrent()) return;
    status.className = 'status bad';
    status.textContent = `${error.message} This page needs a Limited key, or a custom key with the user selections basic, battlestats and personalstats.`;
    return;
  }
  if (!isCurrent()) return;
  const { points, problems } = found;
  if (points.length < 2 || points.at(-1).day - points[0].day < BATTLE_SAMPLING.step) {
    status.className = 'status bad';
    status.textContent = `Torn gave too few past records to project from. This page needs a Limited key. ${problems.join(' ')}`;
    return;
  }
  status.remove();

  const history = points.map(withTotal);
  const now = history.at(-1);
  const choice = chooseModel(points, { models: BATTLE_MODELS, ...BATTLE_SAMPLING });
  const forecast = growth(points, now.day, choice.model);
  const until = (day) => forecast(day - now.day);
  const end = until(lastDay);
  const path = [];
  for (let day = now.day + 7; day < lastDay; day += 7) path.push({ day, value: until(day).total });
  path.push({ day: lastDay, value: end.total });
  const chartPoints = [...history.map(({ day, total }) => ({ day, value: total })), ...path];
  const arrives = (stat, target) => {
    const days = daysUntil(forecast, stat, target);
    return days === null ? 'Over three years away' : date(now.day + days);
  };
  const earlier = [30, 90, 182].map((days) => ({ day: today + days, label: `In ${days === 182 ? 'six months' : `${days} days`}` }));

  const answer = h('p', { role: 'status' });
  function drawTarget() {
    const { battleTarget } = loadSettings();
    fill(answer, battleTarget > 0 && (now.total >= battleTarget ? 'You are already there.' : `You would reach ${shortNumber(battleTarget)} total: ${arrives('total', battleTarget)}.`));
  }
  drawTarget();

  page.append(
    h('section', { className: 'panel' },
      h('h2', {}, `Estimate: about ${shortNumber(end.total)} total by ${date(lastDay)}`),
      h('dl', { className: 'facts' },
        h('div', {}, h('dt', {}, found.live ? 'Now' : `On ${date(now.day)}`), h('dd', {}, shortNumber(now.total))),
        h('div', {}, h('dt', {}, 'Recent gain a day'), h('dd', {}, shortNumber(until(now.day + 1).total - now.total))),
        h('div', {}, h('dt', {}, 'Still to come'), h('dd', {}, shortNumber(end.total - now.total)))),
      lineChart({
        points: chartPoints, estimateFrom: now.day, ticks: dateTicks(chartPoints[0].day, lastDay), formatValue: shortNumber,
        formatX: (day) => `${date(day)}${day > now.day ? ' (estimate)' : ''}`, label: `Total battle stats, with an estimate to ${date(lastDay)}`,
      }),
      h('p', { className: 'muted small' }, 'Solid is what Torn recorded. Dashed is the estimate.'),
      h('p', {}, h('strong', {}, 'How far to trust it: '), choice.miss === null
        ? `there is too little history to test it, so it simply carries on ${choice.model.label}.`
        : `it carries on ${choice.model.label}. Tested on ${choice.checks} past dates, looking six months ahead, its guess at how much you would gain was off by about ${Math.round(choice.miss * 100)}%.`),
      problems.length > 0 && h('p', { className: 'warn' }, `Some records could not be loaded. ${problems.join(' ')}`)),
    h('section', { className: 'panel' }, h('h2', {}, 'Each stat'),
      table([
        { label: 'Stat', cell: (stat) => NAMES[stat] },
        { label: 'Now', num: true, cell: (stat) => shortNumber(now[stat]) },
        ...earlier.map(({ day, label }) => ({ label, num: true, cell: (stat) => shortNumber(until(day)[stat]) })),
        { label: date(lastDay), num: true, cell: (stat) => shortNumber(end[stat]) },
      ], [...STATS, 'total'])),
    h('section', { className: 'panel' }, h('h2', {}, 'When you could get there'),
      h('div', { className: 'controls' }, h('label', { className: 'field' }, 'Your target for total stats', amountInput({
        value: loadSettings().battleTarget || null, label: 'Your target for total stats', placeholder: 'e.g. 500m', blank: 0,
        onvalue: (battleTarget) => { saveSettings({ ...loadSettings(), battleTarget }); drawTarget(); },
      }))), answer,
      table([
        { label: 'Next honour', cell: (row) => row.name },
        { label: 'Needs', num: true, cell: (row) => `${shortNumber(row.target)} ${NAMES[row.stat].toLowerCase()}` },
        { label: 'Around', num: true, cell: (row) => arrives(row.stat, row.target) },
      ], Object.entries(BATTLE_TARGETS).flatMap(([stat, targets]) => {
        const next = targets.find(([, target]) => target > now[stat]);
        return next ? [{ stat, name: next[0], target: next[1] }] : [];
      })),
      h('p', { className: 'muted small' }, 'This only knows your past gains. New gyms, happy jumps, drugs, faction perks, merits, time off, or a change in which stat you train will all move these dates. Beyond six months the estimate has not been tested.')));
}
