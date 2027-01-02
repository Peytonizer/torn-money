import { torn } from './api/torn.js';
import { applyCalendar } from './core/events.js';
import { TABS, parseRoute } from './core/routes.js';
import { db } from './data/db.js';
import { createHistory } from './data/history.js';
import { createCatalogue } from './data/items.js';
import { createScanner } from './data/scanner.js';
import { loadKey } from './data/settings.js';
import { h, itemPicker } from './ui/dom.js';
import { battleStatsPage } from './ui/battlestats-page.js';
import { bazaarPanel } from './ui/bazaar-panel.js';
import { buyPage } from './ui/buy-page.js';
import { jobsPage } from './ui/jobs-page.js';
import { educationPage } from './ui/education-page.js';
import { itemPage } from './ui/item-page.js';
import { itemsPage } from './ui/items-page.js';
import { meritsPage } from './ui/merits-page.js';
import { meritSpendPage } from './ui/merit-spend-page.js';
import { museumPage } from './ui/museum-page.js';
import { netWorthPage } from './ui/networth-page.js';
import { pointsPage } from './ui/points-page.js';
import { rentalsPage } from './ui/rentals-page.js';
import { settingsPage } from './ui/settings-page.js';
import { stocksPage } from './ui/stocks-page.js';
import { todayPage } from './ui/today-page.js';
import { tradesPage } from './ui/trades-page.js';
import { travelPage } from './ui/travel-page.js';
import { upgradesPage } from './ui/upgrades-page.js';

const bazaarPage = (page, context) => page.append(h('h1', {}, 'My bazaar'), h('p', { className: 'muted' }, 'Whether your prices need changing.'), bazaarPanel(context));
const PAGES = {
  today: todayPage, buy: buyPage, item: itemPage,
  sell: { items: itemsPage, bazaar: bazaarPage, trades: tradesPage },
  travel: { flights: travelPage, xanax: travelPage, museum: museumPage, upgrades: upgradesPage },
  progress: { networth: netWorthPage, stocks: stocksPage, rentals: rentalsPage, points: pointsPage, jobs: jobsPage, merits: meritsPage, meritspend: meritSpendPage, education: educationPage, battlestats: battleStatsPage },
};
const page = document.getElementById('page');
const views = document.getElementById('views');
const search = document.getElementById('search');
const catalogue = createCatalogue({ client: torn, db });
const getHistory = createHistory({ client: torn, db });
// The scan judges yearly patterns, so month-old prices do. The Today page refreshes what it shows.
const scanner = createScanner({
  db, getHistory: createHistory({ client: { request: torn.requestInBackground }, db, freshSeconds: 30 * 86400 }),
});
let visit = 0;

async function loadEvents() {
  const { events } = await (await fetch('data/events.json')).json();
  try {
    return applyCalendar(events, await catalogue.getCalendar());
  } catch {
    return events; // the rules are good enough if Torn's calendar is unavailable
  }
}

/** The buttons that switch between the parts of a tab. */
function drawViews(tab, view) {
  views.replaceChildren(...Object.entries(TABS[tab]?.views ?? {}).map(([name, label]) => h('a', { href: `#/${tab}/${name}`, 'aria-current': name === view ? 'page' : null }, label)));
  views.hidden = !views.childElementCount;
}

function drawSearch(items) {
  if (search.childElementCount) return;
  const field = itemPicker(items, (item) => {
    location.hash = `#/item/${item.id}`;
    field.querySelector('input').value = '';
    field.querySelector('input').blur();
  }, null, 'Find an item');
  field.querySelector('input').placeholder = 'Find an item';
  search.append(field);
}

async function render() {
  const mine = ++visit;
  const isCurrent = () => mine === visit;
  const { tab, view, params, path } = parseRoute(location.hash);
  if (location.hash && location.hash !== path) history.replaceState(null, '', path); // an old address
  for (const link of document.querySelectorAll('.site-header a[href]')) {
    if (link.hash === `#/${tab}` && !link.matches('.brand')) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  drawViews(tab, view);
  page.replaceChildren();
  if (tab === 'settings') { settingsPage(page); return; }
  if (!torn.hasKey()) {
    page.append(h('h1', {}, 'Find trades that beat the bank'),
      h('p', {}, 'Torn Money tests seasonal trades against years of real Torn prices. It runs in your browser with your own Public API key, and it never does anything in the game.'),
      h('p', {}, h('a', { href: '#/settings' }, 'Add your API key to start')));
    return;
  }
  page.append(h('p', { className: 'muted', role: 'status' }, 'Loading the item list…'));
  try {
    // Items first: if the key is bad, this stops before the calendar sends it again.
    const items = await catalogue.getItems();
    drawSearch(items);
    const events = await loadEvents();
    if (!isCurrent()) return;
    page.replaceChildren();
    const open = typeof PAGES[tab] === 'function' ? PAGES[tab] : PAGES[tab][view];
    open(page, { items, events, getHistory, catalogue, scanner, client: torn, isCurrent, reload: render, view, id: view, params });
  } catch (error) {
    if (!isCurrent()) return;
    page.replaceChildren(h('h1', {}, 'Could not load Torn data'), h('p', { className: 'bad' }, error.message),
      h('p', {}, h('a', { href: '#/settings' }, 'Check your API key')));
  }
}

// Phones keep the app suspended for days. Coming back should show today's advice, not the day it was
// opened, and restart a check that was cut off.
const STALE_MS = 10 * 60_000;
let hiddenAt = null;
function comeBack() {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  const stale = hiddenAt !== null && Date.now() - hiddenAt > STALE_MS;
  hiddenAt = null;
  const { tab, view, params } = parseRoute(location.hash);
  // The pages that show the background check. Not a flip test, which would lose its results.
  const live = tab === 'today' || (tab === 'buy' && ['dips', 'seasonal'].includes(view) && !params.size);
  if (live && (stale || scanner.state.status === 'failed')) render();
}
document.addEventListener('visibilitychange', comeBack);
window.addEventListener('online', comeBack);

torn.setKey(loadKey());
window.addEventListener('hashchange', () => { render(); page.focus({ preventScroll: true }); window.scrollTo(0, 0); });
render();
