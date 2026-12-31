// Should any stock blocks be sold to fund something better?
import { bestPlan, blocksOwned, sharesForBlocks } from './allocate.js';

const YEAR = 365;

/** What is given up, and raised, by selling down to `keep` blocks. */
export function saleOption(stock, keep, saleFee) {
  const owned = blocksOwned(stock.requirement, stock.shares);
  const shares = stock.shares - sharesForBlocks(stock.requirement, keep);
  const gross = shares * stock.price;
  const blocks = owned - keep;
  return {
    stock, keep, blocks, shares, gross,
    proceeds: Math.floor(gross * (1 - saleFee)),
    incomeLost: blocks * stock.value * (YEAR / stock.frequency),
    // One-off costs: the sale fee, plus the part-earned payout, assumed to be lost.
    oneOff: gross * saleFee + (blocks * stock.value * (stock.progress ?? 0)) / stock.frequency,
  };
}

/** Yearly return on what the last block held would sell for: the first candidate to let go. */
export function holdReturn(stock, saleFee) {
  const owned = blocksOwned(stock.requirement, stock.shares);
  if (!owned || !stock.frequency || !(stock.value > 0)) return null;
  const { incomeLost } = saleOption(stock, owned - 1, saleFee);
  const shares = sharesForBlocks(stock.requirement, owned) - sharesForBlocks(stock.requirement, owned - 1);
  return incomeLost / (shares * stock.price * (1 - saleFee));
}

/** Yearly income from following a swap result: its plan less the payouts given up, or the plan without selling. */
export const yearlyIncome = ({ base, swap }) => (swap
  ? swap.plan.income - swap.sales.reduce((sum, sale) => sum + sale.incomeLost, 0) : base.income);

/**
 * When keeping the bank full rules out something better by a small margin, what it would take to have
 * both. full and free are bestSwap results with and without fillBank. Null if nothing is close.
 */
export function nearMiss({ full, free, capital, bankRoom, within }) {
  const plan = free.swap?.plan ?? free.base;
  const money = capital + (free.swap?.proceeds ?? 0);
  const short = Math.min(money, bankRoom) - plan.deposit;
  const extra = yearlyIncome(free) - yearlyIncome(full);
  return money >= bankRoom && plan.purchases.length && short > 0 && short <= bankRoom * within && extra > 0 ? { short, extra, plan, swap: free.swap } : null;
}

/**
 * Compares the best plan without selling to the best plan after selling from one or two stocks.
 * A swap has to earn back its one-off costs within a year and still be ahead by `minGain` of the
 * money raised, because small modelled gains are easily wiped out by a share price move.
 *
 * Perk stocks and payouts nobody has valued are never offered for sale: their worth is unknown.
 * Two sales at most keeps the advice easy to follow, and covers combining two small blocks.
 */
export function bestSwap({ capital, stocks, tci, saleFee, minGain, extraSaleGain, ...rest }) {
  const plan = (cash, sold, steps) => bestPlan({
    ...rest, capital: cash, tci, steps, stocks: stocks.filter((stock) => !sold.includes(stock.id)),
  });
  const base = plan(capital, []);
  const options = stocks
    .filter((stock) => stock.value > 0 && stock.frequency > 0 && stock !== tci)
    .flatMap((stock) => {
      const owned = blocksOwned(stock.requirement, stock.shares);
      return Array.from({ length: owned }, (_, keep) => saleOption(stock, keep, saleFee));
    });

  function judge(sales, steps) {
    const proceeds = sales.reduce((sum, sale) => sum + sale.proceeds, 0);
    const after = plan(capital + proceeds, sales.map((sale) => sale.stock.id), steps);
    const lost = sales.reduce((sum, sale) => sum + sale.incomeLost, 0);
    const oneOff = sales.reduce((sum, sale) => sum + sale.oneOff, 0);
    const gain = after.income - lost - base.income;
    return { sales, plan: after, proceeds, gain, oneOff, margin: gain - oneOff - minGain * proceeds };
  }
  const byMargin = (a, b) => b.margin - a.margin;
  const singles = options.map((option) => judge([option])).sort(byMargin);
  // Pairs are screened on a coarser grid for speed, then the winner is recalculated in full.
  let pair = null;
  for (let i = 0; i < options.length; i++) {
    for (let j = i + 1; j < options.length; j++) {
      if (options[i].stock === options[j].stock) continue;
      const result = judge([options[i], options[j]], 800);
      if (!pair || result.margin > pair.margin) pair = result;
    }
  }
  if (pair) pair = judge(pair.sales);
  const worthwhile = [...singles, pair].filter((result) => result && result.margin > 0);
  const single = worthwhile.find((result) => result !== pair);
  // A second sale has to earn its place: near-ties go to the swap with fewer trades.
  const usePair = worthwhile.includes(pair) && (!single || pair.margin > single.margin * (1 + extraSaleGain));
  const swap = (usePair ? pair : single) ?? null;
  const runnerUp = worthwhile.filter((result) => result !== swap).sort(byMargin)[0] ?? null;
  return { base, swap, runnerUp, considered: options.length };
}
