const DAY_MS = 86400000;
const plain = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Days since 1970 of the next such date, counting today. */
export function nextDate(today, month, day) {
  const year = new Date(today * DAY_MS).getUTCFullYear();
  const thisYear = Date.UTC(year, month - 1, day) / DAY_MS;
  return thisYear >= today ? thisYear : Date.UTC(year + 1, month - 1, day) / DAY_MS;
}

/** Adds rarity, guide advice and dates to the awards the player has not earned. */
export function describeAwards({ awards, catalogue, advice, today, effort = () => ({}) }) {
  const known = new Map(catalogue.map((entry) => [entry.key, entry]));
  const easy = new Map(advice.easy.map((entry) => [plain(entry.name), entry]));
  const days = new Map(advice.days.map((entry) => [plain(entry.name), entry]));
  return awards.filter((award) => !award.unlocked).map((award) => {
    const { holders = null, oldCrimes = false } = known.get(award.key) ?? {};
    const found = easy.get(plain(award.name));
    const date = days.get(plain(award.name));
    const { current, target } = award.progress ?? {};
    return {
      ...award, holders, oldCrimes,
      guides: found?.guides ?? [], tip: found?.tip ?? null,
      day: date ? nextDate(today, date.month, date.day) : null,
      days: null, cost: null, how: null, ...effort(award),
      done: target > 0 ? Math.min(1, Math.max(0, current / target)) : null,
    };
  });
}

/**
 * Sorts locked awards into lists. Each award appears once, in the first list that suits it, except
 * that `rest` holds only those no other list took.
 */
export function rankAwards(awards, { closeFrom, closeLimit, commonLimit, fastDays, fastLimit, buyMost, buyLimit }) {
  const left = new Set(awards);
  function take(suits, order, limit = Infinity) {
    const taken = [...left].filter(suits).sort(order).slice(0, limit);
    taken.forEach((award) => left.delete(award));
    return taken;
  }
  const byHolders = (a, b) => (b.holders ?? -1) - (a.holders ?? -1);
  const dated = take((award) => award.day !== null, (a, b) => a.day - b.day);
  const fast = take((award) => !award.oldCrimes && award.days !== null && award.days <= fastDays, (a, b) => a.days - b.days, fastLimit);
  const buy = take((award) => !award.oldCrimes && award.cost !== null && award.cost <= buyMost, (a, b) => a.cost - b.cost, buyLimit);
  const close = take((award) => !award.oldCrimes && award.done >= closeFrom, (a, b) => b.done - a.done || byHolders(a, b), closeLimit);
  const easy = take((award) => !award.oldCrimes && award.guides.length > 0, (a, b) => b.guides.length - a.guides.length || byHolders(a, b));
  // Competition awards depend on an event or a purchase, so many holders does not make them easy.
  const common = take((award) => !award.oldCrimes && award.holders !== null && award.category !== 'competitions', byHolders, commonLimit);
  const rest = take(() => true, (a, b) => (b.done ?? -1) - (a.done ?? -1) || byHolders(a, b));
  return { fast, buy, close, easy, dated, common, rest };
}
