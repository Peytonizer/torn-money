// Museum sets: groups of items the museum swaps for points.
import { hurdleReturn } from './backtest.js';
import { eventWindow } from './events.js';
import { median, priceAt } from './series.js';

/**
 * Matches a set to Torn's live items. Returns null if an item is missing or is not what the set
 * expects, so a wrong id can never quietly misprice a set.
 */
export function resolveSet(set, itemsById) {
  const members = set.items.map(({ id, quantity }) => ({ item: itemsById.get(id), quantity }));
  const valid = members.every(({ item }) => item
    && (!set.nameContains || item.name.includes(set.nameContains))
    && (!set.itemType || item.type === set.itemType));
  return valid ? { ...set, members } : null;
}

/** Cost of one set at Torn's market values, or null if any piece has no value. */
export function setCost(members) {
  let total = 0;
  for (const { item, quantity } of members) {
    if (!item.marketPrice) return null;
    total += item.marketPrice * quantity;
  }
  return total;
}

/** Cost of buying `wanted` units from the cheapest listings up, and how many were available. */
export function buyFromListings(listings, wanted) {
  let left = wanted;
  let cost = 0;
  for (const { price, amount } of [...listings].sort((a, b) => a.price - b.price)) {
    if (left <= 0) break;
    const taken = Math.min(amount, left);
    cost += taken * price;
    left -= taken;
  }
  return { cost, bought: wanted - left };
}

/** Daily cost of a whole set. A day missing any piece's price is null, never a cheaper set. */
export function setSeries(histories) {
  const days = new Map();
  for (const { series, quantity } of histories) {
    for (const { day, price } of series) {
      if (price === null) continue;
      const entry = days.get(day) ?? { total: 0, pieces: 0 };
      entry.total += price * quantity;
      entry.pieces++;
      days.set(day, entry);
    }
  }
  return [...days].sort(([a], [b]) => a - b)
    .map(([day, { total, pieces }]) => ({ day, price: pieces === histories.length ? total : null, circulation: null }));
}

/**
 * Buying sets ahead of Museum Day, exchanging them on the day for bonus points, then selling the
 * points. Every buying lead is returned for every year: nothing is picked with hindsight.
 */
export function museumDayTest({ costs, points, event, years, leads, sellAfter, setPoints, bonus, hurdleDaily, today }) {
  const perYear = years.map((year) => {
    const { startDay } = eventWindow(event, year);
    const sellDay = startDay + sellAfter;
    const pointPrice = sellDay > today ? null : priceAt(points, sellDay);
    return {
      year,
      returns: leads.map((lead) => {
        const cost = priceAt(costs, startDay - lead);
        if (cost === null || pointPrice === null) return null;
        return (setPoints * (1 + bonus) * pointPrice) / cost - 1 - hurdleReturn(hurdleDaily, lead + sellAfter);
      }),
    };
  }).filter((row) => row.returns.some((value) => value !== null));
  const summary = leads.map((_, i) => {
    const values = perYear.map((row) => row.returns[i]).filter((value) => value !== null);
    return { n: values.length, median: median(values), wins: values.filter((value) => value > 0).length };
  });
  return { perYear, summary };
}
