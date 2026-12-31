import { HURDLE_TERM_DAYS, SALE_FEES, SCAN_TYPES } from '../config.js';
import { DEFAULT_GRID, backtest, dailyRate, nextTrade } from '../core/backtest.js';
import { eventWindow } from '../core/events.js';
import { maxUnits } from '../core/liquidity.js';
import { latest, median, priceAt, toDay, yearOf } from '../core/series.js';
import { loadSettings } from '../data/settings.js';
import { lineChart } from './chart.js';
import { date, h, itemPicker, money, number, percent, select, shortMoney, table } from './dom.js';

const REQUESTS_PER_NEW_ITEM = 6; // 15 years at 1,000 days a page
const RATING = {
  strong: ['Strong', 'good'], moderate: ['Moderate', 'warn'], weak: ['Weak', 'muted'], none: ['No edge', 'bad'],
};
const RANK = { strong: 3, moderate: 2, weak: 1, none: 0 };

const offsetText = (offset) => {
  if (offset === 0) return 'on day 1';
  const count = Math.abs(offset);
  return `${count} day${count === 1 ? '' : 's'} ${offset < 0 ? 'before' : 'after'} day 1`;
};

/** The event on now, or the next to start. */
function currentEvent(events, today) {
  const upcoming = events.flatMap((event) => [0, 1].map((ahead) => ({ event, ...eventWindow(event, yearOf(today) + ahead) })))
    .filter((window) => window.endDay >= today)
    .sort((a, b) => a.startDay - b.startDay);
  return upcoming[0].event;
}

