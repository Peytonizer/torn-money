// Points: whether to use them, hold them or sell them.
import { hurdleReturn } from './backtest.js';
import { lowerBound, median, priceAt } from './series.js';

/**
 * Holding for `days`, over and over, working back from today. The stretches do not overlap, so each one is a
 * separate sample instead of the same rise counted many times.
 */
export function holdTest({ points, days, hurdleDaily, today, years }) {
  const bar = hurdleReturn(hurdleDaily, days);
  const gains = [];
  for (let end = today - 1; end - days >= today - years * 365; end -= days) {
    const bought = priceAt(points, end - days);
    const sold = priceAt(points, end);
    if (bought && sold) gains.push(sold / bought - 1);
  }
  return { days, n: gains.length, typical: median(gains), beat: gains.filter((gain) => gain > bar).length, bar };
}

/** The share of the last `days` on which points cost less than they do now. */
export function dearerThan({ points, price, today, days = 365 }) {
  const recent = points.slice(lowerBound(points, today - days)).filter((row) => row.price !== null);
  return recent.length ? { share: recent.filter((row) => row.price < price).length / recent.length, n: recent.length } : null;
}

/** What energy costs from a refill and from Xanax. A refill fills the bar, so it is worth most when empty. */
export function energyCosts({ pointPrice, refillPoints, bar, xanaxPrice, xanaxEnergy }) {
  const refill = pointPrice * refillPoints;
  return { refill, perRefill: bar ? refill / bar : null, perXanax: xanaxPrice ? xanaxPrice / xanaxEnergy : null };
}
