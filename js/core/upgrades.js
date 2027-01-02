// Whether carrying more, or flying faster, pays for itself.

/** Profit per hour of the best trip, or 0 if none makes money. Staying home is always an option. */
export const bestPerHour = (trips) => Math.max(0, ...trips.filter((trip) => trip.bag.length).map((trip) => trip.perHour));

/**
 * What an upgrade adds for the same hours in the air.
 * cost: paid once and gone. invested: money tied up but kept, such as shares, charged at `apr`.
 * payback is in days, null if it never pays back or has nothing to pay back.
 */
export function judgeUpgrade({ before, after, hours, cost = 0, invested = 0, apr = 0 }) {
  const perHour = after - before;
  const perDay = perHour * hours - (invested * apr) / 365;
  return { perHour, perDay, payback: cost > 0 && perDay > 0 ? cost / perDay : null };
}
