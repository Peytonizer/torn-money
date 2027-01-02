import { COUNTRIES, FLY_METHODS, GOOD_CHANCE, LEAVE_DELAYS, LEAVE_MIN_GAIN, RESTOCK_FEED_MAX_AGE, ROUGH_AFTER, SALE_FEES, SHELF_SPREAD, SHOP_MARGIN, THIN_STOCK_LOADS, TRAVEL_BOOK_TIME, UNEVEN_TYPES } from '../config.js';
import { maxUnits } from '../core/liquidity.js';
import { readShelf, stockChances } from '../core/shelf.js';
import { planTrips } from '../core/travel.js';
import { torn } from '../api/torn.js';
import { getForeignStocks, getShelfHabits, loadTraveller } from '../data/outside.js';
import { getListPrice } from '../data/selling.js';
import { loadSettings, saveSettings } from '../data/settings.js';

/** Takes flight type and capacity from Torn unless the user has set their own. */
export async function refreshTraveller() {
  const settings = loadSettings();
  if (!settings.autoFill || settings.travel.edited) return;
  const found = await loadTraveller(torn);
  const latest = loadSettings();
  const method = FLY_METHODS[found.method] ? found.method : latest.travel.method;
  saveSettings({ ...latest, travel: { ...latest.travel, method, capacity: found.capacity ?? Math.max(latest.travel.capacity, FLY_METHODS[method].capacity) } });
}

/** With `only`, trips buy that one item and nothing else. `travel` tries a different way of flying. */
export async function currentTrips(items, prices, only = null, { travel: changes = {}, freeTicket = false } = {}) {
  const settings = loadSettings();
  const { saleVenue, liquidityCap, cash } = settings;
  const travel = { ...settings.travel, ...changes };
  const method = FLY_METHODS[travel.method];
  const now = Date.now() / 1000;
  const [stocks, habits] = await Promise.all([getForeignStocks(), getShelfHabits()]);
  const fresh = habits && now - habits.updated < RESTOCK_FEED_MAX_AGE;
  return planTrips({
    stocks, prices, delays: LEAVE_DELAYS, minGain: LEAVE_MIN_GAIN,
    chances(code, good, minutes) {
      const shelf = fresh ? readShelf(habits.items[code]?.[good.id], good.quantity, now) : null;
      return shelf && stockChances(shelf, minutes, SHELF_SPREAD);
    },
    items: new Map(items.filter((item) => !UNEVEN_TYPES.includes(item.type) && (only === null || item.id === only))
      .map((item) => [item.id, { ...item, limit: maxUnits(item.circulation, liquidityCap) }])),
    countries: COUNTRIES, method,
    bookTime: travel.book ? TRAVEL_BOOK_TIME : 1,
    capacity: travel.capacity,
    cash: cash > 0 ? cash : Infinity,
    fee: SALE_FEES[saleVenue].fee,
    shopMargin: SHOP_MARGIN,
    ticketPrice: method.ticket && !freeTicket ? items.find((item) => item.name === method.ticket)?.marketPrice ?? 0 : 0,
    thinLoads: THIN_STOCK_LOADS,
    now,
  });
}

const MOST_ROUNDS = 4; // a live price can change what to buy, which then needs its own price

/**
 * Trips ranked on live selling prices. It starts from averages, prices what it would buy, then plans
 * again, until nothing it suggests is unpriced. What a shop buys needs no live price. Live prices are capped at the average, because a gap in
 * today's listings does not mean buyers will pay more.
 * onplan(trips, quotes, settled) runs after each plan; onquote() as each price arrives.
 * Returns the reason if prices stopped loading, or null.
 */
export async function liveTrips(items, { most = Infinity, onplan, onquote = () => {}, isCurrent }) {
  const { saleVenue } = loadSettings();
  const byId = new Map(items.map((item) => [item.id, item]));
  const quotes = new Map();
  for (let round = 1; ; round++) {
    const prices = new Map([...quotes].map(([id, quote]) => [id, Math.min(quote.price, quote.average)]));
    const trips = await currentTrips(items, prices);
    if (!isCurrent()) return null;
    const wanted = [...new Set(trips.slice(0, most).flatMap((trip) => trip.bag.filter((good) => !good.shop).map((good) => good.id)))].filter((id) => !quotes.has(id));
    const settled = wanted.length === 0 || round > MOST_ROUNDS;
    onplan(trips, quotes, settled);
    if (settled) return null;
    for (const id of wanted) {
      try {
        quotes.set(id, await getListPrice({ client: torn, item: byId.get(id), saleVenue }));
      } catch (error) {
        return error.message; // the next one would most likely fail too
      }
      if (!isCurrent()) return null;
      onquote();
    }
  }
}

const clock = new Intl.DateTimeFormat('en-AU', { hour: 'numeric', minute: '2-digit' });
const chance = (value) => `${Math.min(95, Math.max(5, Math.round(value * 20) * 5))}%`; // finer would be false precision

/** When to leave for a trip, in a few words, with how good the odds are. */
export function departure({ landing, thin, minutes }) {
  if (!landing) return { tone: thin ? 'warn' : '', short: 'No forecast', text: thin ? 'Stock is running low, so it may be gone when you land.' : 'This shelf cannot be forecast now, so check stock again before you leave.' };
  const { delay, good, backup } = landing;
  const rough = delay + minutes / 2 > ROUGH_AFTER;
  const plan = `${backup ? ` If it is gone, buy ${backup.name}.` : ''}${rough ? ' You would land more than three hours from now, so treat this as a rough guide.' : ''}`;
  const shown = `${chance(landing.chance)}${rough ? ', roughly' : ''}`;
  const odds = `about a ${chance(landing.chance)} chance of ${good.name} when you land`;
  if (delay) {
    const at = clock.format(Date.now() + delay * 60_000);
    return { tone: 'warn', short: `Wait until about ${at}`, text: `Wait, and leave about ${at} your time: ${odds}, against ${chance(landing.chanceNow)} if you left now.${plan}`, odds: shown };
  }
  return landing.chance >= GOOD_CHANCE
    ? { tone: 'good', short: 'Now', text: `Good time to leave: ${odds}.${plan}`, odds: shown }
    : { tone: 'warn', short: 'Risky now', text: `Risky: ${odds}, and waiting up to three hours does not clearly help.${plan}`, odds: shown };
}

export const hours = (minutes) => {
  const total = Math.round(minutes);
  return total < 60 ? `${total} min` : `${Math.floor(total / 60)} h ${total % 60} min`;
};
export const describeBag = (bag) => bag.map((good) => `${good.units} ${good.name}`).join(', ');
/** Where to sell a bag, if shops buy all of it: 'the Pawn Shop'. Otherwise null. */
export const shopsFor = (bag) => (bag.length && bag.every((good) => good.shop) ? [...new Set(bag.map((good) => `the ${good.shop}`))].join(' and ') : null);
