const PAGE = 100; // Torn's largest

/** Reads pages until they run out or `pages` is reached. `missed` is how many listings were not read. */
async function readAll(client, path, params, pages, pick) {
  const found = [];
  for (let page = 0; page < pages; page++) {
    const body = await client.requestInBackground(path, { ...params, limit: PAGE, offset: page * PAGE });
    const { listings } = pick(body);
    found.push(...listings);
    if (!listings.length || !body._metadata?.links?.next) return { listings: found, missed: 0 };
    if (page === pages - 1) return { listings: found, missed: Math.max(1, (body._metadata.total ?? 0) - found.length) };
  }
  return { listings: found, missed: 0 };
}

/** The dearest kinds of property, dearest first. */
export async function getPropertyTypes(client, count) {
  const { properties } = await client.requestInBackground('/torn/properties');
  return [...properties].sort((a, b) => b.cost - a.cost).slice(0, count);
}

/** Everything for sale and for rent of one kind. Torn refreshes both hourly. */
export async function getPropertyMarket(client, id, pages) {
  const sales = await readAll(client, `/market/${id}/properties`, {}, pages, (body) => body.properties);
  const rentals = await readAll(client, `/market/${id}/rentals`, { sortby: 'happy', sort: 'DESC' }, pages, (body) => body.rentals);
  return { sales: sales.listings, rentals: rentals.listings, missed: sales.missed + rentals.missed };
}
