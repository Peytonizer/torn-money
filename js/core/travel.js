// What a flight could earn: buy abroad, sell in Torn.
import { bestSale } from './deals.js';

const HOUR = 60;

/** Fills the bag with the most profitable items there, within capacity, stock and cash. */
function fillBag(goods, { capacity, cash, ignoreStock }) {
  let room = capacity;
  let money = cash;
  const bag = [];
  for (const good of goods) {
    if (good.profit <= 0 || room === 0) break;
    const units = Math.min(room, good.limit, ignoreStock ? Infinity : good.quantity, Math.floor(money / good.cost));
    if (units < 1) continue;
    bag.push({ ...good, units });
    room -= units;
    money -= units * good.cost;
  }
  return { bag, sales: bag.reduce((sum, good) => sum + good.units * good.price, 0), profit: bag.reduce((sum, good) => sum + good.units * good.profit, 0), cost: cash === Infinity ? bag.reduce((sum, good) => sum + good.units * good.cost, 0) : cash - money };
}

/**
 * When to leave for one country, and what to buy on landing. A shelf that is empty when you land earns
 * nothing, so each item counts for its profit times the chance it is there, and the next best item is
 * the fallback. Waiting is charged for: time on the ground counts towards profit per hour.
 *
 * chances(good, minutes[]) gives the chance of stock at each time, or null if it cannot be forecast.
 * Null if nothing worth buying there can be forecast.
 */
export function chooseDeparture({ goods, chances, minutes, delays, capacity, cash, tripCost, minGain }) {
  const options = goods.filter((good) => good.profit > 0).map((good) => {
    const units = Math.min(capacity, good.limit, Math.floor(cash / good.cost));
    const forecast = units > 0 ? chances(good, delays.map((delay) => delay + minutes / 2)) : null;
    return { ...good, units, chance: forecast };
  }).filter((good) => good.chance).sort((a, b) => b.units * b.profit - a.units * a.profit);
  if (!options.length) return null;
  const plans = delays.map((delay, i) => {
    let missed = 1; // the chance that everything better was sold out
    let expected = 0;
    let main = null;
    for (const good of options) {
      const part = missed * good.chance[i] * good.units * good.profit;
      expected += part;
      if (!main || part > main.part) main = { good, part };
      missed *= 1 - good.chance[i];
    }
    const { good } = main;
    return {
      delay, good, chance: good.chance[i], chanceNow: good.chance[0], anything: 1 - missed,
      backup: options.find((other) => other !== good && other.chance[i] >= 0.5) ?? null,
      expected: expected - tripCost, perHour: ((expected - tripCost) / (delay + minutes)) * HOUR,
    };
  });
  const best = plans.reduce((a, b) => (b.perHour > a.perHour ? b : a));
  // Only worth hanging about for a clearly better chance: small differences are within the error.
  return best.chance - best.chanceNow >= minGain ? best : plans[0];
}

/**
 * Every destination, best profit per hour first.
 * stocks: YATA's {code: {update, stocks: [{id, quantity, cost}]}}
 * chances(code, good, minutes[]) forecasts stock on landing; without it, today's shelves are taken as they are
 * prices: live selling prices by id, used instead of the average where known
 * items: Map of id to {name, type, marketPrice, limit, shops}, already without items that cannot be priced
 */
export function planTrips({ stocks, items, countries, method, bookTime, capacity, cash, fee, shopMargin = 0, ticketPrice, thinLoads, now, prices = new Map(), chances = () => null, delays = [0], minGain = 0 }) {
  const trips = [];
  for (const country of countries) {
    const shop = stocks[country.code];
    if (!shop) continue;
    const goods = shop.stocks.flatMap(({ id, quantity, cost }) => {
      const item = items.get(id);
      const price = prices.get(id) ?? item?.marketPrice;
      if (!item || !(price > 0) || !(cost > 0)) return [];
      const sale = bestSale({ item, price, fee, margin: shopMargin });
      return [{ id, name: item.name, quantity, cost, limit: item.limit, ...sale, profit: sale.keep - cost }];
    }).sort((a, b) => b.profit - a.profit);
    const minutes = 2 * country.minutes * method.time * bookTime;
    const tripCost = method.paysFare ? country.fare : ticketPrice;
    const result = (ignoreStock) => {
      const { bag, profit, cost, sales } = fillBag(goods, { capacity, cash, ignoreStock });
      return { bag, cost, sales, profit: profit - tripCost, perHour: ((profit - tripCost) / minutes) * HOUR };
    };
    const stocked = result(false);
    const landing = chooseDeparture({ goods, minutes, delays, capacity, cash, tripCost, minGain, chances: (good, times) => chances(country.code, good, times) });
    if (landing) {
      const { good } = landing;
      Object.assign(stocked, {
        bag: [good], cost: good.units * good.cost, sales: good.units * good.price,
        profit: good.units * good.profit - tripCost, perHour: landing.perHour,
      });
    }
    trips.push({
      country: country.name, minutes, ageMinutes: Math.max(0, Math.round((now - shop.update) / 60)),
      ...stocked, landing, full: result(true),
      thin: !landing && stocked.bag.some((good) => good.quantity < good.units * thinLoads),
    });
  }
  return trips.sort((a, b) => b.perHour - a.perHour);
}

/**
 * Trips planned for one item alone, with what it costs on each shelf. Best profit per hour first, then
 * countries with nothing to plan, such as a sold out shelf with no forecast.
 * buyPrice: the cheapest it can be bought for in Torn, or null. `saved` is what flying saves someone who
 * uses the items instead of selling them.
 */
export function itemRuns({ trips, stocks, countries, itemId, buyPrice }) {
  const runs = countries.flatMap((country) => {
    const shelf = stocks[country.code]?.stocks.find((entry) => entry.id === itemId);
    const trip = trips.find((entry) => entry.country === country.name);
    if (!shelf || !trip) return [];
    const good = trip.bag[0] ?? null;
    return [{
      trip, cost: shelf.cost, stock: shelf.quantity, units: good?.units ?? 0,
      saved: good && buyPrice !== null ? trip.profit + good.units * (buyPrice - good.keep) : null,
    }];
  });
  const cheapest = Math.min(...runs.map((run) => run.cost));
  return runs.map((run) => ({ ...run, cheapest: run.cost === cheapest }))
    .sort((a, b) => Number(b.units > 0) - Number(a.units > 0) || b.trip.perHour - a.trip.perHour);
}
