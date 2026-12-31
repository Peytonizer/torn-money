// Things on sale in Torn for less than they can be sold for.

/** Average worth of opening one container, after the sale fee, against buying it. */
export function openingValue({ container, prices, fee }) {
  const price = prices.get(container.name);
  let worth = container.cash;
  for (const [name, count] of Object.entries(container.items)) {
    const each = prices.get(name);
    if (!each) return null; // a missing price would make the average quietly too low
    worth += each * count * (1 - fee);
  }
  return price ? { name: container.name, price, worth, gain: worth - price, rate: worth / price - 1 } : null;
}

/** Items worth checking: common types, most valuable supply first, that the user could afford. */
export const dealTargets = (items, types, cash) => items
  .filter((item) => types.includes(item.type) && item.marketPrice > 0 && (!cash || item.marketPrice <= cash))
  .sort((a, b) => b.marketPrice * b.circulation - a.marketPrice * a.circulation);

/**
 * Bazaar listings that could be resold on the item market at a profit. The resale price is the lower
 * of the average and just under today's cheapest listing: an average alone overstates a falling item.
 */
export function findDeals({ item, listings, lowestOnMarket, fee, cash, limit, minProfit }) {
  const resale = Math.min(item.marketPrice, lowestOnMarket === null ? Infinity : lowestOnMarket - 1);
  const each = resale * (1 - fee);
  return listings.flatMap((listing) => {
    const units = Math.min(listing.quantity, limit, cash ? Math.floor(cash / listing.price) : Infinity);
    const profit = units * (each - listing.price);
    return profit >= minProfit
      ? [{ item, ...listing, units, resale, profit, cost: units * listing.price, rate: each / listing.price - 1 }] : [];
  });
}
