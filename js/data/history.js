import { HISTORY_FRESH_SECONDS } from '../config.js';
import { toDay } from '../core/series.js';

const PAGE_SIZE = 1000;
const MAX_PAGES = 20; // far beyond the 15 years Torn holds; only a paging fault can reach it
const RESETTLE_DAYS = 2; // the newest days may still change, so they are fetched again

const toRow = ({ timestamp, price, circulation }) => ({ day: toDay(timestamp), price, circulation });

/** Pages backwards from now to `fromSeconds`, or to the start of the record. */
async function fetchRows(client, itemId, fromSeconds, nowSeconds) {
  const rows = new Map();
  let to = nowSeconds;
  for (let page = 0; page < MAX_PAGES; page++) {
    const params = { limit: PAGE_SIZE, sort: 'DESC', to };
    if (fromSeconds) params.from = fromSeconds;
    const { itemhistory } = await client.request(`/market/${itemId}/itemhistory`, params);
    const before = rows.size;
    for (const entry of itemhistory) rows.set(toDay(entry.timestamp), toRow(entry));
    if (itemhistory.length < PAGE_SIZE || rows.size === before) break;
    to = Math.min(...itemhistory.map((entry) => entry.timestamp)) - 1;
  }
  return rows;
}

/** Full daily history, cached. Past days never change, so only recent ones are fetched again. */
export function createHistory({ client, db, now = () => Math.floor(Date.now() / 1000) }) {
  const inFlight = new Map();

  async function load(itemId) {
    const cached = await db.get('history', itemId);
    const nowSeconds = now();
    if (cached && nowSeconds - cached.fetchedAt < HISTORY_FRESH_SECONDS) return cached.rows;
    const lastDay = cached?.rows.at(-1)?.day;
    const from = lastDay === undefined ? null : (lastDay - RESETTLE_DAYS) * 86400;
    const fresh = await fetchRows(client, itemId, from, nowSeconds);
    const merged = new Map((cached?.rows ?? []).map((row) => [row.day, row]));
    for (const [day, row] of fresh) merged.set(day, row);
    const rows = [...merged.values()].sort((a, b) => a.day - b.day);
    // Saved only once complete, so an interrupted download cannot leave a hole in the record.
    await db.set('history', itemId, { rows, fetchedAt: nowSeconds });
    return rows;
  }

  return function getHistory(itemId) {
    if (!inFlight.has(itemId)) {
      inFlight.set(itemId, load(itemId).finally(() => inFlight.delete(itemId)));
    }
    return inFlight.get(itemId);
  };
}
