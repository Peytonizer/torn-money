import { HURDLE_TERM_DAYS, MUSEUM_DAY_BONUS } from '../config.js';
import { dailyRate } from '../core/backtest.js';
import { eventWindow } from '../core/events.js';
import { latest, priceAt, toDay, yearOf } from '../core/series.js';
import { buyFromListings, museumDayTest, resolveSet, setCost, setSeries } from '../core/sets.js';
import { POINTS } from '../data/history.js';
import { loadSettings } from '../data/settings.js';
import { dateTicks, lineChart } from './chart.js';
import { date, h, money, number, percent, select, shortMoney, table } from './dom.js';

const LEADS = [120, 90, 60, 30, 14];
const RANGES = [[365, '1 year'], [1096, '3 years'], [1826, '5 years'], [0, 'All']];
const signed = (value) => h('span', { className: value > 0 ? 'good' : 'bad' }, percent(value));

export async function museumPage(page, { items, events, catalogue, getHistory, client, isCurrent }) {
  const settings = loadSettings();
  const today = toDay(Date.now() / 1000);
  const museumDay = events.find((event) => event.id === 'museum');
  const hurdleDaily = dailyRate(settings.hurdleApr, HURDLE_TERM_DAYS);
  const loading = h('p', { className: 'status', role: 'status' }, 'Loading points price…');
  page.append(h('h1', {}, 'Museum sets and points'),
    h('p', { className: 'muted' }, 'Is a set worth more as points than it costs to buy?'), loading);

  let pointPrice;
  let definitions;
  try {
    [pointPrice, { sets: definitions }] = await Promise.all([
      catalogue.getPointPrice(), fetch('data/sets.json').then((response) => response.json()),
    ]);
  } catch (error) {
    loading.className = 'status bad';
    loading.textContent = error.message;
    return;
  }
  if (!isCurrent()) return;
  if (!pointPrice) {
    loading.className = 'status bad';
    loading.textContent = 'No points are for sale right now, so sets cannot be valued. Try again later.';
    return;
  }
  loading.remove();

  const itemsById = new Map(items.map((item) => [item.id, item]));
  const resolved = definitions.map((set) => ({ set, match: resolveSet(set, itemsById) }));
  const broken = resolved.filter(({ match }) => !match).map(({ set }) => set.name);
  const sets = resolved.filter(({ match }) => match).map(({ match }) => {
    const cost = setCost(match.members);
    const value = match.points * pointPrice;
    return { ...match, cost, value, margin: cost ? value / cost - 1 : null };
  }).sort((a, b) => (b.margin ?? -Infinity) - (a.margin ?? -Infinity));

  let chosen = sets.find((set) => set.id === 'plushies') ?? sets[0];
  const list = h('div');
  const detail = h('div');

  function drawList() {
    list.replaceChildren(table([
      { label: 'Set', cell: (set) => h('button', { className: 'link', onclick: () => { chosen = set; drawList(); drawDetail(); detail.scrollIntoView({ block: 'start' }); } }, set.name) },
      { label: 'Points', num: true, cell: (set) => number(set.points) },
      { label: 'Worth', num: true, cell: (set) => shortMoney(set.value) },
      { label: 'Costs', num: true, cell: (set) => (set.cost ? shortMoney(set.cost) : 'Unknown') },
      { label: 'Profit', num: true, cell: (set) => (set.cost ? shortMoney(set.value - set.cost) : '–') },
      { label: 'Return', num: true, cell: (set) => (set.margin === null ? '–' : signed(set.margin)) },
      { label: 'Return on Museum Day', num: true, cell: (set) => (set.margin === null ? '–' : signed((1 + set.margin) * (1 + MUSEUM_DAY_BONUS) - 1)) },
    ], sets, (set) => ({ 'aria-selected': String(set === chosen) })));
  }

  function drawDetail() {
    const set = chosen;
    const active = () => isCurrent() && chosen === set;
    const quantity = h('input', { type: 'number', min: 1, max: 1000, step: 1, value: set.points >= 100 ? 1 : 10, className: 'short' });
    const liveStatus = h('p', { className: 'status', role: 'status' });
    const live = h('div');
    const testStatus = h('p', { className: 'status', role: 'status' });
    const test = h('div');

    async function checkLive(event) {
      const button = event.currentTarget;
      if (!quantity.reportValidity() || !quantity.value) return;
      const count = Number(quantity.value);
      button.disabled = true;
      liveStatus.className = 'status';
      live.replaceChildren();
      try {
        const rows = [];
        let oldest = Infinity;
        for (const { item, quantity: each } of set.members) {
          liveStatus.textContent = `Checking ${item.name}…`;
          const { itemmarket } = await client.request(`/market/${item.id}/itemmarket`, { limit: 100 });
          if (!active()) return;
          oldest = Math.min(oldest, itemmarket.cache_timestamp);
          // Some artefacts are listed one at a time and carry no amount.
          const listings = itemmarket.listings.map((listing) => ({ price: listing.price, amount: listing.amount ?? 1 }));
          rows.push({ item, wanted: each * count, ...buyFromListings(listings, each * count) });
        }
        const short = rows.filter((row) => row.bought < row.wanted);
        const total = rows.reduce((sum, row) => sum + row.cost, 0);
        const value = count * set.points * pointPrice;
        liveStatus.textContent = '';
        live.replaceChildren(
          short.length
            ? h('p', { className: 'bad' }, `Not enough listed to make ${number(count)}: short of ${short.map((row) => row.item.name).join(', ')}.`)
            : h('p', {}, h('strong', {}, `${number(count)} set${count === 1 ? '' : 's'}: ${money(total)} to buy, ${money(value)} as points. `), signed(value / total - 1)),
          h('p', { className: 'muted small' }, `Item market listings, up to ${Math.max(0, Math.round((Date.now() / 1000 - oldest) / 60))} minutes old. Bazaars may be cheaper.`),
          table([
            { label: 'Item', cell: (row) => row.item.name },
            { label: 'Needed', num: true, cell: (row) => number(row.wanted) },
            { label: 'Average price', num: true, cell: (row) => (row.bought ? money(row.cost / row.bought) : 'None listed') },
            { label: 'Cost', num: true, cell: (row) => money(row.cost) },
          ], rows));
      } catch (error) {
        if (!active()) return;
        liveStatus.className = 'status bad';
        liveStatus.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    }

    async function runTest(event) {
      const button = event.currentTarget;
      button.disabled = true;
      testStatus.className = 'status';
      try {
        const histories = [];
        for (const [i, { item, quantity: each }] of set.members.entries()) {
          testStatus.textContent = `Loading ${item.name} (${i + 1} of ${set.members.length})…`;
          histories.push({ series: await getHistory(item.id), quantity: each });
          if (!active()) return;
        }
        testStatus.textContent = 'Loading points…';
        const points = await getHistory(POINTS);
        if (!active()) return;
        testStatus.textContent = '';
        button.hidden = true;
        drawTest(set, setSeries(histories), points, test);
      } catch (error) {
        if (!active()) return;
        testStatus.className = 'status bad';
        testStatus.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    }

    detail.replaceChildren(h('section', { className: 'panel' },
      h('h2', {}, set.name),
      h('details', {}, h('summary', {}, `What is in it (${set.members.length} item${set.members.length === 1 ? '' : 's'})`),
        table([
          { label: 'Item', cell: ({ item }) => h('a', { href: `#/prices?item=${item.id}&event=museum` }, item.name) },
          { label: 'Needed', num: true, cell: (member) => String(member.quantity) },
          { label: 'Market value each', num: true, cell: ({ item }) => (item.marketPrice ? money(item.marketPrice) : 'Unknown') },
        ], set.members)),
      h('h3', {}, 'What it costs right now'),
      h('div', { className: 'controls' },
        h('label', { className: 'field' }, 'Sets to make', quantity),
        h('button', { className: 'primary', onclick: checkLive }, 'Check listings')),
      liveStatus, live,
      h('h3', {}, 'Does stocking up for Museum Day work?'),
      h('p', { className: 'muted' }, `Sets pay ${MUSEUM_DAY_BONUS * 100}% more points that day. The first run downloads full price histories, which can take about a minute.`),
      h('button', { onclick: runTest }, 'Test past years'),
      testStatus, test));
  }

  function drawTest(set, costs, points, target) {
    let sellAfter = 0;
    let range = 1826;
    const results = h('div');
    const chart = h('div');
    const years = Array.from({ length: settings.lookbackYears + 1 }, (_, i) => yearOf(today) - i);

    function drawResults() {
      const { perYear, summary } = museumDayTest({
        costs, points, event: museumDay, years, leads: LEADS, sellAfter, setPoints: set.points,
        bonus: MUSEUM_DAY_BONUS, hurdleDaily, today,
      });
      const rows = [
        ...perYear.map((row) => ({ label: String(row.year), cells: row.returns.map((value) => (value === null ? '–' : signed(value))) })),
        { label: 'Typical', cells: summary.map((column) => (column.median === null ? '–' : signed(column.median))) },
        { label: 'Years won', cells: summary.map((column) => `${column.wins} of ${column.n}`) },
      ];
      results.replaceChildren(
        perYear.length
          ? table([
            { label: 'Year', cell: (row) => row.label },
            ...LEADS.map((lead, i) => ({ label: `Bought ${lead} days before`, num: true, cell: (row) => row.cells[i] })),
          ], rows)
          : h('p', { className: 'muted' }, 'There are not enough prices to test this set.'),
        h('p', { className: 'muted small' }, `Gain over the bank at ${Math.round(settings.hurdleApr * 1000) / 10}% a year, after swapping sets on Museum Day and selling the points. Assumes the 10% bonus applied every year and points sell without a fee. Every option is shown, so be wary of picking the best column after the fact.`));
    }
    function drawChart() {
      const from = range ? today - range : costs[0]?.day ?? today;
      const shown = [];
      for (let day = from; day <= today; day += 3) {
        const cost = priceAt(costs, day);
        const price = priceAt(points, day);
        shown.push({ day, value: cost && price ? (set.points * price) / cost - 1 : null });
      }
      const bands = [];
      for (let year = yearOf(from); year <= yearOf(today); year++) {
        const { startDay, endDay } = eventWindow(museumDay, year);
        bands.push({ from: startDay, to: endDay });
      }
      chart.replaceChildren(lineChart({
        points: shown, bands, ticks: dateTicks(from, today), formatX: date, formatValue: percent,
        label: `${set.name}: return from swapping for points`, height: 260,
      }));
    }
    target.replaceChildren(
      h('div', { className: 'controls' }, select('Sell the points', [[0, 'On Museum Day'], [14, '14 days later'], [30, '30 days later'], [60, '60 days later']], sellAfter, (value) => { sellAfter = Number(value); drawResults(); })),
      results,
      h('h3', {}, 'Return on a normal day, over time'),
      h('div', { className: 'controls' }, select('Show', RANGES, range, (value) => { range = Number(value); drawChart(); })),
      chart,
      h('p', { className: 'muted small' }, 'Above 0%, a set was worth more as points than it cost. Shaded: Museum Day.'));
    drawResults();
    drawChart();
  }

  const pointsPanel = h('section', { className: 'panel' }, h('h2', {}, 'Points price'), h('p', { className: 'status', role: 'status' }, 'Loading points history…'));
  page.append(
    h('section', { className: 'panel' },
      h('h2', {}, `Points cost ${money(pointPrice)} each`),
      broken.length > 0 && h('p', { className: 'bad' }, `Left out because Torn's item list does not match what was expected: ${broken.join(', ')}.`),
      list,
      h('p', { className: 'muted small' }, 'Costs use Torn\'s average market values, so check listings before buying. You need the museum unlocked, which players report takes the Bachelor of History course.')),
    detail, pointsPanel);
  if (sets.length) {
    drawList();
    drawDetail();
  }

  try {
    const points = await getHistory(POINTS);
    if (!isCurrent()) return;
    const from = today - 1826;
    const shown = points.filter((row) => row.day >= from);
    const bands = [];
    for (let year = yearOf(from); year <= yearOf(today); year++) {
      const { startDay, endDay } = eventWindow(museumDay, year);
      bands.push({ from: startDay, to: endDay });
    }
    const now = latest(points, 'price');
    const yearAgo = priceAt(points, today - 365);
    pointsPanel.replaceChildren(h('h2', {}, 'Points price'),
      now && yearAgo && h('p', {}, `${percent(now.value / yearAgo - 1)} over the past year, against ${percent(settings.hurdleApr)} from the bank.`),
      lineChart({ points: shown.map((row) => ({ day: row.day, value: row.price })), bands, ticks: dateTicks(from, today), formatX: date, formatValue: shortMoney, label: 'Daily average points price', height: 260 }),
      h('p', { className: 'muted small' }, 'Shaded: Museum Day.'));
  } catch (error) {
    if (isCurrent()) pointsPanel.replaceChildren(h('h2', {}, 'Points price'), h('p', { className: 'bad' }, error.message));
  }
}
