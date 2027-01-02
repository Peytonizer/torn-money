import { FLY_METHODS, SALE_FEES } from '../config.js';
import { loadSettings, saveSettings } from '../data/settings.js';
import { fill, folded, h, money, number, passedOver, percent, select, shortMoney, table } from './dom.js';
import { xanaxPanel } from './xanax-panel.js';
import { venueSelect, venueTip } from './venue.js';
import { departure, describeBag, hours, liveTrips, refreshTraveller } from './trips.js';

const ORDERS = {
  hour: ['Profit per hour', (trip) => trip.perHour],
  trip: ['Profit per trip', (trip) => trip.profit],
  full: ['Profit if shelves are full', (trip) => trip.full.profit],
};

/** Flights and Xanax share the same settings, and differ in what they list. */
export async function travelPage(page, { items, view, reload, isCurrent }) {
  let drawing = 0;
  let order = 'hour';
  const xanax = view === 'xanax' ? xanaxPanel({ items, isCurrent }) : null;
  const controls = h('div');
  const output = xanax ? xanax.element : h('div', {}, h('p', { className: 'muted', role: 'status' }, 'Loading foreign stock…'));
  page.append(h('h1', {}, xanax ? 'Xanax runs' : 'Where to fly'), h('p', { className: 'muted' }, 'What each flight could earn, and when to leave so there is stock when you land.'),
    controls, output);
  const show = () => (xanax ? xanax.draw() : draw());

  function change(changes) {
    const settings = loadSettings();
    saveSettings({ ...settings, travel: { ...settings.travel, ...changes } });
    drawControls();
    show();
  }

  function drawControls() {
    const { travel, autoFill, saleVenue } = loadSettings();
    const capacity = h('input', { type: 'number', min: 1, max: 200, step: 1, value: travel.capacity });
    capacity.addEventListener('change', () => {
      if (capacity.value && capacity.reportValidity()) change({ capacity: Number(capacity.value), edited: true });
    });
    const book = h('input', { type: 'checkbox', checked: travel.book, onchange: () => change({ book: book.checked }) });
    fill(controls, folded('trip', `Your trip: ${FLY_METHODS[travel.method].label}, ${number(travel.capacity)} items, selling in ${SALE_FEES[saleVenue].label.toLowerCase()}`,
      h('div', { className: 'controls' },
        select('How you fly', Object.entries(FLY_METHODS).map(([key, method]) => [key, method.label]), travel.method,
          // The base limit changes with the flight type; perks on top of it do not.
          (method) => change({ method, edited: true, capacity: Math.max(1, travel.capacity + FLY_METHODS[method].capacity - FLY_METHODS[travel.method].capacity) })),
        h('label', { className: 'field' }, 'Items you can carry', capacity),
        venueSelect(reload),
        !xanax && select('Sort by', Object.entries(ORDERS).map(([key, [label]]) => [key, label]), order, (value) => { order = value; draw(); }),
        autoFill && travel.edited && h('button', { onclick: async () => {
          change({ edited: false });
          await refreshTraveller();
          if (isCurrent()) { drawControls(); show(); }
        } }, 'Use Torn’s values')),
      h('label', { className: 'check' }, book, 'I have read “Mailing Yourself Abroad” (25% faster for 31 days)'),
      h('p', { className: 'muted small' }, 'Check the carry limit against Torn’s travel page. It should include your suitcase, faction, job and book.')));
  }

  /** Fills in selling prices as they arrive, since the table is useful before they do. */
  function showPrices(trips, cells, quotes, problem) {
    const { fee } = SALE_FEES[loadSettings().saleVenue];
    for (const trip of trips) {
      const { price, profit } = cells.get(trip);
      if (!trip.bag.length) continue;
      const where = loadSettings().saleVenue === 'bazaar' ? 'In your bazaar, ' : 'On the item market, ';
      const waiting = problem ? 'Not available' : 'Checking…';
      fill(price, trip.bag.map((good) => {
        const quote = quotes.get(good.id);
        const name = trip.bag.length > 1 ? `${good.name}: ` : '';
        if (good.shop) return h('div', {}, name, h('strong', {}, money(good.price)), h('div', { className: 'small muted' }, `To the ${good.shop}, paid at once`));
        if (!quote) return h('div', {}, `${name}${waiting}`);
        const gap = quote.price / quote.average - 1;
        return h('div', {}, name, h('strong', {}, money(quote.price)), h('div', { className: `small ${gap < -0.05 ? 'warn' : 'muted'}` },
          where, quote.listed ? `${Math.abs(gap) < 0.005 ? 'about' : `${percent(gap)} against`} the ${money(quote.average)} average` : 'the average, as nobody is selling'), quote.odd.length > 0 && h('div', { className: 'small muted' }, passedOver(quote.odd)));
      }));
      if (trip.bag.every((good) => good.shop || quotes.has(good.id))) {
        const live = trip.bag.reduce((sum, good) => sum + (good.shop ? 0 : good.units * (quotes.get(good.id).price - good.price) * (1 - fee)), trip.profit);
        const units = trip.bag.reduce((sum, good) => sum + good.units, 0);
        fill(profit, h('strong', { className: live > 0 ? 'good' : 'bad' }, money(live)), h('div', { className: 'small muted' }, `For all ${number(units)}, ${money(live / units)} each`));
      } else fill(profit, waiting);
    }
  }
  const priceNote = h('p', { className: 'warn', role: 'status' });

  async function draw() {
    const mine = ++drawing;
    priceNote.textContent = '';
    const current = () => isCurrent() && mine === drawing;
    let shown = null;
    try {
      const problem = await liveTrips(items, {
        isCurrent: current,
        onplan(trips, quotes, settled) {
          const cells = new Map(trips.map((trip) => [trip, { price: h('div', {}, '–'), profit: h('span', {}, '–') }]));
          shown = { trips, cells, quotes };
          drawTable(trips, cells, settled);
          showPrices(trips, cells, quotes, null);
        },
        onquote: () => showPrices(shown.trips, shown.cells, shown.quotes, null),
      });
      if (problem && current()) {
        showPrices(shown.trips, shown.cells, shown.quotes, problem);
        priceNote.textContent = `Selling prices stopped loading, so some trips still use averages. ${problem}`;
      }
    } catch (error) {
      if (current()) fill(output, h('p', { className: 'bad', role: 'status' }, error.message));
    }
  }

  function drawTable(trips, cells, settled) {
    const inBazaar = loadSettings().saleVenue === 'bazaar';
    trips.sort((a, b) => ORDERS[order][1](b) - ORDERS[order][1](a));
    const { cash } = loadSettings();
    const listed = (trips[0]?.bag ?? []).filter((good) => !good.shop).reduce((sum, good) => sum + good.units * good.price, 0);
    fill(output, h('section', { className: 'panel' },
      !settled && h('p', { className: 'muted', role: 'status' }, 'Checking live selling prices. The order may change when they are in.'),
      cash > 0 && h('p', {}, `Only counts what you can buy with your ${shortMoney(cash)} cash.`),
      listed > 0 && venueTip(listed, `the ${trips[0].country} trip`),
      table([
        { label: 'Country', cell: (trip) => trip.country },
        { label: 'Buy', cell: (trip) => (trip.bag.length ? h('div', {}, describeBag(trip.bag), h('div', { className: 'small muted' },
          trip.bag.map((good) => `${trip.bag.length > 1 ? `${good.name}: ` : ''}${money(good.cost)} each`).join(', '))) : 'Nothing worth buying in stock') },
        { label: 'Sell at', num: true, cell: (trip) => cells.get(trip).price },
        { label: 'Total profit at that price', num: true, cell: (trip) => cells.get(trip).profit },
        { label: 'Leave', num: true, cell: (trip) => h('span', { className: departure(trip).tone }, departure(trip).short) },
        { label: 'Chance of stock on landing', num: true, cell: (trip) => (trip.landing
          ? `${departure(trip).odds}${trip.landing.delay ? ` (${departure({ ...trip, landing: { ...trip.landing, delay: 0, chance: trip.landing.chanceNow } }).odds} if you left now)` : ''}` : 'Unknown') },
        { label: 'If it is gone', num: true, extra: true, cell: (trip) => trip.landing?.backup?.name ?? 'No good backup' },
        { label: 'Take with you', num: true, extra: true, cell: (trip) => shortMoney(trip.cost) },
        { label: 'Round trip', num: true, cell: (trip) => hours(trip.minutes) },
        { label: 'Likely profit per hour', num: true, cell: (trip) => h('div', {}, h('strong', { className: trip.perHour > 0 ? 'good' : 'bad' }, money(trip.perHour)),
          trip.landing?.delay > 0 && h('div', { className: 'small muted' }, `Counts the ${hours(trip.landing.delay)} wait`)) },
        { label: 'If shelves are full', num: true, extra: true, cell: (trip) => (trip.full.bag.length ? `${money(trip.full.profit)}: ${describeBag(trip.full.bag)}` : 'No profit') },
        { label: 'Stock seen', num: true, cell: (trip) => h('span', { className: trip.thin ? 'warn' : '' }, `${number(trip.ageMinutes)} min ago${trip.thin ? ', running low' : ''}`) },
      ], trips, undefined, { cards: true }),
      priceNote,
      trips.every((trip) => !trip.landing) && h('p', { className: 'warn' }, 'Restock forecasts are unavailable now, so this shows today’s shelves only.'),
      h('p', { className: 'muted small' }, 'Nothing is certain, and prices can move while you fly. Look again just before you leave and when you land.'),
      folded('flights', 'How this works',
        h('p', { className: 'muted small' }, inBazaar
        ? 'The listing price is $1 under today’s competition: bazaar listings, and never above the item market. It is not an average.'
        : 'The listing price is $1 under the cheapest item market listing now. It is not an average. The item market figure can be an hour old.', ' A small stock at least 5% cheaper than both the average and the next seller is ignored, because it should sell first. If it is still there when you land, wait for it to go, or buy it yourself.', ' Prices can move while you fly, so check again when you land. Countries are ranked on this price, or the average if that is lower. If a city shop pays within 1% of what listing would leave you, it says to sell there: the money is certain, with no fee and no wait.'),
        h('p', { className: 'muted small' }, 'Likely profit per hour allows for empty shelves and for any wait before you leave. Chances come from how fast each shelf has been selling and how long it stays empty. In a five-day check, stock was there about nine times in ten when this said to leave now, but nothing is certain: look again just before you fly. Landings more than three hours away are marked “roughly”, because shelves are hard to predict that far ahead. “Running low” means fewer than ten loads like yours are left. Profit is after the sale fee and any fare, using live selling prices, or the average where that is lower. “If shelves are full” uses averages.'),
        h('p', { className: 'muted small' }, 'Weapons and armour are left out because their value depends on their stats. Foreign stock comes from players through ', h('a', { href: 'https://yata.yt', rel: 'noopener' }, 'YATA'), ', and restock habits from ', h('a', { href: 'https://github.com/russianrob/torn-foreign-restock', rel: 'noopener' }, 'russianrob'), '.'))));
  }

  drawControls();
  await refreshTraveller();
  if (!isCurrent()) return;
  drawControls();
  await show();
}
