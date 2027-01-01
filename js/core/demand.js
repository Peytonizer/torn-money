// Whether anyone is likely to buy an item. Torn gives no sales volume, so this uses what it and traders do show.

/** Days in the last `window` with at least one sale. Torn gives no price for a day when nothing sold. */
export function soldDays(series, window) {
  const last = series.at(-1)?.day;
  return series.filter((row) => row.day > last - window && row.price !== null).length;
}

/**
 * What traders would dependably pay: the third best offer, since the top one or two can be mistakes or
 * small orders. Null with fewer than three.
 * offers: [{price}] in any order.
 */
export const dependableOffer = (offers) => [...offers].sort((a, b) => b.price - a.price)[2]?.price ?? null;

/** Whether traders would at least give the money back, so the stock cannot get stuck. */
export const canGetOut = (offer, cost) => offer !== null && offer !== undefined && offer >= cost;
