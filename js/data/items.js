const DAY_SECONDS = 86400;

/** Returns a cached API response, refreshed at most once a day. */
async function cached({ client, db, now }, name, path) {
  const saved = await db.get('cache', name);
  if (saved && now() - saved.fetchedAt < DAY_SECONDS) return saved.value;
  const value = await client.request(path);
  await db.set('cache', name, { value, fetchedAt: now() });
  return value;
}

export function createCatalogue({ client, db, now = () => Math.floor(Date.now() / 1000) }) {
  const context = { client, db, now };
  return {
    async getItems() {
      const { items } = await cached(context, 'items', '/torn/items');
      // `vendor`, `buy_price` and `sell_price` leave the API on 2027-01-01, so only `shops` is kept.
      return items
        .filter((item) => item.is_tradable)
        .map((item) => ({
          id: item.id,
          name: item.name,
          type: item.type,
          marketPrice: item.value.market_price,
          shops: item.value.shops ?? [],
          circulation: item.circulation,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    async getCalendar() {
      const { calendar } = await cached(context, 'calendar', '/torn/calendar');
      return [...calendar.events, ...calendar.competitions];
    },
  };
}
