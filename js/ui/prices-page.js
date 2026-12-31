import { eventWindow } from '../core/events.js';
import { latest, priceAt, toDay, yearOf } from '../core/series.js';
import { dateTicks, lineChart } from './chart.js';
import { date, h, itemPicker, money, number, percent, select, shortMoney, table } from './dom.js';

const RANGES = [[365, '1 year'], [1096, '3 years'], [1826, '5 years'], [0, 'All']];
const CHECKPOINTS = [-60, -30, 0, 30, 60, 90];

export function pricesPage(page, { items, events, getHistory, params, isCurrent }) {
  const today = toDay(Date.now() / 1000);
  let item = items.find((candidate) => String(candidate.id) === params.get('item')) ?? null;
  let event = events.find((candidate) => candidate.id === params.get('event')) ?? events.at(-1);
  let range = 1096;
  let series = null;
  let request = 0;
  const status = h('p', { className: 'status', role: 'status' });
  const output = h('div');

  function draw() {
    if (!series) return;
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
        h('h2', {}, item.name),
        h('dl', { className: 'facts' },
          h('div', {}, h('dt', {}, now ? `Average price, ${date(now.day)}` : 'Average price'), h('dd', {}, now ? money(now.value) : 'No sales')),
          h('div', {}, h('dt', {}, 'Change over a year'), h('dd', {}, now && yearAgo ? percent(now.value / yearAgo - 1) : 'Unknown')),
          h('div', {}, h('dt', {}, 'Units in the game'), h('dd', {}, circulation ? number(circulation.value) : 'Unknown'))),
        h('h3', {}, 'Daily average price'),
        chart('price', `${item.name} daily average price`, shortMoney, 320),
        h('p', { className: 'muted small' }, `Shaded: ${event.name}.`),
        h('h3', {}, 'Units in the game'),
        chart('circulation', `${item.name} units in circulation`, (value) => new Intl.NumberFormat('en-AU', { notation: 'compact', maximumSignificantDigits: 5 }).format(value), 180)),
      h('section', { className: 'panel' },
        h('h2', {}, `Price around ${event.name}, by year`),
        table([
          { label: 'Year', cell: (row) => String(row.year) },
          ...CHECKPOINTS.map((offset, i) => ({
            label: offset === 0 ? 'First day' : `${Math.abs(offset)} days ${offset < 0 ? 'before' : 'after'}`,
            num: true,
            cell: (row) => (row.prices[i] === null ? '–' : money(row.prices[i])),
          })),
        ], years)),
    );
  }

  async function load() {
    if (!item) return;
    const mine = ++request;
    history.replaceState(null, '', `#/prices?item=${item.id}&event=${event.id}`);
    status.className = 'status';
    status.textContent = `Loading ${item.name}…`;
    try {
      const rows = await getHistory(item.id);
      if (mine !== request || !isCurrent()) return;
      series = rows;
      status.textContent = rows.length ? '' : `Torn has no price history for ${item.name}.`;
      if (rows.length) draw();
      else output.replaceChildren();
    } catch (error) {
      if (mine !== request || !isCurrent()) return;
      status.className = 'status bad';
      status.textContent = error.message;
    }
  }

  page.append(
    h('h1', {}, 'Prices'),
    h('p', { className: 'muted' }, 'Daily average sale prices from Torn, with events marked.'),
    h('div', { className: 'controls' },
      itemPicker(items, (picked) => { item = picked; load(); }, item),
      select('Event to mark', events.map((entry) => [entry.id, entry.name]), event.id, (id) => {
        event = events.find((entry) => entry.id === id);
        if (item) history.replaceState(null, '', `#/prices?item=${item.id}&event=${event.id}`);
        draw();
      }),
      select('Show', RANGES, range, (value) => { range = Number(value); draw(); })),
    status, output);
  load();
}
