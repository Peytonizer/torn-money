// Whether now is a good time to sell something already owned.
import { usualPrices } from './dips.js';
import { priceAt } from './series.js';

const YEARS = 3;

/**
 * What followed earlier rises of this size. The rise is seen one day and sold into the next, then
 * compared with waiting. The size and wait are fixed in advance, not fitted to each item.
 */
export function pastRises({ series, usual, rise, wait, until }) {
  const prices = new Map(series.map((row) => [row.day, row.price]));
  let n = 0;
  let fell = 0;
  let free = -Infinity;
  for (const [day, normal] of usual) {
    const sellDay = day + 1;
    if (day < free || sellDay + wait >= until) continue;
    const seen = prices.get(day);
    const sold = prices.get(sellDay);
    if (seen == null || sold == null || seen < normal * (1 + rise)) continue;
    const later = priceAt(series, sellDay + wait);
    if (later === null) continue;
    n++;
    if (later < sold) fell++;
    free = sellDay + wait;
  }
  return { n, fell };
}

/**
 * Judges one item on today's price against its usual one, with what past rises led to.
 * verdict: 'sell', 'hold' or 'neutral'. reason says which rule decided it.
 * holdUntil is the day a flip or season says to sell; dip is a tested recovery rule for the item.
 */
export function judge({ series, today, rules, holdUntil = null, dip = null }) {
  if (holdUntil !== null) {
    return holdUntil > today ? { verdict: 'hold', reason: 'planned' } : { verdict: 'sell', reason: 'due' };
  }
  const last = series.findLast((row) => row.price !== null);
  const usual = usualPrices(series, today - Math.round(YEARS * 365.25));
  const normal = last && usual.get(last.day);
  if (!normal || last.day < today - 2) return { verdict: 'neutral', reason: 'unknown' };
  const facts = { price: last.price, usual: normal, change: last.price / normal - 1 };
  if (dip && facts.change <= -dip.drop) return { verdict: 'hold', reason: 'recovers', ...facts };
  if (facts.change <= -rules.move) return { verdict: 'neutral', reason: 'low', ...facts };
  if (facts.change < rules.move) return { verdict: 'neutral', reason: 'usual', ...facts };
  const past = pastRises({ series, usual, rise: rules.move, wait: rules.wait, until: today });
  if (past.n < rules.minRises) return { verdict: 'neutral', reason: 'untested', ...facts, ...past };
  return past.fell / past.n >= rules.minFell
    ? { verdict: 'sell', reason: 'high', ...facts, ...past, floor: normal * (1 + rules.move / 2) }
    : { verdict: 'neutral', reason: 'rising', ...facts, ...past };
}
