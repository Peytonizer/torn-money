import { DIP_RULES, HURDLE_TERM_DAYS, MIN_POSITION, SALE_FEES, SCAN_TYPES } from '../config.js';
import { dailyRate } from '../core/backtest.js';
import { testDips, usualPrices } from '../core/dips.js';
import { evaluateFlip, flipRecord, shortlisted } from '../core/flips.js';
import { maxUnits } from '../core/liquidity.js';
import { latest, toDay, yearOf } from '../core/series.js';

const VERSION = 2; // raise when the test or shortlist rules change, so old results are dropped
const KEEP_SECONDS = 30 * 86400; // seasonal patterns move once a year, so a monthly rescan is plenty
const HURDLE_DRIFT = 0.05; // a smaller change in the return to beat is not worth a rescan
const SAVE_EVERY = 5;

/** Items worth the download: seasonal types where a sensible position is worth having. */
export const scanTargets = (items, liquidityCap) => items
  .map((item) => ({ item, stake: maxUnits(item.circulation, liquidityCap) * item.marketPrice }))
  .filter(({ item, stake }) => SCAN_TYPES.includes(item.type) && stake >= MIN_POSITION)
  .sort((a, b) => b.stake - a.stake)
  .map(({ item }) => item);

/**
 * Tests every worthwhile item against every event in the background. It outlives page changes,
 * saves as it goes, and picks up where it stopped the next time the app is open.
 */
export function createScanner({ getHistory, db, now = () => Math.floor(Date.now() / 1000), pause = () => new Promise((resolve) => setTimeout(resolve)) }) {
  const listeners = new Set();
  let state = { status: 'idle', done: 0, total: 0, records: [], dips: [], error: null };
  let running = null;
  let wanted = null; // what the latest start asked for, so a changed setting stops an old scan

  function publish(changes) {
    state = { ...state, ...changes };
    listeners.forEach((listener) => listener(state));
  }

  async function scan({ items, events, settings, hurdleApr }, mine) {
    const today = toDay(now());
    const signature = JSON.stringify([VERSION, settings.saleVenue, settings.lookbackYears, settings.liquidityCap, yearOf(today)]);
    let saved = await db.get('cache', 'scan');
    if (!saved || saved.signature !== signature || now() - saved.startedAt > KEEP_SECONDS
      || Math.abs(saved.hurdleApr - hurdleApr) > HURDLE_DRIFT) {
      saved = { signature, hurdleApr, startedAt: now(), tested: [], records: [], dips: [] };
    }
    const targets = scanTargets(items, settings.liquidityCap);
    const tested = new Set(saved.tested);
    const left = targets.filter((item) => !tested.has(item.id));
    publish({ status: 'running', total: targets.length, done: targets.length - left.length, records: saved.records, dips: saved.dips, error: null, hurdleApr: saved.hurdleApr });
    const common = {
      years: Array.from({ length: settings.lookbackYears + 1 }, (_, i) => yearOf(today) - settings.lookbackYears + i),
      fee: SALE_FEES[settings.saleVenue].fee,
      hurdleDaily: dailyRate(saved.hurdleApr, HURDLE_TERM_DAYS),
      today, liquidityCap: settings.liquidityCap,
    };
    let failures = 0;
    for (const [i, item] of left.entries()) {
      if (mine !== wanted) return;
      try {
        const series = await getHistory(item.id);
        for (const event of events) {
          const row = evaluateFlip({ item, series, event, ...common });
          if (shortlisted(row)) saved.records.push(flipRecord(row, event));
        }
        const dip = testDips({ series, fee: common.fee, hurdleDaily: common.hurdleDaily, today, ...DIP_RULES });
        if (dip) {
          const last = latest(series, 'price').day;
          saved.dips.push({ itemId: item.id, usual: usualPrices(series, last).get(last) ?? null, ...dip });
        }
        saved.tested.push(item.id);
      } catch (error) {
        // Only an item-specific error is skipped, and it is tried again next time.
        if (error.code !== 6) throw error;
        failures++;
      }
      if (i % SAVE_EVERY === SAVE_EVERY - 1 || i === left.length - 1) await db.set('cache', 'scan', saved);
      publish({ done: targets.length - left.length + i + 1, records: [...saved.records], dips: [...saved.dips] });
      await pause();
    }
    if (mine === wanted) publish({ status: 'done', failures });
  }

  return {
    get state() { return state; },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Starts a scan unless one is already going. */
    start(options) {
      const { saleVenue, lookbackYears, liquidityCap } = options.settings;
      const mine = JSON.stringify([saleVenue, lookbackYears, liquidityCap]);
      if (running && mine === wanted) return running;
      const previous = running;
      wanted = mine;
      const current = (async () => {
        await previous; // it stops at its next item, and must let go of the lock first
        if (mine !== wanted) return;
        try {
          // One tab at a time, so two tabs do not both download everything.
          if (globalThis.navigator?.locks) {
            await navigator.locks.request('torn-money-scan', { ifAvailable: true }, async (lock) => {
              if (lock) await scan(options, mine);
              else {
                const { records = [], dips = [] } = (await db.get('cache', 'scan')) ?? {};
                publish({ status: 'elsewhere', records, dips });
              }
            });
          } else await scan(options, mine);
        } catch (error) {
          // Torn's errors have a code. Anything else is the connection, often a phone locking.
          publish({ status: 'failed', error: error.code ? error.message : 'the connection was interrupted.' });
        } finally {
          if (running === current) running = null;
        }
      })();
      running = current;
      return current;
    },
  };
}
