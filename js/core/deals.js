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
 * The targets whose cheapest bazaar listing leaves room for a worthwhile resale, widest margin first.
 * Nothing sells above the average here, so an item that fails this cannot pass the full check.
 * lowest: Map of item id to its cheapest bazaar price. limit: most units to buy of one item.
 */
export const dealCandidates = ({ targets, lowest, limit, minRate, minProfit }) => targets
  .filter((item) => {
    const price = lowest.get(item.id);
    return price && item.marketPrice / price - 1 >= minRate && limit(item) * (item.marketPrice - price) >= minProfit;
  })
  .sort((a, b) => b.marketPrice / lowest.get(b.id) - a.marketPrice / lowest.get(a.id));

const ODD_GAP = 0.05; // how far below both the average and the next seller counts as oddly cheap. A judgement
const ODD_SELLERS = 3; // more sellers than this at a low price are the market, not a bargain

/**
 * The seller to undercut. A few oddly cheap units are passed over, because they get bought first and do
 * not set the price. `odd` says which ones, so the user can be told.
 * offers: [{price, quantity}], cheapest first. oddUnits: the most stock that could clear quickly.
 */
export function findRival(offers, average, oddUnits) {
  let units = 0;
  let skip = 0;
  for (let i = 0; i < Math.min(ODD_SELLERS, offers.length - 1); i++) {
    units += offers[i].quantity;
    if (units > oddUnits || offers[i].price > average * (1 - ODD_GAP)) break;
    if (offers[i].price <= offers[i + 1].price * (1 - ODD_GAP)) skip = i + 1;
  }
  return { rival: offers[skip] ?? null, odd: offers.slice(0, skip) };
}

/** The Torn shop that pays most for an item: {shop, price}, or null if none buys it. Shops abroad cannot be sold to. */
export const shopOffer = (item) => (item.shops ?? [])
  .filter((entry) => entry.country === 'Torn' && entry.sell_price > 0)
  .map((entry) => ({ shop: entry.shop, price: entry.sell_price }))
  .sort((a, b) => b.price - a.price)[0] ?? null;

/**
 * What to sell one item for: at the listing price less the fee, or to a shop if that leaves about as much,
 * because a shop takes no fee and pays at once. `shop` is the shop's name, or null to list it.
 */
export function bestSale({ item, price, fee, margin }) {
  const offer = shopOffer(item);
  const keep = price * (1 - fee);
  return offer && keep <= offer.price * (1 + margin)
    ? { price: offer.price, keep: offer.price, shop: offer.shop } : { price, keep, shop: null };
}

/**
 * Where one item sells best: $1 under the seller to beat in each place, less the fee.
 * listings and market: bazaar and item market offers, cheapest first.
 */
export function compareVenues({ listings, market, marketPrice, fee, oddUnits }) {
  const inBazaars = findRival(listings, marketPrice, oddUnits);
  const onMarket = findRival(market, marketPrice, oddUnits);
  const marketTop = onMarket.rival ? onMarket.rival.price - 1 : marketPrice;
  // Nobody pays more in a bazaar than the item market asks.
  const bazaarPrice = Math.min(inBazaars.rival ? inBazaars.rival.price - 1 : marketPrice, marketTop);
  return {
    bazaar: { venue: 'bazaar', price: bazaarPrice, keep: bazaarPrice, odd: [...inBazaars.odd, ...onMarket.odd].sort((a, b) => a.price - b.price) },
    market: { venue: 'market', price: marketTop, keep: marketTop * (1 - fee), odd: onMarket.odd },
  };
}
