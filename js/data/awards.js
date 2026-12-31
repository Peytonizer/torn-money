// The categories in Torn's API file, v6.29.2, checked 2027-01-01. Progress is only given when a
// category is named, so `all` is no use here.
export const HONOR_CATEGORIES = ['attacking', 'camo', 'weapons', 'education', 'crimes', 'drugs', 'jail', 'hospital', 'travel', 'gym', 'level', 'competitions', 'money', 'items', 'commitment', 'casino', 'missions', 'misc'];
export const MEDAL_CATEGORIES = ['general', 'attacking', 'crimes', 'commitment', 'rank', 'level', 'networth'];

/** Reads every award with the player's progress. Needs a Minimal key or higher. */
export async function loadAwards(client, onprogress = () => {}) {
  const jobs = [
    ...HONOR_CATEGORIES.map((category) => ({ kind: 'honor', category })),
    ...MEDAL_CATEGORIES.map((category) => ({ kind: 'medal', category })),
  ];
  const awards = new Map();
  const failed = [];
  const problems = new Set();
  let done = 0;

  async function read({ kind, category }) {
    const list = (await client.request(`/user/${kind}s`, { cat: category }))[`${kind}s`];
    for (const award of list) {
      const key = `${kind}:${award.id}`;
      if (!awards.has(key)) {
        awards.set(key, { key, kind, category, name: award.name, description: award.description, unlocked: award.is_unlocked, progress: award.progress });
      }
    }
    onprogress(++done, jobs.length);
  }
  // The first goes alone, so a key without access is refused once rather than 25 times.
  await read(jobs[0]);
  const soft = (label, action) => action.catch((error) => { failed.push(label); problems.add(error.message); return null; });
  const [merits, honors, medals] = await Promise.all([
    soft('merit totals', client.request('/user/merits')),
    soft('honour rarity', client.request('/torn/honors')),
    soft('medal rarity', client.request('/torn/medals')),
    ...jobs.slice(1).map((job) => soft(`${job.category} ${job.kind === 'honor' ? 'honours' : 'medals'}`, read(job))),
  ]);
  const catalogue = [['honor', honors?.honors], ['medal', medals?.medals]].flatMap(([kind, list]) => (list ?? []).map((entry) => ({
    key: `${kind}:${entry.id}`, holders: entry.circulation ?? null, oldCrimes: entry.crimes_version === 'v1',
  })));
  return { awards: [...awards.values()], catalogue, merits: merits?.merits ?? null, failed, problems: [...problems] };
}
