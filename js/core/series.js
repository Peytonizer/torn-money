// Daily price series. A row is {day, price, circulation}; day is an integer UTC day number,
// because Torn time is UTC. A series is ascending with at most one row per day.

const SECONDS_PER_DAY = 86400;

export const toDay = (unixSeconds) => Math.floor(unixSeconds / SECONDS_PER_DAY);
export const dayFromDate = (year, month, date) => Date.UTC(year, month - 1, date) / 86400000;
export const isoDay = (day) => new Date(day * 86400000).toISOString().slice(0, 10);
export const yearOf = (day) => new Date(day * 86400000).getUTCFullYear();

/** Index of the first row with row.day >= day. */
export function lowerBound(series, day) {
  let low = 0;
  let high = series.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (series[middle].day < day) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * Mean traded price within halfWindow days of `day`, or null if nothing sold.
 * Gaps are never interpolated or carried forward: an invented price would become an invented profit.
 */
export function priceAt(series, day, halfWindow = 1) {
  let total = 0;
  let count = 0;
  for (let i = lowerBound(series, day - halfWindow); i < series.length; i++) {
    if (series[i].day > day + halfWindow) break;
    if (series[i].price !== null) {
      total += series[i].price;
      count++;
    }
  }
  return count ? total / count : null;
}

export function latest(series, field) {
  for (let i = series.length - 1; i >= 0; i--) {
    if (series[i][field] !== null) return { day: series[i].day, value: series[i][field] };
  }
  return null;
}

export function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
