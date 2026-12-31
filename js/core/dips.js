// Short trades: buy an item that has just dropped below its usual price, sell when it recovers.
import { median, priceAt } from './series.js';

const LOOKBACK = 30; // the usual price is the median of this many days
const MIN_PRICES = 20;
const YEARS = 3; // older markets had different fees and habits
const DROPS = [0.08, 0.12, 0.2];
const HOLDS = [3, 7, 14];
const MIN_TESTS = 5;

/** The usual price before each day: a Map of day to the median of the 30 days before it. */
export function usualPrices(series, from) {
  const usual = new Map();
  let start = 0;
  for (let i = 0; i < series.length; i++) {
    const { day } = series[i];
    while (series[start].day < day - LOOKBACK) start++;
    if (day < from) continue;
    const prices = series.slice(start, i).map((row) => row.price).filter((price) => price !== null);
    if (prices.length >= MIN_PRICES) usual.set(day, median(prices));
  }
  return usual;
}

/** The most worth paying after a drop. Half the drop recovered means the chance has mostly gone. */
export const priceLimit = (usual, drop) => usual * (1 - drop / 2);

/**
 * Every past trade under one rule, never overlapping. The drop is seen one day and bought the next,
 * so a single odd average cannot count as both the bargain and the purchase.
 */
export function dipTrades({ series, usual, drop, hold, fee, until }) {
  const prices = new Map(series.map((row) => [row.day, row.price]));
  const trades = [];
  let free = -Infinity;
  for (const [day, normal] of usual) {
    const buyDay = day + 1;
    if (day < free || buyDay + hold >= until) continue;
    const seen = prices.get(day);
    const buy = prices.get(buyDay);
    if (seen == null || buy == null || seen > normal * (1 - drop) || buy > priceLimit(normal, drop)) continue;
    const sell = priceAt(series, buyDay + hold);
    if (sell === null) continue;
    trades.push({ day, net: (sell * (1 - fee)) / buy - 1 });
    free = buyDay + hold;
  }
  return trades;
}

/**
 * Picks the best rule on the older half of the record and scores it on the newer half, so the figures
 * shown are for trades the choice never saw. Null unless it held up.
 */
export function testDips({ series, fee, hurdleDaily, today, minGain, minWins, worstAllowed }) {
  const from = today - Math.round(YEARS * 365.25);
  const middle = Math.round((from + today) / 2);
  const usual = usualPrices(series, from);
  let best = null;
  for (const drop of DROPS) {
    for (const hold of HOLDS) {
      const cost = (1 + hurdleDaily) ** hold - 1;
      const trades = dipTrades({ series, usual, drop, hold, fee, until: today }).map((trade) => ({ ...trade, gain: trade.net - cost }));
      const older = trades.filter((trade) => trade.day < middle).map((trade) => trade.gain);
      const newer = trades.filter((trade) => trade.day >= middle).map((trade) => trade.gain);
      if (older.length < MIN_TESTS || newer.length < MIN_TESTS) continue;
      const score = median(older) / Math.sqrt(hold); // a quick gain can be repeated sooner
      if (!best || score > best.score) best = { drop, hold, score, older, newer };
    }
  }
  if (!best || median(best.older) < minGain) return null;
  const { drop, hold, newer } = best;
  const wins = newer.filter((gain) => gain > 0).length;
  const gain = median(newer);
  const worst = Math.min(...newer);
  return gain >= minGain && wins / newer.length >= minWins && worst >= worstAllowed
    ? { drop, hold, n: newer.length, wins, gain, worst } : null;
}

/** Whether the rule applies now, going by the newest day on record. Null if not. */
export function dipNow({ series, drop, today }) {
  const last = series.findLast((row) => row.price !== null);
  if (!last || last.day < today - 2) return null;
  const usual = usualPrices(series, last.day).get(last.day);
  return usual && last.price <= usual * (1 - drop) ? { usual, price: last.price, limit: priceLimit(usual, drop), below: 1 - last.price / usual } : null;
}
