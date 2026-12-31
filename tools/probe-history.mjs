// Reports how much daily price history Torn's API holds for a few items.
// The seasonal backtester depends on this: each annual event gives one sample per year.
// The key comes from the environment, so it never appears in a command line or a URL.

const API = 'https://api.torn.com/v2';
const DAY = 86400;
const PAGE_SIZE = 1000;
const MAX_PAGES = 20; // about 50 years of days, so only a paging fault can reach it

// Names, not ids, so a wrong id cannot silently probe the wrong item.
const ITEM_NAMES = ['Xanax', 'Cannabis', 'Bottle of Beer', 'Love Juice', 'Panda Plushie'];

const key = process.env.TORN_API_KEY?.trim();
if (!key) {
  console.error('Set TORN_API_KEY to a Public access key first. See the README.');
  process.exit(1);
}

async function get(path, params = {}) {
  const url = `${API}${path}?${new URLSearchParams(params)}`;
  const response = await fetch(url, { headers: { Authorization: `ApiKey ${key}` } });
  const body = await response.json();
  // Torn returns errors with HTTP 200. Stop at once: repeated bad-key calls risk an IP ban.
  if (body.error) throw new Error(`Torn API error ${body.error.code}: ${body.error.error}`);
  return body;
}

async function fullHistory(id) {
  const byDay = new Map();
  let to = Math.floor(Date.now() / 1000);
  for (let page = 0; page < MAX_PAGES; page++) {
    const { itemhistory } = await get(`/market/${id}/itemhistory`, {
      limit: PAGE_SIZE, sort: 'DESC', to,
    });
    const before = byDay.size;
    for (const row of itemhistory) byDay.set(Math.floor(row.timestamp / DAY), row);
    if (byDay.size === before) break; // empty page, or nothing new
    to = Math.min(...itemhistory.map((row) => row.timestamp)) - 1;
  }
  return [...byDay].sort(([a], [b]) => a - b);
}

const isoDate = (day) => new Date(day * DAY * 1000).toISOString().slice(0, 10);

try {
  const { items } = await get('/torn/items');
  for (const name of ITEM_NAMES) {
    const item = items.find((candidate) => candidate.name === name);
    if (!item) {
      console.log(`${name}: not found in the item list`);
      continue;
    }
    const history = await fullHistory(item.id);
    if (history.length === 0) {
      console.log(`${name}: no history`);
      continue;
    }
    const first = history[0][0];
    const last = history.at(-1)[0];
    const span = last - first + 1;
    const priced = history.filter(([, row]) => row.price !== null).length;
    console.log(
      `${name} (${item.id}): ${isoDate(first)} to ${isoDate(last)}, ` +
      `${(span / 365.25).toFixed(1)} years, ${span - history.length} missing days, ` +
      `${history.length - priced} days without a price`,
    );
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
