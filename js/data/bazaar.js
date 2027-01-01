import { REPRICE_RULES, SALE_FEES, UNEVEN_TYPES } from '../config.js';
import { judgeListing } from '../core/bazaar.js';
import { getVenues } from './selling.js';

/**
 * The user's own bazaar against live competition, dearest listings first. Needs a Limited key.
 * onrow is called as each is judged: {item, quantity, price, verdict, suggested, odd}.
 */
export async function checkBazaar({ client, items, most, onstart = () => {}, onrow = () => {}, isCurrent = () => true }) {
  const [{ bazaar }, { profile }] = await Promise.all([client.request('/user/bazaar', { cat: 'All' }), client.request('/user/basic')]);
  const byId = new Map(items.map((item) => [item.id, item]));
  const listed = bazaar.items.filter((entry) => entry.price > 1 && entry.quantity > 0 && byId.get(entry.id)?.marketPrice && !UNEVEN_TYPES.includes(entry.type))
    .sort((a, b) => b.price * b.quantity - a.price * a.quantity);
  const checking = listed.slice(0, most);
  const facts = { exists: bazaar.exists, open: bazaar.is_open, listed: bazaar.items.length, left: bazaar.items.length - checking.length, total: checking.length };
  onstart(facts);
  const rows = [];
  for (const { id, quantity, price } of checking) {
    const item = byId.get(id);
    const { bazaar: venue, listed: rivals } = await getVenues({ client, item, fee: SALE_FEES.market.fee, notSeller: profile.id });
    if (!isCurrent()) break;
    const judged = rivals ? judgeListing({ price, suggested: venue.price, average: item.marketPrice, ...REPRICE_RULES }) : { verdict: 'alone', price };
    const row = { item, quantity, price, verdict: judged.verdict, suggested: judged.price, odd: venue.odd };
    rows.push(row);
    onrow(row, rows);
  }
  return { ...facts, rows };
}
