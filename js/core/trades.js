// The user's own buys and sells. Torn publishes no sales speed, so this is the only real evidence of it.
import { median } from './series.js';

/** What one sale made, after any fee. */
export const saleProfit = ({ units, price, paid, fee }) => units * (price * (1 - fee) - paid);

/** Moves some or all of a held trade into the log. Returns the new {trades, sales}. */
export function recordSale({ trades, sales }, tradeId, { id, units, price, fee, at }) {
  const trade = trades.find((entry) => entry.id === tradeId);
  const sold = Math.min(units, trade?.units ?? 0);
  if (!trade || sold < 1) return { trades, sales };
  const { units: held, ...rest } = trade;
  return {
    trades: trades.flatMap((entry) => (entry !== trade ? [entry] : held > sold ? [{ ...entry, units: held - sold }] : [])),
    // The rest of the trade is kept with the sale, so it can be put back exactly.
    sales: [...sales, { id, itemId: trade.itemId, units: sold, paid: trade.paid, price, fee, soldAt: at, listedAt: trade.listedAt ?? null, trade: rest }],
  };
}

/** Puts a mistaken sale back among the held trades. */
export function undoSale({ trades, sales }, saleId) {
  const sale = sales.find((entry) => entry.id === saleId);
  if (!sale) return { trades, sales };
  const open = trades.some((entry) => entry.id === sale.trade.id);
  return {
    sales: sales.filter((entry) => entry !== sale),
    trades: open ? trades.map((entry) => (entry.id === sale.trade.id ? { ...entry, units: entry.units + sale.units } : entry))
      : [...trades, { ...sale.trade, units: sale.units }],
  };
}

/** Per item: sales, units, profit, and the typical hours from listing to sale where that is known. */
export function itemRecords(sales) {
  const groups = new Map();
  for (const sale of sales) groups.set(sale.itemId, [...(groups.get(sale.itemId) ?? []), sale]);
  return new Map([...groups].map(([itemId, list]) => {
    const waits = list.filter((sale) => sale.listedAt).map((sale) => (sale.soldAt - sale.listedAt) / 3600);
    return [itemId, {
      itemId, n: list.length, units: list.reduce((sum, sale) => sum + sale.units, 0),
      profit: list.reduce((sum, sale) => sum + saleProfit(sale), 0),
      timed: waits.length, hours: waits.length ? median(waits) : null,
    }];
  }));
}
