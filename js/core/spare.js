// How much money is free for flips, and what it has to beat.
import { bankApr, blockOption, blocksOwned, parsePayout, payoutValue } from './allocate.js';
import { earlyFinish } from './oilrig.js';

/** Adds the user's shares and a dollar payout value to Torn's stock list. */
export function valueStocks(listed, settings, { itemPrices, pointPrice, fee }) {
  return listed.map((stock) => {
    const payout = parsePayout(stock.description);
    return {
      ...stock, payout, shares: settings.shares[stock.id] ?? 0, ...settings.holdings[stock.id],
      value: stock.frequency
        ? payoutValue(payout, { itemPrices, pointPrice, fee, override: settings.payoutValues[stock.id] }) : null,
    };
  });
}

/**
 * The bank is the bar while there is room in it. Money over the limit cannot go there, so its bar is
 * the best stock block still for sale. A deposit that job points can end now counts as available.
 */
export function spareMoney({ settings, stocks, baseApr, rules, now }) {
  const tci = stocks.find((stock) => stock.acronym === 'TCI');
  const apr = bankApr(baseApr, settings.merits, Boolean(tci) && tci.shares >= tci.requirement, rules);
  const limit = rules.depositLimit * (1 + (settings.rig?.limitBoost ?? 0));
  const finish = settings.deposit && earlyFinish({ now, until: settings.deposit.until, rig: settings.rig });
  const canEndNow = Boolean(finish) && finish.endIfSpentNow <= now;
  const bankOpen = canEndNow || !settings.bankBusy;
  const liquid = settings.cash + (canEndNow ? settings.deposit.payout : 0);
  const blockRate = Math.max(0, ...stocks.filter((stock) => stock.value > 0 && stock.frequency > 0)
    .map((stock) => blockOption(stock, blocksOwned(stock.requirement, stock.shares) + 1).rate));
  const overflow = liquid + (canEndNow ? 0 : settings.deposit?.payout ?? 0) > limit || !bankOpen;
  return {
    canEndNow, bankOpen, limit,
    against: overflow ? 'stocks' : 'bank',
    hurdleApr: overflow ? Math.min(apr, blockRate) : apr,
    budget: bankOpen && overflow ? Math.max(0, liquid - limit) : liquid,
  };
}
