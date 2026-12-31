// Turning backtests into a shortlist someone can act on.
import { backtest, nextTrade } from './backtest.js';
import { maxUnits } from './liquidity.js';
import { latest, lowerBound, median, priceAt } from './series.js';

/** Backtests one item around one event, with the position size and next dates that follow. */
export function evaluateFlip({ item, series, event, years, fee, hurdleDaily, today, liquidityCap }) {
  const result = backtest({ series, event, years, fee, hurdleDaily, today });
  if (result.status !== 'ok') return { item, series, result };
  // Testing hundreds of items guarantees some lucky ones, so an item that was not predicted in
  // advance cannot be rated strong.
  const predicted = event.itemNames.includes(item.name);
  const confidence = result.confidence === 'strong' && !predicted ? 'moderate' : result.confidence;
  const price = latest(series, 'price')?.value ?? 0;
  const units = maxUnits(latest(series, 'circulation')?.value, liquidityCap);
  return {
    item, series, result, predicted, confidence, price, units,
    stake: units * price,
    extra: units * price * result.medianExcess,
    next: result.suggested && nextTrade(event, result.suggested, today),
  };
}

/** Price on a day compared with the average of the 180 days before it. Below 1 is cheap. */
export function relativePrice(series, day) {
  const price = priceAt(series, day);
  let total = 0;
  let count = 0;
  for (let i = lowerBound(series, day - 180); i < series.length && series[i].day < day - 1; i++) {
    if (series[i].price !== null) {
      total += series[i].price;
      count++;
    }
  }
  return price !== null && count >= 90 ? price / (total / count) : null;
}

/**
 * Whether a tested flip is good enough to put in front of someone unasked. Much stricter than the
 * manual scan, because every item is tried against every event: it needs the top rating before the
 * scanning cap, a real margin, and no bad year.
 */
export function shortlisted({ result, predicted }) {
  if (result.status !== 'ok' || !result.suggested) return false;
  const rated = result.confidence === 'strong' || (predicted && result.confidence === 'moderate');
  return rated && result.n >= 6 && result.medianExcess >= 0.05 && result.worst >= -0.1;
}

/** The part of a shortlisted flip worth storing: enough to show it later without testing again. */
export function flipRecord(row, event) {
  const { item, series, result, predicted } = row;
  const ratios = result.perYear.map((entry) => relativePrice(series, entry.buyDay)).filter((value) => value !== null);
  return {
    itemId: item.id, eventId: event.id, predicted, n: result.n,
    wins: Math.round(result.hitRate * result.n),
    gain: result.medianExcess, worst: result.worst, suggested: result.suggested,
    usualRelative: median(ratios),
  };
}

// Neighbouring events find the same seasonal move. Gains this close are the same finding, and the
// event nearest the buying date is the one that explains it.
const SAME_GAIN = 0.05;

/** Sorts records into flips to buy now and flips coming up, with one entry per item. */
export function schedule(records, events, today, ahead = 30) {
  const byEvent = new Map(events.map((event) => [event.id, event]));
  const found = new Map();
  for (const record of records) {
    const event = byEvent.get(record.eventId);
    const next = event && nextTrade(event, record.suggested, today);
    if (!next || next.buyDay > today + ahead) continue;
    const entry = { ...record, event, ...next, open: next.buyDay <= today + 3 };
    found.set(record.itemId, [...(found.get(record.itemId) ?? []), entry]);
  }
  // Compared with the top gain, not pairwise, so the order of records cannot change the answer.
  const all = [...found.values()].map((entries) => {
    const top = Math.max(...entries.map((entry) => entry.gain));
    return entries.filter((entry) => entry.gain >= top - SAME_GAIN)
      .reduce((a, b) => (Math.abs(b.suggested.buyOffset) < Math.abs(a.suggested.buyOffset) ? b : a));
  });
  return {
    now: all.filter((entry) => entry.open).sort((a, b) => b.gain - a.gain),
    soon: all.filter((entry) => !entry.open).sort((a, b) => a.buyDay - b.buyDay),
  };
}

/** Splits a budget over flips in order, limited by each item's position size and share of budget. */
export function shareBudget(entries, budget, largestShare) {
  let left = budget;
  return entries.map((entry) => {
    const spend = Math.min(entry.units * entry.price, budget * largestShare, left);
    const units = entry.price > 0 ? Math.floor(spend / entry.price) : 0;
    left -= units * entry.price;
    return { ...entry, buyUnits: units, spend: units * entry.price };
  });
}
