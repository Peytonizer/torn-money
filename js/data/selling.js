import { BUYER_HOURS, ODD_STOCK_SHARE, SALE_FEES } from '../config.js';
import { compareVenues } from '../core/deals.js';
import { dependableOffer } from '../core/demand.js';
import { maxUnits } from '../core/liquidity.js';
import { getBazaarListings, getLowestInBazaars, getTraders } from './outside.js';

const REUSE_MS = 10 * 60_000;
const bazaars = new Map();

/** Bazaar listings, reused for ten minutes so that several panels asking about one item cost one request. */
async function recentBazaar(itemId) {
  const saved = bazaars.get(itemId);
  if (saved && Date.now() - saved.at < REUSE_MS) return saved.listings;
  const listings = await getBazaarListings(itemId);
  bazaars.set(itemId, { at: Date.now(), listings });
  return listings;
}

const buyers = new Map();

/** Traders buying an item: {offer, traders}. `offer` is what they would dependably pay, or null. */
export async function getBuyers(itemId) {
  const saved = buyers.get(itemId);
  if (saved && Date.now() - saved.at < REUSE_MS) return saved.found;
  const traders = await getTraders(itemId, BUYER_HOURS);
  const found = { traders, offer: dependableOffer(traders) };
  buyers.set(itemId, { at: Date.now(), found });
  return found;
}

/** Item market listings, cheapest first. Torn's copy can be an hour old. */
export async function getMarketListings(client, itemId) {
  const { itemmarket } = await client.request(`/market/${itemId}/itemmarket`);
  return itemmarket.listings.map(({ price, amount }) => ({ price, quantity: amount })).sort((a, b) => a.price - b.price);
}

/** The cheapest item market price, or null if nobody is selling. */
export const getLowestOnMarket = async (client, itemId) => (await getMarketListings(client, itemId))[0]?.price ?? null;

/** What one item would sell for in each place, against live listings. */
export async function getVenues({ client, item, fee, bazaars = true, notSeller = null, getBazaar = recentBazaar }) {
  const [all, market] = await Promise.all([bazaars ? getBazaar(item.id) : [], getMarketListings(client, item.id)]);
  const listings = all.filter((listing) => listing.seller !== notSeller); // your own stock is not competition
  const venues = compareVenues({ listings, market, marketPrice: item.marketPrice, fee, oddUnits: maxUnits(item.circulation, ODD_STOCK_SHARE) });
  return { ...venues, listed: listings.length > 0 || market.length > 0 };
}

const quotes = new Map();

/**
 * What to list an item at where the user sells, just under today's competition.
 * `odd` is any oddly cheap stock that was passed over.
 * `listed` is false when nobody is selling, so the price is only Torn's average.
 */
export async function getListPrice({ client, item, saleVenue, getBazaar = recentBazaar, now = Date.now }) {
  const key = `${saleVenue}:${item.id}`;
  const saved = quotes.get(key);
  if (saved && now() - saved.at < REUSE_MS) return saved.quote;
  const inBazaar = saleVenue === 'bazaar';
  const venues = await getVenues({ client, item, fee: SALE_FEES[saleVenue].fee, bazaars: inBazaar, getBazaar });
  const { price, keep, odd } = venues[inBazaar ? 'bazaar' : 'market'];
  const quote = { price, keep, odd, average: item.marketPrice, listed: venues.listed };
  quotes.set(key, { at: now(), quote });
  return quote;
}

/** The cheapest place to buy one item now, or null if nobody is selling. */
export async function getCheapest({ client, itemId, getLowest = getLowestInBazaars }) {
  const [lowest, market] = await Promise.all([getLowest(), getLowestOnMarket(client, itemId)]);
  const bazaar = lowest.get(itemId) ?? Infinity;
  if (bazaar === Infinity && market === null) return null;
  return bazaar <= (market ?? Infinity) ? { price: bazaar, place: 'bazaar' } : { price: market, place: 'item market' };
}
