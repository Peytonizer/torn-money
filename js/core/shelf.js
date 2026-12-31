// Whether a foreign shelf will have stock when you land. Shelves sell out, stay empty for a wait that
// barely changes, then refill, so the next few cycles can be played forward.

const MINUTE = 60;
const DRAWS = 200;

// The same spread of luck every time, so an answer does not flicker between redraws.
function* luck(seed) {
  let state = seed;
  for (;;) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    yield state / 2 ** 32;
  }
}

/** A multiplier with a middle of 1, between 1/spread and spread. */
const vary = (random, spread) => spread ** (2 * random - 1);

/**
 * What is known about one shelf, in minutes, or null if there is too little to go on.
 * entry: one item from the restock feed. quantity: units there now.
 */
export function readShelf(entry, quantity, now) {
  if (!entry?.wait) return null;
  const wait = entry.wait / MINUTE;
  const rate = entry.sellRate > 0 ? entry.sellRate : null;
  const cycle = entry.interval ? entry.interval / MINUTE : null;
  // How long a full shelf lasts is what is left of the usual gap between refills. Without that gap, what
  // is there now is taken as a full shelf, which can only make the answer too cautious.
  const lasts = cycle ? Math.max(cycle - wait, 5) : quantity > 0 && rate ? Math.max(quantity / rate, 5) : null;
  if (!lasts || (quantity > 0 && !rate)) return null;
  const emptyFor = quantity > 0 ? null : entry.soldOut ? Math.max(0, (now - entry.soldOut) / MINUTE) : null;
  if (quantity <= 0 && emptyFor === null) return null;
  return { quantity, wait, rate, lasts, emptyFor };
}

/** The chance, from 0 to 1, that the shelf has stock at each of the given minutes from now. */
export function stockChances(shelf, minutes, { rateSpread, waitSpread, lastSpread }) {
  const random = luck(12345);
  const next = () => random.next().value;
  const hits = new Array(minutes.length).fill(0);
  const furthest = Math.max(...minutes);
  for (let draw = 0; draw < DRAWS; draw++) {
    const spells = []; // [from, to] with stock
    let time;
    if (shelf.quantity > 0) {
      time = shelf.quantity / (shelf.rate * vary(next(), rateSpread));
      spells.push([0, time]);
      time += shelf.wait * vary(next(), waitSpread);
    } else {
      const wait = shelf.wait * vary(next(), waitSpread);
      time = wait - shelf.emptyFor;
      // Overdue: it could come at any moment, or have come and gone unseen.
      if (time < 0) time = next() * shelf.wait * 0.2;
    }
    while (time <= furthest) {
      const end = time + shelf.lasts * vary(next(), lastSpread);
      spells.push([time, end]);
      time = end + shelf.wait * vary(next(), waitSpread);
    }
    minutes.forEach((minute, i) => { if (spells.some(([from, to]) => minute >= from && minute < to)) hits[i]++; });
  }
  return hits.map((count) => count / DRAWS);
}
