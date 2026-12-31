import { FLY_METHODS } from '../config.js';
import { loadSettings, saveSettings } from '../data/settings.js';
import { fill, h, money, number, select, shortMoney, table } from './dom.js';
import { venueSelect, venueTip } from './venue.js';
import { currentTrips, departure, describeBag, hours, refreshTraveller } from './trips.js';

const ORDERS = {
  hour: ['Profit per hour', (trip) => trip.perHour],
  trip: ['Profit per trip', (trip) => trip.profit],
  full: ['Profit if shelves are full', (trip) => trip.full.profit],
};

export async function travelPage(page, { items, reload, isCurrent }) {
  let order = 'hour';
  const controls = h('div');
  const output = h('div', {}, h('p', { className: 'muted', role: 'status' }, 'Loading foreign stock…'));
  page.append(h('h1', {}, 'Travel'), h('p', { className: 'muted' }, 'What each flight could earn, and when to leave so there is stock when you land.'),
    h('section', { className: 'panel' }, controls), output);

  function change(changes) {
    const settings = loadSettings();
    saveSettings({ ...settings, travel: { ...settings.travel, ...changes } });
    drawControls();
    draw();
  }

  function drawControls() {
    const { travel, autoFill } = loadSettings();
    const capacity = h('input', { type: 'number', min: 1, max: 200, step: 1, value: travel.capacity });
    capacity.addEventListener('change', () => {
      if (capacity.value && capacity.reportValidity()) change({ capacity: Number(capacity.value), edited: true });
    });
    const book = h('input', { type: 'checkbox', checked: travel.book, onchange: () => change({ book: book.checked }) });
    fill(controls,
      h('div', { className: 'controls' },
        select('How you fly', Object.entries(FLY_METHODS).map(([key, method]) => [key, method.label]), travel.method,
          // The base limit changes with the flight type; perks on top of it do not.
          (method) => change({ method, edited: true, capacity: Math.max(1, travel.capacity + FLY_METHODS[method].capacity - FLY_METHODS[travel.method].capacity) })),
        h('label', { className: 'field' }, 'Items you can carry', capacity),
        venueSelect(reload),
        select('Sort by', Object.entries(ORDERS).map(([key, [label]]) => [key, label]), order, (value) => { order = value; draw(); }),
        autoFill && travel.edited && h('button', { onclick: async () => {
          change({ edited: false });
          await refreshTraveller();
          if (isCurrent()) { drawControls(); draw(); }
        } }, 'Use Torn’s values')),
      h('label', { className: 'check' }, book, 'I have read “Mailing Yourself Abroad” (25% faster for 31 days)'),
      h('p', { className: 'muted small' }, 'Check the carry limit against Torn’s travel page. It should include your suitcase, faction, job and book.'));
  }

  async function draw() {
    let trips;
    try {
      trips = await currentTrips(items);
    } catch (error) {
      if (isCurrent()) fill(output, h('p', { className: 'bad', role: 'status' }, error.message));
      return;
    }
    if (!isCurrent()) return;
    trips.sort((a, b) => ORDERS[order][1](b) - ORDERS[order][1](a));
    const { cash } = loadSettings();
    fill(output, h('section', { className: 'panel' }, h('h2', {}, 'Where to fly'),
      cash > 0 && h('p', {}, `Only counts what you can buy with your ${shortMoney(cash)} cash.`),
      trips[0]?.sales > 0 && venueTip(trips[0].sales, `the ${trips[0].country} trip`),
      table([
        { label: 'Country', cell: (trip) => trip.country },
        { label: 'Buy', cell: (trip) => (trip.bag.length ? describeBag(trip.bag) : 'Nothing worth buying in stock') },
        { label: 'Leave', num: true, cell: (trip) => h('span', { className: departure(trip).tone }, departure(trip).short) },
        { label: 'Chance of stock on landing', num: true, cell: (trip) => (trip.landing
          ? `${departure(trip).odds}${trip.landing.delay ? ` (${departure({ ...trip, landing: { ...trip.landing, delay: 0, chance: trip.landing.chanceNow } }).odds} if you left now)` : ''}` : 'Unknown') },
        { label: 'If it is gone', num: true, cell: (trip) => trip.landing?.backup?.name ?? 'No good backup' },
        { label: 'Take with you', num: true, cell: (trip) => shortMoney(trip.cost) },
        { label: 'Round trip', num: true, cell: (trip) => hours(trip.minutes) },
        { label: 'Likely profit per hour', num: true, cell: (trip) => h('strong', { className: trip.perHour > 0 ? 'good' : 'bad' }, money(trip.perHour)) },
        { label: 'Profit if it is there', num: true, cell: (trip) => money(trip.profit) },
        { label: 'If shelves are full', num: true, cell: (trip) => (trip.full.bag.length ? `${money(trip.full.profit)}: ${describeBag(trip.full.bag)}` : 'No profit') },
        { label: 'Stock seen', num: true, cell: (trip) => h('span', { className: trip.thin ? 'warn' : '' }, `${number(trip.ageMinutes)} min ago${trip.thin ? ', running low' : ''}`) },
      ], trips, undefined, { cards: true }),
      trips.every((trip) => !trip.landing) && h('p', { className: 'warn' }, 'Restock forecasts are unavailable now, so this shows today’s shelves only.'),
      h('p', { className: 'muted small' }, 'Likely profit per hour allows for empty shelves and for any wait before you leave. Chances come from how fast each shelf has been selling and how long it stays empty. In a five-day check, stock was there about nine times in ten when this said to leave now, but nothing is certain: look again just before you fly. Landings more than three hours away are marked “roughly”, because shelves are hard to predict that far ahead. “Running low” means fewer than ten loads like yours are left. Profit is after the sale fee and any fare, using Torn’s average prices.'),
      h('p', { className: 'muted small' }, 'Weapons and armour are left out because their value depends on their stats. Foreign stock comes from players through ', h('a', { href: 'https://yata.yt', rel: 'noopener' }, 'YATA'), ', and restock habits from ', h('a', { href: 'https://github.com/russianrob/torn-foreign-restock', rel: 'noopener' }, 'russianrob'), '.')));
  }

  drawControls();
  await refreshTraveller();
  if (!isCurrent()) return;
  drawControls();
  await draw();
}
