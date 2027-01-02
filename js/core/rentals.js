// Whether buying a property to rent out beats leaving the money where it is.

/**
 * A rent someone would plausibly pay for this property: the third lowest asked for one that is no
 * better. Asking rents are not agreed rents, so the low end is used. Null without enough to go on.
 * rentals: [{happy, cost_per_day, modifications}].
 */
export function likelyRent(property, rentals, { happyFrom, happyTo, least, perks }) {
  const similar = rentals.filter((rental) => rental.cost_per_day > 0
    && rental.happy >= property.happy * happyFrom && rental.happy <= property.happy * happyTo
    && perks.every((perk) => !rental.modifications.includes(perk) || property.modifications.includes(perk)));
  if (similar.length < least) return null;
  return { rent: similar.map((rental) => rental.cost_per_day).sort((a, b) => a - b)[2], similar: similar.length };
}

/**
 * The share of the year a property must be let to match `hurdleApr`. Nobody publishes how long they sit
 * empty, so this asks for the answer instead of guessing it. The tenant pays upkeep while it is let, and
 * the owner is assumed to while it is not. Over 1 means it can never get there.
 */
export function letNeeded({ cost, rent, upkeep, hurdleApr }) {
  return ((cost * hurdleApr) / 365 + upkeep) / (rent + upkeep);
}

/** The listing that needs to be let for the least time, or null if none can be judged. */
export function bestToLet({ sales, rentals, hurdleApr, rules }) {
  let best = null;
  for (const sale of sales) {
    const found = sale.cost > 0 && likelyRent(sale, rentals, rules);
    if (!found) continue;
    const needed = letNeeded({ cost: sale.cost, rent: found.rent, upkeep: sale.upkeep, hurdleApr });
    if (!best || needed < best.needed) best = { ...sale, ...found, needed, fullRate: (found.rent * 365) / sale.cost };
  }
  return best;
}
