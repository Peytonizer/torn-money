// Which page an address opens. Kept apart from the pages so every link in the app can be tested.

export const TABS = {
  today: { label: 'Today' },
  buy: { label: 'Buy', views: { bargains: 'Bargains', shops: 'Shops', dips: 'Dips', seasonal: 'Seasonal', boxes: 'Boxes' } },
  sell: { label: 'Sell', views: { items: 'My items', bazaar: 'My bazaar', trades: 'Trades' } },
  travel: { label: 'Travel', views: { flights: 'Flights', xanax: 'Xanax', museum: 'Museum sets', upgrades: 'Upgrades' } },
  progress: { label: 'Progress', views: { networth: 'Net worth', stocks: 'Stocks and bank', rentals: 'Rentals', points: 'Points', jobs: 'Jobs', merits: 'Merits', meritspend: 'Spend merits', education: 'Education', battlestats: 'Battle stats' } },
};
const OTHER = ['item', 'settings'];

// Addresses from before the tabs, which may be bookmarked.
const MOVED = {
  networth: 'progress/networth', stocks: 'progress/stocks', merits: 'progress/merits', battlestats: 'progress/battlestats',
  items: 'sell/items', trades: 'sell/trades', flips: 'buy/seasonal', deals: 'buy/bargains', prices: 'today', museum: 'travel/museum',
};

/** Returns {tab, view, params, path}, where `path` is the address this page should have. */
export function parseRoute(hash) {
  const [address, query = ''] = hash.replace(/^#\/?/, '').split('?');
  const params = new URLSearchParams(query);
  let [tab, view] = address.split('/');
  if (['deals', 'prices'].includes(tab) && params.has('item')) {
    [tab, view] = ['item', params.get('item')];
    params.delete('item');
  } else if (Object.hasOwn(MOVED, tab)) [tab, view] = MOVED[tab].split('/');
  if (!Object.hasOwn(TABS, tab) && !OTHER.includes(tab)) tab = 'today';
  if (tab === 'item') {
    if (!/^\d+$/.test(view ?? '')) [tab, view] = ['today', undefined];
  } else {
    const views = TABS[tab]?.views;
    view = !views ? undefined : Object.hasOwn(views, view ?? '') ? view : Object.keys(views)[0];
  }
  const rest = params.toString();
  return { tab, view, params, path: `#/${tab}${view ? `/${view}` : ''}${rest ? `?${rest}` : ''}` };
}
