import { STATS } from '../core/battlestats.js';

const DAY = 86400;

/** Every four weeks, on fixed days so saved records are reused, plus yesterday. */
export function recordDays(today, { step, history }) {
  const days = [];
  for (let day = Math.ceil((today - history) / step) * step; day < today - 1; day += step) days.push(day);
  return [...days, today - 1];
}

const complete = (values) => STATS.every((stat) => typeof values[stat] === 'number');

/** Past battle stats from Torn's own records, plus today's if the key can read them. */
export async function loadBattleStats({ client, db, today, sampling }) {
  const { id } = (await client.request('/user/basic')).profile;
  const saved = await db.get('cache', 'battlestats');
  // Another player's key must not be shown this one's history.
  const cache = saved?.playerId === id ? saved : { playerId: id, days: {} };
  const problems = new Set();
  const note = (error) => { problems.add(error.message); return null; };
  const wanted = recordDays(today, sampling);
  const [live] = await Promise.all([
    client.request('/user/battlestats').then(({ battlestats }) => Object.fromEntries(STATS.map((stat) => [stat, battlestats[stat].value])), note),
    ...wanted.filter((day) => !(day in cache.days)).map(async (day) => {
      const body = await client.request('/user/personalstats', { stat: STATS.join(','), timestamp: day * DAY }).catch(note);
      if (!body) return;
      const values = Object.fromEntries((Array.isArray(body.personalstats) ? body.personalstats : []).map(({ name, value }) => [name, value]));
      // Yesterday may not be recorded yet, so a gap that recent is asked about again.
      if (complete(values)) cache.days[day] = values;
      else if (day < today - 2) cache.days[day] = null;
    }),
  ]);
  await db.set('cache', 'battlestats', cache);
  const points = Object.entries(cache.days).filter(([day, values]) => values && Number(day) < today)
    .map(([day, values]) => ({ day: Number(day), ...values })).sort((a, b) => a.day - b.day);
  if (live && complete(live)) points.push({ day: today, ...live });
  return { points, live: Boolean(live), problems: [...problems] };
}
