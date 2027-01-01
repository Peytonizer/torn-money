import { PACE_DAYS } from '../config.js';
import { awardStat, daysToGo } from '../core/award-effort.js';

const DAY = 86400;
const MOST_STATS = 10; // to a request

/** Days to go for each locked award whose stat Torn records: Map of award key to days. */
export async function loadPace({ client, awards, today }) {
  const wanted = awards.filter((award) => !award.unlocked && award.progress)
    .flatMap((award) => { const stat = awardStat(award.description); return stat ? [{ award, stat }] : []; });
  const stats = [...new Set(wanted.map((entry) => entry.stat))];
  const groups = Array.from({ length: Math.ceil(stats.length / MOST_STATS) }, (_, i) => stats.slice(i * MOST_STATS, (i + 1) * MOST_STATS));
  const on = async (day) => new Map((await Promise.all(groups.map((group) => client.request('/user/personalstats', { stat: group.join(','), timestamp: day * DAY }))))
    .flatMap(({ personalstats }) => (Array.isArray(personalstats) ? personalstats : []).map(({ name, value }) => [name, value])));
  const [recent, before] = await Promise.all([on(today - 1), on(today - 1 - PACE_DAYS)]);
  return new Map(wanted.map(({ award, stat }) => [award.key, daysToGo({ progress: award.progress, before: before.get(stat), recent: recent.get(stat), days: PACE_DAYS })]));
}
