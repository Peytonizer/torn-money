// What a flight could earn: buy abroad, sell in Torn.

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
 * Every destination, best profit per hour first.
 * stocks: YATA's {code: {update, stocks: [{id, quantity, cost}]}}
 * items: Map of id to {name, type, marketPrice, limit}, already without items that cannot be priced
 */
export function planTrips({ stocks, items, countries, method, bookTime, capacity, cash, fee, ticketPrice, thinLoads, now }) {
  const trips = [];
  for (const country of countries) {
    const shop = stocks[country.code];
    if (!shop) continue;
    const goods = shop.stocks.flatMap(({ id, quantity, cost }) => {
      const item = items.get(id);
      return item && item.marketPrice > 0 && cost > 0
        ? [{ id, name: item.name, quantity, cost, limit: item.limit, price: item.marketPrice, profit: item.marketPrice * (1 - fee) - cost }] : [];
    }).sort((a, b) => b.profit - a.profit);
    const minutes = 2 * country.minutes * method.time * bookTime;
    const tripCost = method.paysFare ? country.fare : ticketPrice;
    const result = (ignoreStock) => {
      const { bag, profit, cost, sales } = fillBag(goods, { capacity, cash, ignoreStock });
      return { bag, cost, sales, profit: profit - tripCost, perHour: ((profit - tripCost) / minutes) * HOUR };
    };
    const stocked = result(false);
    trips.push({
      country: country.name, minutes, ageMinutes: Math.max(0, Math.round((now - shop.update) / 60)),
      ...stocked, full: result(true),
      thin: stocked.bag.some((good) => good.quantity < good.units * thinLoads),
    });
  }
  return trips.sort((a, b) => b.perHour - a.perHour);
}
