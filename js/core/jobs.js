// What a company job is worth a day: pay, plus perks that can be given a price.
import { parsePayout, payoutValue } from './allocate.js';
import { pointWorth, rigPerks } from './oilrig.js';

/**
 * Dollars from one use of a perk, or null. Only wording that is nothing but an amount of cash, points or an
 * item is trusted. "Lowers costs by $500" is not a payment, so anything longer is left for the user to judge.
 */
export function perkCash(effect, prices) {
  const text = effect.trim().replace(/^(?:gain|receive|get|earn)\s+/i, '').replace(/\.$/, '');
  if (!/^\$\s?[\d,]+$|^[\d,]+\s*x?\s+points?$|^[\d,]+\s*x\s+.+$/i.test(text)) return null;
  return payoutValue(parsePayout(text), prices);
}

/** Perks a company type gives at this rating, with what each is worth for every job point spent on it. */
export function perksAt(type, rating, prices) {
  return type.specials.filter((special) => special.rating <= rating).sort((a, b) => a.rating - b.rating).map((special) => {
    const cash = special.cost > 0 ? perkCash(special.effect, prices) : null;
    return { ...special, perPoint: cash === null ? null : cash / special.cost };
  });
}

/**
 * Dollars a day from a job. A company gives one job point a day for each star, and a point is spent once, so
 * only the best use of them counts. `own` is the user's figure for perks that have no price.
 * bank: {principal, apr, spare}: the deposit points would shorten, and money that does not fit under the usual limit.
 */
export function jobWorth({ type, rating, pay = 0, own = 0, prices, bank, rules }) {
  const perks = perksAt(type, rating, prices);
  let best = perks.reduce((top, perk) => (perk.perPoint > (top?.perPoint ?? 0) ? perk : top), null);
  let room = 0;
  const rig = rigPerks({ type: 'company', type_id: type.id, rating }, [type], 0);
  if (rig?.cost && bank.principal > 0) {
    const perPoint = pointWorth(bank.principal, bank.apr, rig);
    if (perPoint > (best?.perPoint ?? 0)) best = { name: 'Oil Mogul', perPoint };
  }
  if (rig?.limitBoost) room = (Math.min(bank.spare, rules.depositLimit * rig.limitBoost) * bank.apr) / 365;
  const points = best ? best.perPoint * rating : 0;
  return { perks, best, pay, points, room, own, total: pay + points + room + own };
}

/** Companies by what they take in for each worker. Wages are private, so this only shows who could pay well. */
export function rankCompanies(companies) {
  return companies.filter((company) => company.employees.hired > 0)
    .map((company) => ({ ...company, perWorker: company.income.weekly / 7 / company.employees.hired }))
    .sort((a, b) => b.perWorker - a.perWorker);
}
