// One ordered list of what to do next, from everything the app has found.

const ORDER = { free: 0, today: 1, wait: 2 };

/**
 * Moves that need no money come first, then ones that pay back today, then ones that take days. Within
 * each, the biggest profit leads. Cash is handed out in that order, so the list never spends the same
 * money twice: a move there is not enough left for is marked `short` and goes to the end.
 *
 * moves: [{when: 'free' | 'today' | 'wait', profit, cost}]. cash: 0 if unknown, which skips the check.
 */
export function orderMoves(moves, cash) {
  const sorted = [...moves].sort((a, b) => ORDER[a.when] - ORDER[b.when] || (b.profit ?? 0) - (a.profit ?? 0));
  if (!cash) return sorted.map((move) => ({ ...move, short: 0 }));
  let left = cash;
  const ready = [];
  const waiting = [];
  for (const move of sorted) {
    const cost = move.cost ?? 0;
    if (cost <= left) {
      left -= cost;
      ready.push({ ...move, short: 0 });
    } else waiting.push({ ...move, short: cost - left });
  }
  return [...ready, ...waiting];
}
