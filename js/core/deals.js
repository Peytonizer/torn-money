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
 * Where one item sells best: just under the competition in each place, less the fee. The first few
 * units in bazaars are ignored, because a handful of odd cheap ones sell without setting the price.
 * listings: bazaar listings, cheapest first.
 */
export function compareVenues({ listings, lowestOnMarket, marketPrice, fee, skipUnits }) {
  let units = 0;
  const rival = listings.find((listing) => (units += listing.quantity) >= skipUnits) ?? listings.at(-1);
  const marketTop = lowestOnMarket === null ? marketPrice : lowestOnMarket - 1;
  // Nobody pays more in a bazaar than the item market asks.
  const bazaarPrice = Math.min(rival ? rival.price - 1 : marketPrice, marketTop);
  return {
    bazaar: { venue: 'bazaar', price: bazaarPrice, keep: bazaarPrice },
    market: { venue: 'market', price: marketTop, keep: marketTop * (1 - fee) },
  };
}

/**
 * Bazaar listings that could be resold at a profit. Resale prices are held to the average as well as
 * today's competition: either alone overstates an item whose price is moving.
 */
export function findDeals({ item, listings, lowestOnMarket, fee, cash, limit, minProfit, bazaar = false, skipUnits = 1 }) {
  const sorted = [...listings].sort((a, b) => a.price - b.price);
  return sorted.flatMap((listing, i) => {
    const venues = compareVenues({ listings: sorted.slice(i + 1), lowestOnMarket, marketPrice: item.marketPrice, fee, skipUnits });
    const options = (bazaar ? [venues.bazaar, venues.market] : [venues.market]).map(({ venue, price, keep }) => {
      const resale = Math.min(price, item.marketPrice);
      return { venue, resale, keep: keep * (resale / price) };
    });
    const best = options.reduce((a, b) => (b.keep > a.keep ? b : a));
    const units = Math.min(listing.quantity, limit, cash ? Math.floor(cash / listing.price) : Infinity);
    const profit = units * (best.keep - listing.price);
    return profit >= minProfit
      ? [{ item, ...listing, units, resale: best.resale, venue: best.venue, profit, cost: units * listing.price, rate: best.keep / listing.price - 1 }] : [];
  });
}
