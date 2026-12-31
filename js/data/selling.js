import { BAZAAR_SKIP_UNITS, SALE_FEES } from '../config.js';
import { compareVenues } from '../core/deals.js';
import { getBazaarListings } from './outside.js';

/** The cheapest item market listing, or null if there are none. Torn's copy can be an hour old. */
export async function getLowestOnMarket(client, itemId) {
  const { itemmarket } = await client.request(`/market/${itemId}/itemmarket`);
  return itemmarket.listings.length ? Math.min(...itemmarket.listings.map((listing) => listing.price)) : null;
}

const REUSE_MS = 10 * 60_000;
const quotes = new Map();

/**
 * What to list an item at where the user sells, just under today's competition.
 * `listed` is false when nobody is selling, so the price is only Torn's average.
 */
export async function getListPrice({ client, item, saleVenue, getBazaar = getBazaarListings, now = Date.now }) {
  const key = `${saleVenue}:${item.id}`;
  const saved = quotes.get(key);
  if (saved && now() - saved.at < REUSE_MS) return saved.quote;
  const inBazaar = saleVenue === 'bazaar';
  const [listings, lowestOnMarket] = await Promise.all([inBazaar ? getBazaar(item.id) : [], getLowestOnMarket(client, item.id)]);
  const venues = compareVenues({ listings, lowestOnMarket, marketPrice: item.marketPrice, fee: SALE_FEES[saleVenue].fee, skipUnits: BAZAAR_SKIP_UNITS });
  const { price, keep } = venues[inBazaar ? 'bazaar' : 'market'];
  const quote = { price, keep, average: item.marketPrice, listed: listings.length > 0 || lowestOnMarket !== null };
  quotes.set(key, { at: now(), quote });
  return quote;
}

/** Whether a quote is ready, so callers only pause between real requests. */
export const hasListPrice = (itemId, saleVenue, now = Date.now) => now() - (quotes.get(`${saleVenue}:${itemId}`)?.at ?? -Infinity) < REUSE_MS;
