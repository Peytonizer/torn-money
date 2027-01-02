// Buy underpriced bazaar stock and list it again straight away, as the cheapest seller.
import { shopOffer } from './deals.js';

/**
 * The best resale of one item, or null. Stock is bought cheapest first and each listing in full, because
 * anything left behind would undercut you. You then list $1 under whoever is cheapest of the rest, and
 * never above Torn's average, since a gap in today's listings does not mean buyers will pay more.
 *
 * listings: [{seller, quantity, price, checked}]. One not seen since `freshSince` may be gone, so it is
 * never bought, but it still counts as competition.
 * more: whether dearer listings were left out. The last one is then never bought, as its rival is unknown.
 * bazaar: whether the user can sell in a bazaar, with no fee. Otherwise only the item market is used.
 */
export function bestResale({ listings, lowestOnMarket, average, fee, bazaar, cash, limit, freshSince, minRate, minProfit, more = false }) {
  const sorted = [...listings].sort((a, b) => a.price - b.price);
  const marketTop = Math.min(average, (lowestOnMarket ?? Infinity) - 1);
  let units = 0;
  let cost = 0;
  let best = null;
  for (const [i, listing] of sorted.entries()) {
    units += listing.quantity;
    cost += listing.quantity * listing.price;
    if (listing.checked < freshSince || units > limit || (cash && cost > cash) || (more && i === sorted.length - 1)) break;
    const inBazaar = Math.min(marketTop, (sorted[i + 1]?.price ?? Infinity) - 1);
    const useBazaar = bazaar && inBazaar >= marketTop * (1 - fee);
    const price = useBazaar ? inBazaar : marketTop;
    const keep = useBazaar ? price : price * (1 - fee);
    const profit = units * keep - cost;
    // The dearest listing must be worth buying by itself, or a good deal could be padded with a poor one.
    if (profit >= minProfit && keep / listing.price - 1 >= minRate && (!best || profit > best.profit)) {
      best = { venue: useBazaar ? 'bazaar' : 'market', offers: sorted.slice(0, i + 1), units, cost, price, profit, rate: profit / cost };
    }
  }
  return best;
}

/**
 * Items worth a closer look because someone may be selling below what a city shop pays, widest gap first.
 * lowest: Map of item id to its cheapest bazaar price. near: how close the average must be to the shop's price
 * for the item market to be worth checking too, since its listings are only seen one item at a time.
 */
export function floorCandidates({ items, lowest, near }) {
  return items.flatMap((item) => {
    const offer = shopOffer(item);
    if (!offer) return [];
    const price = lowest.get(item.id) ?? Infinity;
    const close = item.marketPrice > 0 && item.marketPrice <= offer.price * (1 + near);
    return price < offer.price || close ? [{ item, offer, gap: offer.price / Math.min(price, item.marketPrice || Infinity) }] : [];
  }).sort((a, b) => b.gap - a.gap);
}

/**
 * Everything worth buying to sell straight to a shop, cheapest first, or null. The shop's price does not fall as
 * more is sold, so each listing stands alone. One dearer than the cash left is bought in part.
 * listings: [{price, quantity, place}]
 */
export function floorFlip({ listings, shopPrice, cash, minProfit }) {
  let left = cash > 0 ? cash : Infinity;
  const offers = [];
  for (const listing of [...listings].sort((a, b) => a.price - b.price)) {
    const units = Math.min(listing.quantity, Math.floor(left / listing.price));
    if (listing.price >= shopPrice || units < 1) break;
    offers.push({ ...listing, units });
    left -= units * listing.price;
  }
  const units = offers.reduce((sum, offer) => sum + offer.units, 0);
  const cost = offers.reduce((sum, offer) => sum + offer.units * offer.price, 0);
  const profit = units * shopPrice - cost;
  return units && profit >= minProfit ? { offers, units, cost, profit } : null;
}

/**
 * City shop items worth more than the shop asks, best profit for a day's buying first.
 * shops: Torn's city shops, with live prices and stock.
 */
export function shopFlips({ shops, items, fee, dayLimit, cash, skipTypes }) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const best = new Map(); // one row per item: the cheapest shop that has it
  for (const shop of shops) {
    for (const { id, price, stock } of shop.items) {
      const item = byId.get(id);
      if (!item || skipTypes.includes(item.type) || !item.marketPrice || price <= 0) continue;
      const units = Math.min(dayLimit, stock.current, cash ? Math.floor(cash / price) : Infinity);
      const profit = units * (item.marketPrice * (1 - fee) - price);
      if (units < 1 || profit <= 0) continue;
      if (!best.has(id) || profit > best.get(id).profit) best.set(id, { item, shop: shop.name, cost: price, stock: stock.current, units, profit });
    }
  }
  return [...best.values()].sort((a, b) => b.profit - a.profit);
}
