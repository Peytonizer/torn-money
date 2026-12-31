import { FLY_METHODS, SALE_FEES } from '../config.js';
import { getListPrice, hasListPrice } from '../data/selling.js';
import { loadSettings, saveSettings } from '../data/settings.js';
import { fill, h, money, number, percent, select, shortMoney, table } from './dom.js';
import { venueSelect, venueTip } from './venue.js';
import { currentTrips, departure, describeBag, hours, refreshTraveller } from './trips.js';

const PAUSE_MS = 1000; // weav3r.dev is free, so it is asked gently

const ORDERS = {
  hour: ['Profit per hour', (trip) => trip.perHour],
  trip: ['Profit per trip', (trip) => trip.profit],
  full: ['Profit if shelves are full', (trip) => trip.full.profit],
};

export async function travelPage(page, { items, client, reload, isCurrent }) {
  let drawing = 0;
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

  /** Fills in live selling prices one at a time, since the table is useful before they arrive. */
  async function showPrices(trips, cells, mine) {
    const { saleVenue } = loadSettings();
    const { fee } = SALE_FEES[saleVenue];
    const byId = new Map(items.map((item) => [item.id, item]));
    const quotes = new Map();
    const wanted = [...new Set(trips.flatMap((trip) => trip.bag.map((good) => good.id)))];
    let problem = null;
    function update() {
      for (const trip of trips) {
        const { price, profit } = cells.get(trip);
        if (!trip.bag.length) continue;
        fill(price, trip.bag.map((good) => {
          const quote = quotes.get(good.id);
          const name = trip.bag.length > 1 ? `${good.name}: ` : '';
          if (!quote) return h('div', {}, `${name}${problem ? 'Not available' : 'Checking…'}`);
          const gap = quote.price / quote.average - 1;
          return h('div', {}, name, h('strong', {}, money(quote.price)), h('div', { className: `small ${gap < -0.05 ? 'warn' : 'muted'}` },
            quote.listed ? `${Math.abs(gap) < 0.005 ? 'same as' : `${percent(gap)} against`} the ${money(quote.average)} average` : 'the average, as nobody is selling'));
        }));
        if (trip.bag.every((good) => quotes.has(good.id))) {
          const live = trip.bag.reduce((sum, good) => sum + good.units * (quotes.get(good.id).price - good.price) * (1 - fee), trip.profit);
          fill(profit, h('strong', { className: live > 0 ? 'good' : 'bad' }, money(live)));
        } else fill(profit, problem ? 'Not available' : 'Checking…');
      }
    }
    update();
    for (const [i, id] of wanted.entries()) {
      const ready = hasListPrice(id, saleVenue);
      try {
        quotes.set(id, await getListPrice({ client, item: byId.get(id), saleVenue }));
      } catch (error) {
        problem = error.message; // the next one would most likely fail too
      }
      if (!isCurrent() || mine !== drawing) return;
      update();
      if (problem) { priceNote.textContent = `Selling prices stopped loading. ${problem}`; return; }
      if (!ready && i < wanted.length - 1) await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
      if (!isCurrent() || mine !== drawing) return;
    }
  }
  const priceNote = h('p', { className: 'warn', role: 'status' });

  async function draw() {
    const mine = ++drawing;
    priceNote.textContent = '';
    let trips;
    try {
      trips = await currentTrips(items);
    } catch (error) {
      if (isCurrent()) fill(output, h('p', { className: 'bad', role: 'status' }, error.message));
      return;
    }
    if (!isCurrent() || mine !== drawing) return;
    const cells = new Map(trips.map((trip) => [trip, { price: h('div', {}, '–'), profit: h('span', {}, '–') }]));
    const inBazaar = loadSettings().saleVenue === 'bazaar';
    trips.sort((a, b) => ORDERS[order][1](b) - ORDERS[order][1](a));
    const { cash } = loadSettings();
    fill(output, h('section', { className: 'panel' }, h('h2', {}, 'Where to fly'),
      cash > 0 && h('p', {}, `Only counts what you can buy with your ${shortMoney(cash)} cash.`),
      trips[0]?.sales > 0 && venueTip(trips[0].sales, `the ${trips[0].country} trip`),
      table([
        { label: 'Country', cell: (trip) => trip.country },
        { label: 'Buy', cell: (trip) => (trip.bag.length ? describeBag(trip.bag) : 'Nothing worth buying in stock') },
        { label: inBazaar ? 'List in your bazaar at' : 'List on the item market at', num: true, cell: (trip) => cells.get(trip).price },
        { label: 'Profit at that price', num: true, cell: (trip) => cells.get(trip).profit },
        { label: 'Leave', num: true, cell: (trip) => h('span', { className: departure(trip).tone }, departure(trip).short) },
        { label: 'Chance of stock on landing', num: true, cell: (trip) => (trip.landing
          ? `${departure(trip).odds}${trip.landing.delay ? ` (${departure({ ...trip, landing: { ...trip.landing, delay: 0, chance: trip.landing.chanceNow } }).odds} if you left now)` : ''}` : 'Unknown') },
        { label: 'If it is gone', num: true, cell: (trip) => trip.landing?.backup?.name ?? 'No good backup' },
        { label: 'Take with you', num: true, cell: (trip) => shortMoney(trip.cost) },
        { label: 'Round trip', num: true, cell: (trip) => hours(trip.minutes) },
        { label: 'Likely profit per hour', num: true, cell: (trip) => h('strong', { className: trip.perHour > 0 ? 'good' : 'bad' }, money(trip.perHour)) },
        { label: 'Profit at average price', num: true, cell: (trip) => money(trip.profit) },
        { label: 'If shelves are full', num: true, cell: (trip) => (trip.full.bag.length ? `${money(trip.full.profit)}: ${describeBag(trip.full.bag)}` : 'No profit') },
        { label: 'Stock seen', num: true, cell: (trip) => h('span', { className: trip.thin ? 'warn' : '' }, `${number(trip.ageMinutes)} min ago${trip.thin ? ', running low' : ''}`) },
      ], trips, undefined, { cards: true }),
      priceNote,
      h('p', { className: 'muted small' }, inBazaar
        ? 'The listing price is $1 under today’s competition: bazaar listings, looking past the ten cheapest units, and never above the cheapest item market listing. It is not an average.'
        : 'The listing price is $1 under the cheapest item market listing now. It is not an average. The item market figure can be an hour old.', ' Prices can move while you fly, so check again when you land. The order of countries still uses average prices, because one odd listing should not decide where you go.'),
      trips.every((trip) => !trip.landing) && h('p', { className: 'warn' }, 'Restock forecasts are unavailable now, so this shows today’s shelves only.'),
      h('p', { className: 'muted small' }, 'Likely profit per hour allows for empty shelves and for any wait before you leave. Chances come from how fast each shelf has been selling and how long it stays empty. In a five-day check, stock was there about nine times in ten when this said to leave now, but nothing is certain: look again just before you fly. Landings more than three hours away are marked “roughly”, because shelves are hard to predict that far ahead. “Running low” means fewer than ten loads like yours are left. Profit is after the sale fee and any fare, using Torn’s average prices.'),
      h('p', { className: 'muted small' }, 'Weapons and armour are left out because their value depends on their stats. Foreign stock comes from players through ', h('a', { href: 'https://yata.yt', rel: 'noopener' }, 'YATA'), ', and restock habits from ', h('a', { href: 'https://github.com/russianrob/torn-foreign-restock', rel: 'noopener' }, 'russianrob'), '.')));
    showPrices(trips, cells, mine);
  }

  drawControls();
  await refreshTraveller();
  if (!isCurrent()) return;
  drawControls();
  await draw();
}
