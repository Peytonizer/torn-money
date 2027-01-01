/**
 * Judges one of the user's own bazaar listings against live competition.
 * suggested: what compareVenues would list at, with the user's own listing left out.
 * Small gaps are left alone: chasing every dollar just starts a price war.
 */
export function judgeListing({ price, suggested, average, undercutBy, raiseBy }) {
  if (price > suggested * (1 + undercutBy)) return { verdict: 'undercut', price: suggested };
  // A gap in today's listings does not mean buyers will pay more than usual.
  const ceiling = Math.min(suggested, average);
  if (price < ceiling * (1 - raiseBy)) return { verdict: 'cheap', price: ceiling };
  return { verdict: 'fine', price };
}
