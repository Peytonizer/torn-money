/**
 * A ceiling on position size, as a share of all units in the game. Torn's API gives no sales
 * volume, so this guards against silly sizes; it does not predict how fast anything will sell.
 */
export function maxUnits(circulation, capShare) {
  if (!circulation) return 0;
  return Math.max(1, Math.floor(circulation * capShare));
}
