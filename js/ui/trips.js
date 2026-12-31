import { COUNTRIES, FLY_METHODS, SALE_FEES, THIN_STOCK_LOADS, TRAVEL_BOOK_TIME, UNEVEN_TYPES } from '../config.js';
import { maxUnits } from '../core/liquidity.js';
import { planTrips } from '../core/travel.js';
import { torn } from '../api/torn.js';
import { getForeignStocks, loadTraveller } from '../data/outside.js';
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

export async function currentTrips(items) {
  const settings = loadSettings();
  const { travel, saleVenue, liquidityCap, cash } = settings;
  const method = FLY_METHODS[travel.method];
  return planTrips({
    stocks: await getForeignStocks(),
    items: new Map(items.filter((item) => !UNEVEN_TYPES.includes(item.type))
      .map((item) => [item.id, { ...item, limit: maxUnits(item.circulation, liquidityCap) }])),
    countries: COUNTRIES, method,
    bookTime: travel.book ? TRAVEL_BOOK_TIME : 1,
    capacity: travel.capacity,
    cash: cash > 0 ? cash : Infinity,
    fee: SALE_FEES[saleVenue].fee,
    ticketPrice: method.ticket ? items.find((item) => item.name === method.ticket)?.marketPrice ?? 0 : 0,
    thinLoads: THIN_STOCK_LOADS,
    now: Date.now() / 1000,
  });
}

export const hours = (minutes) => {
  const total = Math.round(minutes);
  return total < 60 ? `${total} min` : `${Math.floor(total / 60)} h ${total % 60} min`;
};
export const describeBag = (bag) => bag.map((good) => `${good.units} ${good.name}`).join(', ');
