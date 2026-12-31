// Stock blocks and bank deposits. Rules and sources are in ../config.js.

const YEAR = 365;

/** Shares needed in total to hold `blocks` blocks: each costs double the one before (1, 3, 7…). */
export const sharesForBlocks = (requirement, blocks) => (2 ** blocks - 1) * requirement;

export function blocksOwned(requirement, shares) {
  let blocks = 0;
  while (shares >= sharesForBlocks(requirement, blocks + 1)) blocks++;
  return blocks;
}

const amount = (text) => Number(text.replaceAll(',', ''));

/**
 * Reads a payout from Torn's own benefit text, so a changed dividend is picked up by itself.
 * Anything it does not recognise is 'unknown' and stays unvalued rather than being guessed.
 */
export function parsePayout(description) {
  const text = description.trim();
  const cash = text.match(/\$\s?([\d,]+)/);
  if (cash) return { type: 'cash', quantity: amount(cash[1]) };
  const points = text.match(/^([\d,]+)\s*x?\s+points?\b/i);
  if (points) return { type: 'points', quantity: amount(points[1]) };
  const item = text.match(/^([\d,]+)\s*x\s+(.+?)\.?$/i);
  if (item) return { type: 'item', quantity: amount(item[1]), name: item[2].trim() };
  return { type: 'unknown' };
}

/**
 * Dollar value of one payout, or null if it has no market price. `override` is the user's own
 * valuation, for things like energy or a random property.
 */
export function payoutValue(payout, { itemPrices, pointPrice, fee, override }) {
  if (override !== undefined && override !== null) return override;
  if (payout.type === 'cash') return payout.quantity;
  if (payout.type === 'points') return pointPrice ? payout.quantity * pointPrice : null;
  if (payout.type === 'item') {
    const price = itemPrices.get(payout.name.toLowerCase());
    return price ? payout.quantity * price * (1 - fee) : null;
  }
  return null;
}

/** Yearly bank rate as a fraction. Merits scale the base rate, and TCI scales the result. */
export const bankApr = (baseApr, merits, hasTci, rules) => (
  baseApr * (1 + rules.meritStep * merits) * (hasTci ? 1 + rules.tciBonus : 1)
);

export const bestTerm = (terms) => terms.reduce((best, term) => (term.apr > best.apr ? term : best));

/** Cost and yearly income of owning `target` blocks, compared with what is held now. */
export function blockOption(stock, target) {
  const owned = blocksOwned(stock.requirement, stock.shares);
  const shares = Math.max(0, sharesForBlocks(stock.requirement, target) - stock.shares);
  const cost = Math.ceil(shares * stock.price);
  const income = (target - owned) * stock.value * (YEAR / stock.frequency);
  return { target, shares, cost, income, rate: cost > 0 ? income / cost : null };
}

/**
 * Splits new money between blocks and the bank for the most yearly income.
 *
 * Blocks are all-or-nothing, so buying by best return first can strand cash. This is a
 * multiple-choice knapsack: for each stock pick how many blocks to reach, then bank the rest.
 * Shares already held are left alone; they only make the next block cheaper.
 *
 * With `fillBank`, the bank is filled first and only the rest can buy blocks, even where dipping into
 * the deposit would earn slightly more.
 *
 * stocks: [{id, requirement, frequency, price, shares, value}], value being dollars per payout.
 */
export function allocate({ capital, stocks, apr, bankRoom, fillBank = false, steps = 4000 }) {
  if (fillBank && bankRoom > 0) {
    const deposit = Math.min(capital, bankRoom);
    const rest = allocate({ capital: capital - deposit, stocks, apr, bankRoom: 0, steps });
    const income = rest.income + deposit * apr;
    return { ...rest, deposit, income, rate: capital ? income / capital : 0 };
  }
  // Costs round up to a step, so a plan can never cost more than the cash available.
  const step = Math.max(1, Math.ceil(capital / steps));
  const size = Math.floor(capital / step);
  let best = new Float64Array(size + 1);
  const choices = [];
  const groups = stocks.filter((stock) => stock.value > 0 && stock.frequency > 0).map((stock) => {
    const options = [];
    for (let target = blocksOwned(stock.requirement, stock.shares) + 1; ; target++) {
      const option = blockOption(stock, target);
      const weight = Math.ceil(option.cost / step);
      if (weight > size) break;
      options.push({ ...option, weight });
    }
    return { stock, options };
  });
  for (const { options } of groups) {
    const next = best.slice();
    const choice = new Int8Array(size + 1).fill(-1);
    options.forEach((option, index) => {
      for (let budget = option.weight; budget <= size; budget++) {
        const income = best[budget - option.weight] + option.income;
        if (income > next[budget]) {
          next[budget] = income;
          choice[budget] = index;
        }
      }
    });
    best = next;
    choices.push(choice);
  }
  let budget = 0;
  let top = -1;
  for (let candidate = 0; candidate <= size; candidate++) {
    const total = best[candidate] + Math.min(capital - candidate * step, bankRoom) * apr;
    if (total > top) {
      top = total;
      budget = candidate;
    }
  }
  const purchases = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const index = choices[i][budget];
    if (index < 0) continue;
    const option = groups[i].options[index];
    purchases.push({ stock: groups[i].stock, ...option });
    budget -= option.weight;
  }
  purchases.sort((a, b) => b.rate - a.rate);
  const spent = purchases.reduce((sum, item) => sum + item.cost, 0);
  const deposit = Math.min(capital - spent, bankRoom);
  const income = purchases.reduce((sum, item) => sum + item.income, 0) + deposit * apr;
  return { purchases, deposit, spare: capital - spent - deposit, income, rate: capital ? income / capital : 0 };
}

/** Best plan with and without buying the TCI block, whose only income is the better bank rate. */
export function bestPlan({ capital, stocks, tci, baseApr, merits, bankRoom, rules, fillBank = false, steps }) {
  const ownsTci = Boolean(tci) && tci.shares >= tci.requirement;
  const plain = {
    ...allocate({ capital, stocks, bankRoom, fillBank, steps, apr: bankApr(baseApr, merits, ownsTci, rules) }), buysTci: false,
  };
  if (!tci || ownsTci || !bankRoom) return plain;
  const cost = Math.ceil((tci.requirement - tci.shares) * tci.price);
  if (cost > capital - (fillBank ? bankRoom : 0)) return plain;
  const boosted = allocate({ capital: capital - cost, stocks, bankRoom, fillBank, steps, apr: bankApr(baseApr, merits, true, rules) });
  if (boosted.income <= plain.income) return plain;
  return { ...boosted, rate: boosted.income / capital, buysTci: true, tciCost: cost };
}

/** What the next bank merit level would add in a year. Level n costs n merits. */
export function nextMerit({ deposit, baseApr, merits, hasTci, rules }) {
  if (merits >= rules.maxMerits) return null;
  const gain = deposit * (bankApr(baseApr, merits + 1, hasTci, rules) - bankApr(baseApr, merits, hasTci, rules));
  return { level: merits + 1, cost: merits + 1, gain, gainPerMerit: gain / (merits + 1) };
}
