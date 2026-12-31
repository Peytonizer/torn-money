// Where battle stats are heading, judged only by how fast they have grown before.
export const STATS = ['strength', 'defense', 'speed', 'dexterity'];
const LONGEST = 3 * 365;

/** A stat on any day, read between the records either side. Null outside them. */
export function valueAt(points, day, stat) {
  const after = points.findIndex((point) => point.day >= day);
  if (after < 0) return null;
  const b = points[after];
  if (b.day === day) return b[stat];
  if (after === 0) return null;
  const a = points[after - 1];
  return a[stat] + ((b[stat] - a[stat]) * (day - a.day)) / (b.day - a.day);
}

/** Carries each stat forward from `from` at its earlier pace. Null if the records do not go back far enough. */
export function growth(points, from, model) {
  const pace = {};
  for (const stat of STATS) {
    const start = valueAt(points, from - model.days, stat);
    const end = valueAt(points, from, stat);
    if (start === null || end === null || (model.compound && start <= 0)) return null;
    pace[stat] = { end, rate: model.compound ? Math.log(end / start) / model.days : (end - start) / model.days };
  }
  return (days) => {
    const result = Object.fromEntries(STATS.map((stat) => {
      const { end, rate } = pace[stat];
      return [stat, model.compound ? end * Math.exp(rate * days) : end + rate * days];
    }));
    return { ...result, total: STATS.reduce((sum, stat) => sum + result[stat], 0) };
  };
}

const totalAt = (points, day) => {
  const values = STATS.map((stat) => valueAt(points, day, stat));
  return values.includes(null) ? null : values.reduce((sum, value) => sum + value, 0);
};

/** Total error as a share of total growth, so slow growers do not look well predicted. */
function miss(points, origins, model, horizon) {
  let error = 0;
  let gained = 0;
  for (const day of origins) {
    const actual = totalAt(points, day + horizon);
    error += Math.abs(growth(points, day, model)(horizon).total - actual);
    gained += Math.abs(actual - totalAt(points, day));
  }
  return gained > 0 ? error / gained : null;
}

/**
 * Picks the way of projecting that worked best in the older records, then scores it on newer ones it
 * was not picked from. Without enough records, the first that can be used is taken, unscored.
 */
export function chooseModel(points, { models, horizon, step, minChecks }) {
  const last = points.at(-1).day;
  const longest = Math.max(...models.map((model) => model.days));
  const origins = [];
  for (let day = points[0].day + longest; day + horizon <= last; day += step) {
    if (models.every((model) => growth(points, day, model))) origins.push(day);
  }
  const scored = origins.slice(Math.ceil(origins.length / 2));
  // Outcomes used for picking must be known before the first scored forecast is made.
  const picking = origins.filter((day) => day + horizon <= scored[0]);
  if (picking.length >= minChecks && scored.length >= minChecks) {
    const ranked = models.map((model) => ({ model, miss: miss(points, picking, model, horizon) }))
      .filter((entry) => entry.miss !== null).sort((a, b) => a.miss - b.miss);
    const score = ranked.length ? miss(points, scored, ranked[0].model, horizon) : null;
    if (score !== null) return { model: ranked[0].model, miss: score, checks: scored.length };
  }
  const usable = models.find((model) => growth(points, last, model));
  const span = last - points[0].day;
  return { model: usable ?? { days: span, label: `your pace over the last ${span} days` }, miss: null, checks: 0 };
}

/** Days until a stat (or the total) reaches a target, or null if that is over three years away. */
export function daysUntil(forecast, stat, target) {
  if (forecast(LONGEST)[stat] < target) return null;
  let low = 0;
  let high = LONGEST;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (forecast(middle)[stat] >= target) high = middle;
    else low = middle + 1;
  }
  return low;
}
