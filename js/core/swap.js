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

/**
 * Compares the best plan without selling to the best plan after selling from one or two stocks.
 * A swap has to earn back its one-off costs within a year and still be ahead by `minGain` of the
 * money raised, because small modelled gains are easily wiped out by a share price move.
 *
 * Perk stocks and payouts nobody has valued are never offered for sale: their worth is unknown.
 * Two sales at most keeps the advice easy to follow, and covers combining two small blocks.
 */
export function bestSwap({ capital, stocks, tci, saleFee, minGain, ...rest }) {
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
  const better = (a, b) => (b && (!a || b.margin > a.margin) ? b : a);

  let best = null;
  for (const option of options) best = better(best, judge([option]));
  // Pairs are screened on a coarser grid for speed, then the winner is recalculated in full.
  let pair = null;
  for (let i = 0; i < options.length; i++) {
    for (let j = i + 1; j < options.length; j++) {
      if (options[i].stock !== options[j].stock) pair = better(pair, judge([options[i], options[j]], 800));
    }
  }
  if (pair) best = better(best, judge(pair.sales));
  return { base, swap: best && best.margin > 0 ? best : null, considered: options.length };
}
