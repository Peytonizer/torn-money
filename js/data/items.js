const DAY_SECONDS = 86400;
const HOUR_SECONDS = 3600;

/** Returns a cached API response, refreshed once it is older than maxAge seconds. */
async function cached({ client, db, now }, name, path, maxAge = DAY_SECONDS) {
  const saved = await db.get('cache', name);
  if (saved && now() - saved.fetchedAt < maxAge) return saved.value;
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
    async getStocks() {
      const { stocks } = await cached(context, 'stocks', '/torn/stocks', HOUR_SECONDS);
      return stocks.map((stock) => ({
        id: stock.id,
        acronym: stock.acronym,
        name: stock.name,
        price: stock.market.price,
        requirement: stock.bonus.requirement,
        frequency: stock.bonus.passive ? 0 : stock.bonus.frequency,
        description: stock.bonus.description,
      }));
    },
    /** City shops with live prices and stock, so only kept for a few minutes. */
    async getCityShops() {
      return (await cached(context, 'cityshops', '/torn/cityshops', 300)).cityshops;
    },
    async getBankTerms() {
      const { bank } = await cached(context, 'bank', '/torn/bank', HOUR_SECONDS);
      return bank.map((term) => ({ days: term.days, baseApr: term.rate / 100 }));
    },
    async getCompanies() {
      return (await cached(context, 'companies', '/torn/companies')).companies;
    },
    /** Cheapest point on the market, or null if none are listed. */
    async getPointPrice() {
      const { pointsmarket } = await cached(context, 'points', '/market/pointsmarket', HOUR_SECONDS);
      return pointsmarket.length ? Math.min(...pointsmarket.map((listing) => listing.cost)) : null;
    },
    async getMerits() {
      return (await cached(context, 'merits', '/torn/merits')).merits;
    },
    async getEducation() {
      return (await cached(context, 'education', '/torn/education')).education;
    },
    async getBankMeritId() {
      const merits = await this.getMerits();
      return merits.find((merit) => /bank interest/i.test(`${merit.name} ${merit.description}`))?.id ?? null;
    },
  };
}
