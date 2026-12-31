// Where net worth is heading. Prices, payouts and bank rates are held at today's values.
import { bankApr, bestPlan, bestTerm, blocksOwned } from './allocate.js';
import { earlyFinish } from './oilrig.js';

const DAY = 86400;
const dayOf = (year, month, date) => Date.UTC(year, month, date) / (DAY * 1000);

/** The year being worked towards: 2027 until it ends, then whichever year it is. */
export function goalYear(today, first) {
  const year = Math.max(first, new Date(today * DAY * 1000).getUTCFullYear());
  return { year, firstDay: dayOf(year, 0, 1), lastDay: dayOf(year, 11, 31) };
}

/**
 * How much of a running deposit is already inside Torn's net worth. The API does not say whether its
 * bank figure includes the profit still to come, so this reads it off the user's own numbers.
 */
export function countedDeposit(deposit, bankFigure) {
  if (!deposit) return { counted: 0, upfront: false };
  const upfront = bankFigure > deposit.principal + deposit.profit / 2;
  return { counted: upfront ? deposit.payout : deposit.principal, upfront };
}

/**
 * Walks forward a day at a time. With `reinvest`, money is put to work by the same plan the Stocks
 * page shows, now and whenever a deposit ends. Without it, deposits end and are not renewed.
 *
 * Buying shares or making a deposit does not change net worth, so only income is added up.
 * Returns the daily path and the gain from each source.
 */
export function project({
  total, today, lastDay, now, settings, stocks, terms, rules, bankFigure, extraPerDay = 0, reinvest = true,
}) {
  const term = bestTerm(terms.map((entry) => ({ ...entry, apr: entry.baseApr })));
  const limit = rules.depositLimit * (1 + (settings.rig?.limitBoost ?? 0));
  const { counted, upfront } = countedDeposit(settings.deposit, bankFigure);
  const gains = { bank: 0, stocks: 0, extra: 0 };
  const points = [{ day: today, value: total }];
  let held = stocks;
  let { cash } = settings;
  let deposit = settings.deposit && {
    payout: settings.deposit.payout, counted,
    end: earlyFinish({ now, until: settings.deposit.until, rig: settings.rig })?.end ?? settings.deposit.until,
  };
  // A deposit typed in by hand has no end date, so the bank is left out rather than guessed at.
  const bankKnown = Boolean(deposit) || !settings.bankBusy;
  let nextPlan = today;

  function invest(day, capital, bankRoom) {
    const tci = held.find((stock) => stock.acronym === 'TCI');
    const plan = bestPlan({ capital, stocks: held, tci, baseApr: term.baseApr, merits: settings.merits, bankRoom, rules, fillBank: settings.fillBank, steps: 2000 });
    const bought = new Map(plan.purchases.map((item) => [item.stock.id, item.shares]));
    if (plan.buysTci) bought.set(tci.id, tci.requirement - tci.shares);
    held = held.map((stock) => ({ ...stock, shares: stock.shares + (bought.get(stock.id) ?? 0) }));
    cash -= capital - plan.spare;
    if (plan.deposit < 1) return;
    const owned = held.find((stock) => stock.acronym === 'TCI');
    const apr = bankApr(term.baseApr, settings.merits, Boolean(owned) && owned.shares >= owned.requirement, rules);
    const payout = plan.deposit * (1 + (apr * term.days) / 365);
    const start = Math.max(now, day * DAY);
    const until = start + term.days * DAY;
    // Points are spent on each deposit in turn, so every later one starts from none.
    const rig = settings.rig && { ...settings.rig, points: 0 };
    deposit = { payout, counted: upfront ? payout : plan.deposit, end: earlyFinish({ now: start, until, rig })?.end ?? until };
    gains.bank += deposit.counted - plan.deposit;
  }

  function review(day) {
    if (deposit && deposit.end <= Math.max(now, day * DAY)) {
      gains.bank += deposit.payout - deposit.counted;
      cash += deposit.payout;
      deposit = null;
      nextPlan = day;
    }
    if (!reinvest || day < nextPlan) return;
    nextPlan = day + term.days;
    // While a deposit runs, only money that will not fit in the next one goes into blocks.
    const free = deposit ? Math.min(cash, cash + deposit.payout - limit) : cash;
    if (free > 0) invest(day, free, deposit || !bankKnown ? 0 : limit);
  }

  review(today);
  for (let day = today + 1; day <= lastDay; day++) {
    const paid = held.reduce((sum, stock) => sum + dailyIncome(stock), 0);
    gains.stocks += paid;
    gains.extra += extraPerDay;
    cash += paid + extraPerDay;
    review(day);
    points.push({ day, value: total + gains.bank + gains.stocks + gains.extra });
  }
  return {
    points, gains, upfront, bankKnown, final: points.at(-1).value,
    shareValue: held.reduce((sum, stock) => sum + stock.shares * stock.price, 0),
  };
}

function dailyIncome({ requirement, shares, value, frequency }) {
  if (!(value > 0) || !frequency) return 0;
  return (blocksOwned(requirement, shares) * value) / frequency;
}

/** Carries the last year's gain forward at the same dollars a day. Null without about a year of history. */
export function samePace({ history, total, today, lastDay }) {
  const start = history.find((point) => point.day >= today - 380);
  if (!start || today - start.day < 330) return null;
  const perDay = (total - start.value) / (today - start.day);
  return { perDay, final: total + perDay * (lastDay - today) };
}

/** The first day a path reaches the target, or null. */
export const reaches = (points, target) => points.find((point) => point.value >= target)?.day ?? null;
