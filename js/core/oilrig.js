// Oil rig perks that change a bank deposit: Oil Mogul shortens it, Fat Cat raises the limit.

const DAY = 86400;
const POINTS_HOUR = 18 * 3600; // job points arrive daily at 18:00 Torn time (wiki.torn.com/wiki/Company)

const firstNumber = (text, fallback) => Number(text.match(/\d+/)?.[0] ?? fallback);

/**
 * The bank perks a job gives right now, or null outside an oil rig. Costs come live from Torn.
 * job: /user/job, companies: /torn/companies, points: job points held for that company type.
 */
export function rigPerks(job, companies, points) {
  if (job?.type !== 'company') return null;
  const type = companies.find((company) => company.id === job.type_id);
  if (type?.name !== 'Oil Rig') return null;
  const perk = (name) => type.specials.find((special) => special.name === name && special.rating <= job.rating);
  const mogul = perk('Oil Mogul');
  const fatCat = perk('Fat Cat');
  return {
    rating: job.rating,
    points,
    cost: mogul?.cost > 0 ? mogul.cost : null,
    // Fallbacks are the wiki's figures, used only if Torn's text has no number in it.
    hours: mogul ? firstNumber(mogul.effect, 1) : 0,
    limitBoost: fatCat ? firstNumber(fatCat.effect, 50) / 100 : 0,
  };
}

/** When a deposit ends if job points are spent on it now, and then each day as they arrive. */
export function earlyFinish({ now, until, rig }) {
  if (!rig?.cost || until <= now) return null;
  let end = until;
  let { points } = rig;
  function spend(at) {
    const uses = Math.min(Math.floor(points / rig.cost), Math.ceil((end - at) / (rig.hours * 3600)));
    points -= uses * rig.cost;
    end = Math.max(at, end - uses * rig.hours * 3600);
    return uses;
  }
  const usesNow = spend(now);
  const endIfSpentNow = end;
  let next = Math.floor(now / DAY) * DAY + POINTS_HOUR;
  if (next <= now) next += DAY;
  for (; next < end; next += DAY) {
    points += rig.rating;
    spend(next);
  }
  return { usesNow, pointsNow: usesNow * rig.cost, endIfSpentNow, end };
}

/** What one job point is worth when spent shortening a deposit of this size. */
export const pointWorth = (principal, apr, rig) => (principal * apr * rig.hours) / (365 * 24 * rig.cost);
