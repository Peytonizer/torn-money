import { eventWindow } from './events.js';
import { median, priceAt } from './series.js';

// Offsets are days from the event's first day. The wide default covers both seasonal shapes:
// stocking up before demand arrives, and buying an event's glut to sell once supply dries up.
export const DEFAULT_GRID = { buyFrom: -180, buyTo: 60, sellFrom: -14, sellTo: 240, step: 7, minHold: 7 };

export const MIN_YEARS = 3;

// Placebo shifts closer than this overlap the real season, so they would not be a fair comparison.
const PLACEBO_GUARD_DAYS = 35;

/** Daily rate equivalent to rolling a bank deposit of `termDays` at a simple annual rate. */
export const dailyRate = (apr, termDays) => (1 + (apr * termDays) / 365) ** (1 / termDays) - 1;

export const hurdleReturn = (daily, days) => (1 + daily) ** days - 1;

export function trade(series, buyDay, sellDay, fee) {
  const buy = priceAt(series, buyDay);
  const sell = priceAt(series, sellDay);
  if (buy === null || sell === null || buy <= 0) return null;
  return { buyDay, sellDay, buy, sell, days: sellDay - buyDay, netReturn: (sell * (1 - fee)) / buy - 1 };
}

function range(from, to, step) {
  const values = [];
  for (let value = from; value <= to; value += step) values.push(value);
  return values;
}

/** Every offset pair with its trade in each year (null where a price is missing or in the future). */
function evaluateGrid({ series, event, years, fee, hurdleDaily, grid, today }) {
  const starts = years.map((year) => eventWindow(event, year).startDay);
  // Prices are looked up once per offset, not once per pair: a scan covers hundreds of items.
  const priceTable = (offsets) => new Map(offsets.map((offset) => [
    offset, starts.map((start) => (start + offset > today ? null : priceAt(series, start + offset))),
  ]));
  const buyOffsets = range(grid.buyFrom, grid.buyTo, grid.step);
  const sellOffsets = range(grid.sellFrom, grid.sellTo, grid.step);
  const buys = priceTable(buyOffsets);
  const sells = priceTable(sellOffsets);
  const pairs = [];
  for (const buyOffset of buyOffsets) {
    for (const sellOffset of sellOffsets) {
      const days = sellOffset - buyOffset;
      if (days < grid.minHold) continue;
      const hurdle = hurdleReturn(hurdleDaily, days);
      const trades = starts.map((start, i) => {
        const buy = buys.get(buyOffset)[i];
        const sell = sells.get(sellOffset)[i];
        if (buy === null || sell === null || buy <= 0) return null;
        const netReturn = (sell * (1 - fee)) / buy - 1;
        return {
          buyDay: start + buyOffset, sellDay: start + sellOffset, buy, sell, days, netReturn,
          excess: netReturn - hurdle,
        };
      });
      pairs.push({ buyOffset, sellOffset, days, trades });
    }
  }
  return pairs;
}

/** Best pair by median excess, ignoring the year at `skip`. Ties go to the shorter hold. */
function bestPair(pairs, skip, minTrades) {
  let best = null;
  for (const pair of pairs) {
    const excesses = [];
    pair.trades.forEach((item, i) => { if (item && i !== skip) excesses.push(item.excess); });
    if (excesses.length < minTrades) continue;
    const score = median(excesses);
    if (!best || score > best.score || (score === best.score && pair.days < best.pair.days)) {
      best = { pair, score, count: excesses.length };
    }
  }
  return best;
}

/**
 * Where the out-of-sample result sits among the same trades moved to other times of year (0 to 1).
 * An item that simply rises all the time does as well at any date, so it lands near the middle.
 */
function placeboPercentile(series, scored, fee, today) {
  const actual = median(scored.map((item) => item.netReturn));
  let below = 0;
  let total = 0;
  for (let shift = PLACEBO_GUARD_DAYS; shift <= 365 - PLACEBO_GUARD_DAYS; shift += 7) {
    // Shift backwards so that recent years still have a completed trade to compare with.
    const returns = [];
    for (const item of scored) {
      if (item.sellDay - shift > today) continue;
      const moved = trade(series, item.buyDay - shift, item.sellDay - shift, fee);
      if (moved) returns.push(moved.netReturn);
    }
    if (returns.length < MIN_YEARS) continue;
    const shifted = median(returns);
    total++;
    if (shifted < actual) below++;
    else if (shifted === actual) below += 0.5;
  }
  return total ? below / total : null;
}

/** Starting judgements, not probabilities. The UI must not present them as odds. */
export function rateConfidence({ n, hitRate, placeboPct, medianExcess }) {
  if (medianExcess <= 0) return 'none';
  if (n >= 5 && hitRate >= 0.8 && placeboPct >= 0.9) return 'strong';
  if (n >= 4 && hitRate >= 0.7 && placeboPct >= 0.75) return 'moderate';
  return 'weak';
}

/**
 * Tests buying and selling an item around an event. Each year is scored with offsets chosen from
 * the other years only, so headline figures never come from the data that picked the dates.
 */
export function backtest({ series, event, years, fee, hurdleDaily, today, grid = DEFAULT_GRID }) {
  const pairs = evaluateGrid({ series, event, years, fee, hurdleDaily, grid, today });
  const perYear = [];
  years.forEach((year, i) => {
    // Require as many training years as would leave MIN_YEARS overall once this one is added back.
    const best = bestPair(pairs, i, MIN_YEARS - 1);
    const scored = best?.pair.trades[i];
    if (scored) {
      perYear.push({ year, buyOffset: best.pair.buyOffset, sellOffset: best.pair.sellOffset, ...scored });
    }
  });
  if (perYear.length < MIN_YEARS) return { status: 'insufficient', n: perYear.length, perYear };

  const excesses = perYear.map((item) => item.excess);
  const fitted = bestPair(pairs, -1, MIN_YEARS);
  const result = {
    status: 'ok',
    n: perYear.length,
    perYear,
    medianExcess: median(excesses),
    medianReturn: median(perYear.map((item) => item.netReturn)),
    hitRate: excesses.filter((value) => value > 0).length / excesses.length,
    worst: Math.min(...perYear.map((item) => item.netReturn)),
    placeboPct: placeboPercentile(series, perYear, fee, today),
    // Refitted on every year: the dates to use next time, not evidence of how well they work.
    suggested: fitted && {
      buyOffset: fitted.pair.buyOffset, sellOffset: fitted.pair.sellOffset, days: fitted.pair.days,
    },
  };
  return { ...result, confidence: rateConfidence(result) };
}

/** The next time the suggested trade can be entered, including one whose buy week is open now. */
export function nextTrade(event, suggested, today, graceDays = 7) {
  const thisYear = new Date(today * 86400000).getUTCFullYear();
  for (let year = thisYear - 1; year <= thisYear + 2; year++) {
    const { startDay } = eventWindow(event, year);
    const buyDay = startDay + suggested.buyOffset;
    if (buyDay + graceDays >= today) return { year, buyDay, sellDay: startDay + suggested.sellOffset };
  }
  return null;
}
