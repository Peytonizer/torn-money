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

// weav3r.dev is free, and refused more after about 35 requests at a faster pace (1 January 2027). Every
// panel shares this queue, so two of them loading together do not double the rate.
const BAZAAR_GAP_MS = 1000;
let bazaarTurn = Promise.resolve();
async function politeFetch(url, options) {
  const turn = bazaarTurn;
  let release;
  bazaarTurn = new Promise((resolve) => { release = resolve; });
  await turn;
  setTimeout(release, BAZAAR_GAP_MS);
  // Waiting in the queue should not use up the request's time limit.
  return globalThis.fetch(url, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) });
}

/** The cheapest bazaar listings of one item, from weav3r.dev. */
export async function getBazaarListings(itemId, fetch = politeFetch) {
  const body = await getJson(`https://weav3r.dev/api/marketplace/${itemId}`, 'weav3r.dev, which supplies bazaar listings,', fetch);
  if (!Array.isArray(body.listings)) throw new Error('weav3r.dev sent something unexpected. Try again later.');
  return body.listings
    .sort((a, b) => a.price - b.price)
    .filter((listing) => listing.price > 1 && listing.quantity > 0) // $1 listings are usually locked or gifts
    .map(({ player_id: seller, quantity, price, last_checked: checked }) => ({ seller, quantity, price, checked }));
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
