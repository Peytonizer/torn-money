// Past net worth by date, from Torn's own records, so nothing has to be saved daily.
const DAY = 86400;

// Torn's historic stat names, at most ten to a request.
const PARTS = {
  Cash: ['networthwallet', 'networthvault', 'networthcayman', 'networthpiggybank', 'networthpending'],
  Bank: ['networthbank'],
  Stocks: ['networthstockmarket'],
  Items: ['networthitems', 'networthdisplaycase', 'networthbazaar', 'networthitemmarket', 'networthauctionhouse'],
  Points: ['networthpoints'],
  Property: ['networthproperties'],
  Company: ['networthcompany'],
};

function groupLive({ money, items, assets, points, total }) {
  const groups = {
    Cash: money.wallet + money.vault + money.cayman_bank + money.piggy_bank + money.pending,
    Bank: money.city_bank,
    Stocks: assets.stock_market,
    Items: items.inventory + items.display_case + items.bazaar + items.item_market + items.auction_house,
    Points: points,
    Property: assets.property,
    Company: assets.company,
  };
  return withOther(groups, total);
}

function withOther(groups, total) {
  return { ...groups, Other: total - Object.values(groups).reduce((sum, value) => sum + value, 0) };
}

/** Days worth asking about: fortnightly for the last year, weekly in the goal year, and its first day. */
export function sampleDays(today, firstDay) {
  const days = new Set();
  for (let day = Math.ceil((today - 371) / 7) * 7; day < today; day += 7) {
    if (day >= firstDay || (day / 7) % 2 === 0) days.add(day);
  }
  if (firstDay < today) days.add(firstDay);
  days.add(today - 1);
  return [...days].sort((a, b) => a - b);
}

export function createNetWorth({ client, db }) {
  async function statsOn(day, names) {
    const { personalstats } = await client.request('/user/personalstats', { stat: names.join(','), timestamp: day * DAY });
    return new Map((Array.isArray(personalstats) ? personalstats : []).map(({ name, value }) => [name, value]));
  }

  async function partsOn(day) {
    const names = Object.values(PARTS).flat();
    const found = new Map([...await statsOn(day, ['networth', ...names.slice(0, 9)]), ...await statsOn(day, names.slice(9))]);
    // Torn leaves out what it has no record of. Without the total or most parts there is nothing to compare.
    if (!found.has('networth') || !found.has('networthbank')) return null;
    return withOther(Object.fromEntries(Object.entries(PARTS).map(([label, stats]) => (
      [label, stats.reduce((sum, name) => sum + (found.get(name) ?? 0), 0)]))), found.get('networth'));
  }

  return {
    /**
     * sinceDay: the day the breakdown is compared with. `live` is false if the key cannot read current
     * net worth, in which case the latest daily record stands in for it.
     */
    async load({ today, firstDay, sinceDay }) {
      const { id } = (await client.request('/user/basic')).profile;
      const saved = await db.get('cache', 'networth');
      // Another player's key must not be shown this one's history.
      const cache = saved?.playerId === id ? saved : { playerId: id, days: {}, parts: {} };
      const problems = [];
      const note = (error) => { problems.push(error.message); return null; };

      const [current] = await Promise.all([
        client.request('/user/networth').then((body) => body.networth, note),
        ...sampleDays(today, firstDay).filter((day) => !(day in cache.days)).map(async (day) => {
          const found = await statsOn(day, ['networth']).catch(note);
          // Yesterday may not be recorded yet, so a gap that recent is asked about again.
          if (found && (found.has('networth') || day < today - 2)) cache.days[day] = found.get('networth') ?? null;
        }),
      ]);
      if (current && sinceDay < today && !cache.parts[sinceDay]) {
        const parts = await partsOn(sinceDay).catch(note);
        if (parts) cache.parts = { [sinceDay]: parts };
      }
      await db.set('cache', 'networth', cache);
      const history = Object.entries(cache.days).map(([day, value]) => ({ day: Number(day), value }))
        .filter((point) => point.value !== null && point.day < today).sort((a, b) => a.day - b.day);
      const total = current?.total ?? history.at(-1)?.value;
      if (total === undefined) throw new Error(problems[0] ?? 'Torn has no net worth recorded for you yet.');
      return {
        total, history, live: Boolean(current), problems: [...new Set(problems)],
        bankFigure: current?.money.city_bank ?? 0,
        groups: current && groupLive(current), before: cache.parts[sinceDay] ?? null,
      };
    },
  };
}
