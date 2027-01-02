// What each part of the user's money is earning, on the same terms: dollars a day and cash tied up.
import { blocksOwned } from './allocate.js';
import { saleProfit } from './trades.js';

const DAY = 86400;

/** A group of logged trades. Unsold stock counts as tied up, or only the quick sales would be measured. */
function fromLog(name, { sales, trades, now, rules }) {
  const bought = [...sales.map((sale) => sale.trade?.boughtAt), ...trades.map((trade) => trade.boughtAt)].filter(Boolean);
  const first = Math.min(...bought, ...sales.map((sale) => sale.soldAt));
  const start = Math.max(now - rules.window * DAY, first);
  const recent = sales.filter((sale) => sale.soldAt >= start);
  if (!recent.length && !trades.length) return null;
  const days = Math.max(1, (now - start) / DAY);
  const tied = (paid, units, from, to) => (paid * units * Math.max(0, to - Math.max(from, start))) / DAY;
  const known = recent.every((sale) => sale.trade?.boughtAt) && trades.every((trade) => trade.boughtAt);
  const dollarDays = recent.reduce((sum, sale) => sum + tied(sale.paid, sale.units, sale.trade?.boughtAt ?? sale.soldAt, sale.soldAt), 0)
    + trades.reduce((sum, trade) => sum + tied(trade.paid, trade.units, trade.boughtAt ?? now, now), 0);
  const profit = recent.reduce((sum, sale) => sum + saleProfit(sale), 0);
  const enough = recent.length >= rules.minSales && days >= rules.minDays;
  return {
    name, profit, sales: recent.length, days, early: !enough, perDay: profit / days,
    capital: known ? dollarDays / days : null,
    rate: known && enough && dollarDays > 0 ? (profit / dollarDays) * 365 : null,
  };
}

/**
 * rentals: [{status, cost_per_day, market_price, upkeep: {property, staff}}], the user's own properties.
 * Returns rows that earn or tie up something, most dollars a day first.
 */
export function earners({ now, deposit, stocks, sales, trades, rentals = [], wage = 0, rules }) {
  const rows = [];
  if (deposit?.start) {
    // The end date already moves when job points are spent, so this is the real daily rate.
    const perDay = deposit.profit / ((deposit.until - deposit.start) / DAY);
    rows.push({ name: 'Bank deposit', perDay, capital: deposit.principal, rate: (perDay * 365) / deposit.principal });
  }
  const paying = stocks.filter((stock) => stock.value > 0 && stock.frequency > 0 && blocksOwned(stock.requirement, stock.shares) > 0);
  if (paying.length) {
    const perDay = paying.reduce((sum, stock) => sum + (blocksOwned(stock.requirement, stock.shares) * stock.value) / stock.frequency, 0);
    const capital = paying.reduce((sum, stock) => sum + stock.shares * stock.price, 0);
    rows.push({ name: 'Stock payouts', perDay, capital, rate: (perDay * 365) / capital, count: paying.length });
  }
  const abroad = (trade) => trade?.source === 'abroad';
  rows.push(
    fromLog('Flips', { sales: sales.filter((sale) => !abroad(sale.trade)), trades: trades.filter((trade) => !abroad(trade)), now, rules }),
    fromLog('Travel', { sales: sales.filter((sale) => abroad(sale.trade)), trades: trades.filter(abroad), now, rules }));
  // A tenant pays the upkeep. While one is being looked for, the owner is assumed to.
  const letting = rentals.filter((property) => ['rented', 'for_rent'].includes(property.status));
  if (letting.length) {
    const perDay = letting.reduce((sum, { status, cost_per_day: rent, upkeep }) => sum + (status === 'rented' ? rent : -(upkeep.property + upkeep.staff)), 0);
    const capital = letting.reduce((sum, property) => sum + property.market_price, 0);
    rows.push({ name: 'Rentals', perDay, capital, rate: capital ? (perDay * 365) / capital : null, count: letting.length });
  }
  if (wage > 0) rows.push({ name: 'Wage', perDay: wage, capital: 0, rate: null });
  return rows.filter(Boolean).sort((a, b) => b.perDay - a.perDay);
}
