// The next bank deposit: how long for, and whether to own TCI only while it is being made.
import { bankApr } from './allocate.js';

/**
 * Each way of making one deposit, best first, as dollars a year if it were repeated.
 *
 * The TCI bonus is fixed when the deposit is made, so the shares can be sold straight after. They cannot be
 * sold before it, which means their cost is missing from the deposit unless there is money to spare.
 *
 * capital: everything available on deposit day, including `cash`, which is available `lead` days before it.
 * lasts: days the deposit really runs, if job points shorten it. otherIncome: dollars a year that money
 * outside the bank could earn.
 */
export function depositWays({ capital, cash, lead, days, lasts = days, baseApr, merits, tci, limit, rules, saleFee, otherIncome = () => 0 }) {
  const way = (kind, { cost = 0, wait = 0, held = 0, fee = 0, kept = 0 }) => {
    const deposit = Math.max(0, Math.min(capital - cost, limit));
    const apr = bankApr(baseApr, merits, kind !== 'plain', rules);
    const interest = (deposit * apr * days) / 365;
    const beside = (otherIncome(Math.max(0, capital - deposit - kept)) * lasts) / 365;
    const idle = (otherIncome(held) * rules.tciHoldDays) / 365;
    return { kind, deposit, apr, interest, cost, fee, wait, yearly: ((interest + beside - idle - fee) * 365) / (lasts + wait) };
  };
  if (tci && tci.shares >= tci.requirement) return [way('owned', {})];
  const ways = [way('plain', {})];
  const cost = tci ? Math.ceil((tci.requirement - tci.shares) * tci.price) : 0;
  if (cost > 0 && cost < capital) {
    const ready = cash >= cost && lead >= rules.tciHoldDays;
    const wait = ready ? 0 : rules.tciHoldDays;
    const held = ready ? cost : 0;
    ways.push(way('brief', { cost, wait, held, fee: cost * saleFee }), way('keep', { cost, wait, held, kept: cost }));
  }
  return ways.sort((a, b) => b.yearly - a.yearly);
}

/** How far TCI could fall while it is held before buying it just for the deposit was a mistake. */
export function roomToFall({ brief, plain, lasts }) {
  return ((brief.yearly - plain.yearly) * (lasts + brief.wait)) / 365 / brief.cost;
}
