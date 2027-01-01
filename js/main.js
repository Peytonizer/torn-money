import { torn } from './api/torn.js';
import { applyCalendar } from './core/events.js';
import { db } from './data/db.js';
import { createHistory } from './data/history.js';
import { createCatalogue } from './data/items.js';
import { createScanner } from './data/scanner.js';
import { loadKey } from './data/settings.js';
import { h } from './ui/dom.js';
import { battleStatsPage } from './ui/battlestats-page.js';
import { dealsPage } from './ui/deals-page.js';
import { flipsPage } from './ui/flips-page.js';
import { itemsPage } from './ui/items-page.js';
import { meritsPage } from './ui/merits-page.js';
import { museumPage } from './ui/museum-page.js';
import { netWorthPage } from './ui/networth-page.js';
import { pricesPage } from './ui/prices-page.js';
import { settingsPage } from './ui/settings-page.js';
import { stocksPage } from './ui/stocks-page.js';
import { todayPage } from './ui/today-page.js';
import { tradesPage } from './ui/trades-page.js';
import { travelPage } from './ui/travel-page.js';

const ROUTES = { today: todayPage, networth: netWorthPage, items: itemsPage, trades: tradesPage, flips: flipsPage, travel: travelPage, deals: dealsPage, prices: pricesPage, stocks: stocksPage, museum: museumPage, merits: meritsPage, battlestats: battleStatsPage, settings: settingsPage };
const page = document.getElementById('page');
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

async function render() {
  const mine = ++visit;
  const isCurrent = () => mine === visit;
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const name = Object.hasOwn(ROUTES, path) ? path : 'today';
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === `#/${name}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  page.replaceChildren();
  if (name === 'settings') { settingsPage(page); return; }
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
    const events = await loadEvents();
    if (!isCurrent()) return;
    page.replaceChildren();
    ROUTES[name](page, { items, events, getHistory, catalogue, scanner, client: torn, isCurrent, reload: render, params: new URLSearchParams(query) });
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
  const onToday = /^(#\/?)?(today)?$/.test(location.hash.replace(/^#\//, ''));
  if (onToday && (stale || scanner.state.status === 'failed')) render();
}
document.addEventListener('visibilitychange', comeBack);
window.addEventListener('online', comeBack);

torn.setKey(loadKey());
window.addEventListener('hashchange', () => { render(); page.focus({ preventScroll: true }); window.scrollTo(0, 0); });
render();
