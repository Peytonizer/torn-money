// Player-run sources. They are never sent the Torn key or anything about the user.

const TIMEOUT_MS = 20_000;

async function getJson(url, name, fetch) {
  let response;
  try {
    response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new Error(`${name} could not be reached. Try again in a few minutes.`);
  }
  if (response.status === 429) throw new Error(`${name} needs a rest. Wait a minute, then carry on.`);
  if (!response.ok) throw new Error(`${name} is not answering properly (error ${response.status}). Try again later.`);
  return response.json();
}

const REUSE_MS = 60_000;
let foreign = null;

/** Live shelves in every country, reported by players through yata.yt. */
export async function getForeignStocks(fetch = (...args) => globalThis.fetch(...args)) {
  if (foreign && Date.now() - foreign.at < REUSE_MS) return foreign.stocks;
  const body = await getJson('https://yata.yt/api/v1/travel/export/', 'YATA, which supplies foreign stock,', fetch);
  if (!body.stocks) throw new Error('YATA sent something unexpected. Try again later.');
  foreign = { at: Date.now(), stocks: body.stocks };
  return foreign.stocks;
}

let habits = null;

/**
 * How fast each foreign shelf sells and how long it stays empty, measured by russianrob's public feed:
 * {updated, items: {country: {itemId: entry}}}. Null if unavailable, since travel works without it.
 */
export async function getShelfHabits(fetch = (...args) => globalThis.fetch(...args)) {
  if (habits && Date.now() - habits.at < 5 * REUSE_MS) return habits.body;
  try {
    const body = await getJson('https://raw.githubusercontent.com/russianrob/torn-foreign-restock/main/restock-model.json', 'The restock feed', fetch);
    if (!body.items || !body.updated) return null;
    habits = { at: Date.now(), body };
    return body;
  } catch {
    return null;
  }
}

// weav3r.dev allows 60 item requests a minute for up to 10 listings each, but only 15 a minute for its usual
// 100. Source: weav3r.dev/api-docs.html, checked 1 January 2027. A registered key doubles that, but this app
// never sends anyone else a key. Every panel shares this queue, so two loading together do not double the rate.
export const BAZAAR_PAGE = 10;
const BAZAAR_GAP_MS = 1000;
const BAZAAR_REST_MS = 60_000; // its count is per minute, so a refusal clears within one
let bazaarTurn = Promise.resolve();
let bazaarAnswered = false;
async function politeFetch(url, options) {
  const turn = bazaarTurn;
  let release;
  bazaarTurn = new Promise((resolve) => { release = resolve; });
  await turn;
  // Waiting in the queue should not use up the request's time limit.
  const send = () => globalThis.fetch(url, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) });
  let rest = BAZAAR_GAP_MS;
  try {
    const response = await send().catch((error) => {
      // A refusal can reach the browser as a plain network failure, so one after earlier answers counts.
      if (bazaarAnswered && error instanceof TypeError) return null;
      throw error;
    });
    if (response && response.status !== 429) {
      bazaarAnswered = true;
      return response;
    }
    await new Promise((resolve) => { setTimeout(resolve, BAZAAR_REST_MS); });
    const second = await send();
    if (second.status === 429) rest = BAZAAR_REST_MS;
    return second;
  } finally {
    setTimeout(release, rest);
  }
}

const SUMMARY_MS = 2 * 60_000;
let summary = null;

/**
 * The lowest bazaar price of every item, in one request: Map of item id to price. It can trail the full
 * listings slightly (11 of 12 matched, the other was 1% out, 1 January 2027), so use it to choose what to
 * look at, not what to pay.
 */
export function getLowestInBazaars(fetch = politeFetch, now = Date.now) {
  if (summary && now() - summary.at < SUMMARY_MS) return summary.prices;
  const prices = getJson('https://weav3r.dev/api/marketplace', 'weav3r.dev, which supplies bazaar listings,', fetch).then((body) => {
    if (!Array.isArray(body.items)) throw new Error('weav3r.dev sent something unexpected. Try again later.');
    return new Map(body.items.filter((item) => item.lowest_price > 1).map((item) => [item.item_id, item.lowest_price]));
  });
  // The promise is kept, so panels asking together share one request. A failure is not.
  const entry = { at: now(), prices };
  summary = entry;
  prices.catch(() => { if (summary === entry) summary = null; });
  return prices;
}

/** The ten cheapest bazaar listings of one item, from weav3r.dev. */
export async function getBazaarListings(itemId, fetch = politeFetch) {
  const body = await getJson(`https://weav3r.dev/api/marketplace/${itemId}?limit=${BAZAAR_PAGE}`, 'weav3r.dev, which supplies bazaar listings,', fetch);
  if (!Array.isArray(body.listings)) throw new Error('weav3r.dev sent something unexpected. Try again later.');
  return body.listings
    .sort((a, b) => a.price - b.price)
    .filter((listing) => listing.price > 1 && listing.quantity > 0) // $1 listings are usually locked or gifts
    .map(({ player_id: seller, quantity, price, last_checked: checked }) => ({ seller, quantity, price, checked }));
}

/**
 * Players who say they buy this item and have traded in the last `hours`, best price first, from weav3r.dev:
 * [{id, price, lastTrade}]. Prices come from their own lists, so they are offers, not promises.
 */
export async function getTraders(itemId, hours, fetch = politeFetch) {
  const body = await getJson(`https://weav3r.dev/api/marketplace/${itemId}/traders?limit=${BAZAAR_PAGE}&tradedWithinHours=${hours}`, 'weav3r.dev, which supplies traders,', fetch);
  if (!Array.isArray(body.traders)) throw new Error('weav3r.dev sent something unexpected. Try again later.');
  return body.traders.filter((trader) => trader.price > 1).sort((a, b) => b.price - a.price)
    .map(({ player_id: id, price, last_trade: lastTrade }) => ({ id, price, lastTrade }));
}

/** How the user flies and what they can carry, or null for each part Torn does not give. */
export async function loadTraveller(client) {
  const [travel, inventory] = await Promise.allSettled([client.request('/user/travel'), client.request('/user/travelinventory')]);
  const capacity = inventory.status === 'fulfilled' ? inventory.value.travelinventory?.capacity?.base : null;
  return {
    method: travel.status === 'fulfilled' ? travel.value.travel?.method ?? null : null,
    capacity: capacity > 0 ? capacity : null,
  };
}