export function flipsPage(page, { items, events, getHistory, isCurrent }) {
  const settings = loadSettings();
  const today = toDay(Date.now() / 1000);
  const { fee } = SALE_FEES[settings.saleVenue];
  const hurdleDaily = dailyRate(settings.hurdleApr, HURDLE_TERM_DAYS);
  const years = Array.from({ length: settings.lookbackYears + 1 }, (_, i) => yearOf(today) - settings.lookbackYears + i);
  const byName = new Map(items.map((item) => [item.name, item]));

  let event = currentEvent(events, today);
  let results = new Map(); // item id to row
  let selected = null;
  let sort = 'confidence';
  let run = 0; // bumping this stops whatever scan is in progress

  const status = h('p', { className: 'status', role: 'status' });
  const hypothesis = h('p', { className: 'muted' });
  const list = h('div');
  const detail = h('div');
  const stop = h('button', { hidden: true, onclick: () => { run++; stop.hidden = true; status.textContent = 'Stopped. Results so far are below.'; } }, 'Stop');
  let scanType = 'Collectible';

  function evaluate(item, series) {
    const result = backtest({ series, event, years, fee, hurdleDaily, today });
    if (result.status !== 'ok') return { item, series, result };
    // Testing hundreds of items guarantees some lucky ones, so an item that was not predicted in
    // advance cannot be rated strong.
    const predicted = event.itemNames.includes(item.name);
    const confidence = result.confidence === 'strong' && !predicted ? 'moderate' : result.confidence;
    const price = latest(series, 'price')?.value ?? 0;
    const units = maxUnits(latest(series, 'circulation')?.value, settings.liquidityCap);
    return {
      item, series, result, predicted, confidence, price, units,
      stake: units * price,
      extra: units * price * result.medianExcess,
      next: result.suggested && nextTrade(event, result.suggested, today),
    };
  }

  function drawDetail() {
    const row = results.get(selected);
    if (!row) { detail.replaceChildren(); return; }
    const { item, series, result } = row;
    const heading = h('h2', {}, `${item.name} around ${event.name}`);
    if (result.status !== 'ok') {
      detail.replaceChildren(h('section', { className: 'panel' }, heading,
        h('p', {}, `Only ${result.n} usable year${result.n === 1 ? '' : 's'}. At least 3 are needed to say anything.`)));
      return;
    }
    // Each year is scaled to its own average first, so an expensive year cannot dominate the shape.
    const profiles = years.map((year) => {
      const { startDay } = eventWindow(event, year);
      const points = [];
      for (let offset = DEFAULT_GRID.buyFrom; offset <= DEFAULT_GRID.sellTo; offset += 3) {
        points.push(startDay + offset > today ? null : priceAt(series, startDay + offset));
      }
      const known = points.filter((value) => value !== null);
      if (known.length < points.length * 0.8) return null; // a part-year average would skew it
      const average = known.reduce((sum, value) => sum + value, 0) / known.length;
      return points.map((value) => (value === null ? null : value / average));
    }).filter(Boolean);
    const shape = [];
    for (let i = 0, offset = DEFAULT_GRID.buyFrom; offset <= DEFAULT_GRID.sellTo; i++, offset += 3) {
      shape.push({ day: offset, value: median(profiles.map((profile) => profile[i]).filter((value) => value !== null)) });
    }
    const thisYear = eventWindow(event, yearOf(today));
    const [label, tone] = RATING[row.confidence];
    const fact = (term, value, className = '') => h('div', {}, h('dt', {}, term), h('dd', { className }, value));
    detail.replaceChildren(h('section', { className: 'panel' }, heading,
      h('dl', { className: 'facts' },
        fact('Evidence', label, tone),
        fact('Typical gain over the bank', percent(result.medianExcess)),
        fact('Beat the bank in', `${Math.round(result.hitRate * result.n)} of ${result.n} years`),
        fact('Worst year, after fees', percent(result.worst)),
        fact('Better than other times of year', result.placeboPct === null ? 'Unknown' : `${Math.round(result.placeboPct * 100)}% of them`),
        fact('Largest suggested position', `${number(row.units)} units, ${shortMoney(row.stake)}`)),
      row.confidence !== 'none' && row.next && h('p', {},
        h('strong', {}, 'Dates to try next: '),
        `buy around ${date(row.next.buyDay)}, sell around ${date(row.next.sellDay)} `,
        `(${offsetText(result.suggested.buyOffset)}, then ${offsetText(result.suggested.sellOffset)}).`),
      !row.predicted && h('p', { className: 'muted small' }, 'This item was not predicted in advance, so its rating is capped at Moderate. Testing many items always turns up some lucky ones.'),
      h('h3', {}, 'Typical price through the season'),
      lineChart({
        points: shape,
        bands: [{ from: 0, to: thisYear.endDay - thisYear.startDay }],
        ticks: (window.innerWidth < 600 ? [-120, 0, 120, 240] : [-180, -120, -60, 0, 60, 120, 180, 240]).map((day) => [day, day === 0 ? 'Day 1' : `${day > 0 ? '+' : '−'}${Math.abs(day)}`]),
        formatValue: (value) => `${Math.round(value * 100)}%`,
        formatX: (day) => (day === 0 ? 'Day 1' : `${Math.abs(day)} days ${day < 0 ? 'before' : 'after'}`),
        label: `${item.name} median price around ${event.name}, as a percentage of its average`,
        height: 260,
      }),
      h('p', { className: 'muted small' }, `100% is the item's average over the period. The line is the median of ${profiles.length} full years. Shaded: the event.`),
      h('h3', {}, 'Every year tested'),
      h('p', { className: 'muted small' }, 'Each year uses dates picked from the other years only, so these are not hand-picked results.'),
      table([
        { label: 'Year', cell: (entry) => String(entry.year) },
        { label: 'Bought', num: true, cell: (entry) => date(entry.buyDay) },
        { label: 'Price', num: true, cell: (entry) => money(entry.buy) },
        { label: 'Sold', num: true, cell: (entry) => date(entry.sellDay) },
        { label: 'Price', num: true, cell: (entry) => money(entry.sell) },
        { label: 'After fees', num: true, cell: (entry) => percent(entry.netReturn) },
        { label: 'Against the bank', num: true, cell: (entry) => h('span', { className: entry.excess > 0 ? 'good' : 'bad' }, percent(entry.excess)) },
      ], result.perYear),
      h('p', {}, h('a', { href: `#/prices?item=${item.id}&event=${event.id}` }, `Full price history for ${item.name}`))));
  }

  function drawList() {
    const rows = [...results.values()].filter((row) => row.result.status === 'ok');
    const skipped = results.size - rows.length;
    rows.sort((a, b) => (sort === 'extra' ? b.extra - a.extra
      : sort === 'edge' ? b.result.medianExcess - a.result.medianExcess
        : RANK[b.confidence] - RANK[a.confidence] || b.result.medianExcess - a.result.medianExcess));
    const shown = rows.slice(0, 50);
    list.replaceChildren(
      shown.length ? table([
        { label: 'Item', cell: (row) => h('button', { className: 'link', onclick: () => { selected = row.item.id; drawList(); drawDetail(); detail.scrollIntoView({ block: 'start' }); } }, row.item.name) },
        { label: 'Evidence', cell: (row) => h('span', { className: RATING[row.confidence][1] }, RATING[row.confidence][0]) },
        { label: 'Typical gain over the bank', num: true, cell: (row) => percent(row.result.medianExcess) },
        { label: 'Years won', num: true, cell: (row) => `${Math.round(row.result.hitRate * row.result.n)} of ${row.result.n}` },
        { label: 'Worst year', num: true, cell: (row) => percent(row.result.worst) },
        { label: 'Next buy', num: true, cell: (row) => (row.confidence !== 'none' && row.next ? date(row.next.buyDay) : '–') },
        { label: 'Next sell', num: true, cell: (row) => (row.confidence !== 'none' && row.next ? date(row.next.sellDay) : '–') },
        { label: 'Extra profit at largest position', num: true, cell: (row) => shortMoney(row.extra) },
      ], shown, (row) => ({ 'aria-selected': String(row.item.id === selected) })) : '',
      h('p', { className: 'muted small' }, [
        rows.length > shown.length && `Showing the top 50 of ${rows.length}.`,
        skipped > 0 && `${skipped} item${skipped === 1 ? '' : 's'} left out: fewer than 3 usable years.`,
      ].filter(Boolean).join(' ')),
    );
  }

  async function testItems(targets, focus = false) {
    const mine = ++run;
    const active = () => mine === run && isCurrent();
    stop.hidden = targets.length < 2;
    status.className = 'status';
    let failures = 0;
    for (const [i, item] of targets.entries()) {
      status.textContent = `Testing ${item.name} (${i + 1} of ${targets.length})…`;
      try {
        const series = await getHistory(item.id);
        if (!active()) return;
        results.set(item.id, evaluate(item, series));
      } catch (error) {
        if (!active()) return;
        // An API error with a code will hit every later item too, except 6, which is about this item.
        if (error.code && error.code !== 6) {
          status.className = 'status bad';
          status.textContent = error.message;
          stop.hidden = true;
          drawList();
          return;
        }
        failures++;
      }
      if (i % 5 === 0 || i === targets.length - 1) {
        drawList();
        await new Promise((resolve) => setTimeout(resolve)); // let the browser paint
        if (!active()) return;
      }
    }
    stop.hidden = true;
    status.textContent = `Tested ${targets.length} item${targets.length === 1 ? '' : 's'}.${failures ? ` ${failures} could not be loaded; run it again to retry.` : ''}`;
    if (focus) { selected = targets[0].id; drawList(); drawDetail(); }
  }

  function openEvent() {
    run++;
    results = new Map();
    selected = null;
    stop.hidden = true;
    status.className = 'status';
    status.textContent = '';
    detail.replaceChildren();
    list.replaceChildren();
    const years = [yearOf(today) - 1, yearOf(today), yearOf(today) + 1].map((year) => eventWindow(event, year));
    const next = years.find((window) => window.endDay >= today);
    const when = next.startDay <= today ? `On now, until ${date(next.endDay)}.` : `Next: ${date(next.startDay)}.`;
    hypothesis.textContent = `${when} ${event.hypothesis}`;
    const predicted = event.itemNames.map((name) => byName.get(name)).filter(Boolean);
    if (predicted.length) testItems(predicted, true);
  }

  const scanNote = h('p', { className: 'muted small' });
  const scanTargets = () => items.filter((item) => (scanType === 'all' ? SCAN_TYPES.includes(item.type) : item.type === scanType));
  function describeScan() {
    const count = scanTargets().length;
    const minutes = Math.ceil((count * REQUESTS_PER_NEW_ITEM) / 80);
    scanNote.textContent = `${count} items. The first scan downloads their full history, which takes up to ${minutes} minute${minutes === 1 ? '' : 's'} at Torn's request limit. After that it is much faster. Keep this page open.`;
  }

  page.append(
    h('h1', {}, 'Seasonal flips'),
    h('p', { className: 'muted' }, `Would buying around an event and selling later have beaten the bank? Tested on the last ${settings.lookbackYears} years, selling via ${SALE_FEES[settings.saleVenue].label.toLowerCase()}, against a ${Math.round(settings.hurdleApr * 1000) / 10}% yearly return. `,
      h('a', { href: '#/settings' }, 'Change these')),
    h('section', { className: 'panel' },
      h('div', { className: 'controls' },
        select('Event', events.map((entry) => [entry.id, entry.name]), event.id, (id) => { event = events.find((entry) => entry.id === id); openEvent(); }),
        itemPicker(items, (item) => testItems([item], true)),
        select('Scan for ideas', [...SCAN_TYPES.map((type) => [type, type]), ['all', 'Everything above']], scanType, (type) => { scanType = type; describeScan(); }),
        h('button', { className: 'primary', onclick: () => testItems(scanTargets()) }, 'Scan'),
        stop),
      scanNote, hypothesis, status),
    h('section', { className: 'panel' },
      h('div', { className: 'controls' }, h('h2', {}, 'Results'),
        select('Sort by', [['confidence', 'Evidence'], ['edge', 'Gain over the bank'], ['extra', 'Extra profit']], sort, (value) => { sort = value; drawList(); })),
      list),
    detail);
  describeScan();
  openEvent();
}
