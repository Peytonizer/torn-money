import { torn } from '../api/torn.js';
import { BANK_RULES, BAZAAR_CHECKS, DIP_CHECKS, LARGEST_FLIP_SHARE, MIN_SOLD_DAYS, PLAN_TRIPS, QUICK_FLIP_UNITS, SALE_FEES, SOLD_WINDOW } from '../config.js';
import { dipNow } from '../core/dips.js';
import { bestTerm } from '../core/allocate.js';
import { relativePrice, schedule, shareBudget } from '../core/flips.js';
import { maxUnits } from '../core/liquidity.js';
import { soldDays } from '../core/demand.js';
import { latest, toDay } from '../core/series.js';
import { spareMoney, valueStocks } from '../core/spare.js';
import { loadPosition } from '../data/position.js';
import { loadSettings, saveSettings } from '../data/settings.js';
import { keepAwake } from './awake.js';
import { departure, describeBag, hours, liveTrips, refreshTraveller } from './trips.js';
import { checkBazaar } from '../data/bazaar.js';
import { planPanel } from './plan-panel.js';
import { addTrade, heldTrades, pastSpeed } from './trades.js';
import { getCheapest } from '../data/selling.js';
import { resalePanel, shopPanel } from './sell-today.js';
import { venuePrompt, venueTip } from './venue.js';
import { date, fill, h, money, number, percent, shortMoney, table } from './dom.js';

const DEAR = 0.05; // this far above the usual price for the time of year means wait

// Says when, not why: a price move near an event is not proof that the event caused it.
function timing({ event, suggested: { buyOffset } }) {
  if (buyOffset === 0) return `Start of ${event.name}`;
  return `${Math.abs(buyOffset)} days ${buyOffset > 0 ? 'after' : 'before'} ${event.name}${buyOffset > 0 ? ' starts' : ''}`;
}

export async function todayPage(page, { items, events, catalogue, getHistory, scanner, reload, isCurrent }) {
  const today = toDay(Date.now() / 1000);
  const byId = new Map(items.map((item) => [item.id, item]));
  let settings = loadSettings();
  const status = h('p', { className: 'status', role: 'status' }, 'Checking your money…');
  const moneyPanel = h('section', { className: 'panel' }, h('h2', {}, 'Your money'), status);
  const nowPanel = h('section', { className: 'panel' });
  const quickPanel = h('section', { className: 'panel' });
  const soonPanel = h('section', { className: 'panel' });
  const progress = h('p', { className: 'muted', role: 'status' });
  const tripPanel = h('section', { className: 'panel' }, h('h2', {}, 'Best flight'), h('p', { className: 'muted' }, 'Loading foreign stock…'));
  const held = heldTrades({ items, onchange: () => tradesChanged() });
  const plan = planPanel({ cash: settings.cash, sources: ['your bazaar', 'city shops', 'flights'] });
  const speed = (itemId, text) => [text, pastSpeed(itemId)].filter(Boolean).join(' ');
  function planHeld() {
    plan.set('held', loadSettings().trades.filter((trade) => !trade.listedAt && (trade.sellDay ?? 0) <= today && byId.has(trade.itemId)).map((trade) => ({
      when: 'free', what: `List your ${number(trade.units)} ${byId.get(trade.itemId).name}`, href: `#/deals?item=${trade.itemId}`, time: 'A minute',
      profit: Math.max(0, trade.units * (byId.get(trade.itemId).marketPrice * (1 - SALE_FEES[settings.saleVenue].fee) - trade.paid)),
      why: speed(trade.itemId, trade.sellDay ? 'Its planned selling day is here.' : 'You bought it to sell again.'),
    })));
  }
  planHeld();
  page.append(h('h1', {}, 'Today'), progress, venuePrompt(reload) ?? '', plan.element, held.element,
    resalePanel({ items, isCurrent, onbought: () => tradesChanged(), onresult: (deals) => plan.set('resale', deals.map((deal) => ({
      when: 'today', what: `Buy ${number(deal.units)} ${deal.item.name} from ${deal.offers.length === 1 ? 'a bazaar' : `${deal.offers.length} bazaars`}, then list at ${money(deal.price)}`,
      why: speed(deal.item.id, `Be quick. If it will not sell, traders pay about ${money(deal.offer)} each.`), profit: deal.profit, cost: deal.cost, time: 'Minutes, then the wait to sell', href: `#/deals?item=${deal.item.id}`,
    }))) }),
    shopPanel({ items, catalogue, isCurrent, onbought: () => tradesChanged(), onresult: (rows) => plan.set('city shops', rows.filter((row) => row.profit > 0).slice(0, 1).map((row) => ({
      when: 'today', what: `Buy ${number(row.units)} ${row.item.name} at ${row.shop}`, why: speed(row.item.id, 'If it will not sell, traders would still cover the cost.'), profit: row.profit, cost: row.units * row.cost, time: 'Minutes, then the wait to sell', href: '#/deals',
    }))) }),
    quickPanel, nowPanel, tripPanel, soonPanel, moneyPanel);

  checkBazaar({ client: torn, items, most: BAZAAR_CHECKS.today, isCurrent }).then(({ exists, open, listed, rows }) => {
    if (!isCurrent()) return;
    const undercut = rows.filter((row) => row.verdict === 'undercut');
    const cheap = rows.filter((row) => row.verdict === 'cheap');
    const names = (list) => list.map((row) => `${row.item.name} to ${money(row.suggested)}`).join(', ');
    plan.set('your bazaar', [
      exists && !open && listed > 0 && { when: 'free', what: 'Open your bazaar', why: 'It is closed, so nothing in it can sell.', time: 'A minute', href: '#/items', profit: Infinity },
      cheap.length > 0 && { when: 'free', what: `Raise ${cheap.length} price${cheap.length === 1 ? '' : 's'} in your bazaar`, why: names(cheap), time: 'A minute', href: '#/items', profit: cheap.reduce((sum, row) => sum + row.quantity * (row.suggested - row.price), 0) },
      undercut.length > 0 && { when: 'free', what: `Lower ${undercut.length} price${undercut.length === 1 ? '' : 's'} in your bazaar`, why: `You have been undercut: ${names(undercut)}`, time: 'A minute', href: '#/items' },
    ].filter(Boolean));
  }).catch(() => { if (isCurrent()) plan.set('your bazaar', []); }); // most likely a key without access: My items explains it

  let spare;
  try {
    if (settings.autoFill) {
      const { position } = await loadPosition({ client: torn, catalogue });
      saveSettings({ ...loadSettings(), ...position });
      settings = loadSettings();
      plan.setCash(settings.cash);
    }
    const [listed, terms, pointPrice] = await Promise.all([catalogue.getStocks(), catalogue.getBankTerms(), catalogue.getPointPrice()]);
    if (!isCurrent()) return;
    const { fee } = SALE_FEES[settings.saleVenue];
    const itemPrices = new Map(items.map((item) => [item.name.toLowerCase(), item.marketPrice]));
    const stocks = valueStocks(listed, settings, { itemPrices, pointPrice, fee });
    const { baseApr } = bestTerm(terms.map((term) => ({ ...term, apr: term.baseApr })));
    spare = spareMoney({ settings, stocks, baseApr, rules: BANK_RULES, now: Date.now() / 1000 });
  } catch (error) {
    if (!isCurrent()) return;
    status.className = 'status bad';
    status.textContent = error.message;
    return;
  }

  // Not awaited: a slow third party should not hold up the rest of the page.
  (async () => {
    let content;
    try {
      await refreshTraveller();
      let best;
      await liveTrips(items, { most: PLAN_TRIPS, isCurrent, onplan: (trips) => { [best] = trips; } });
      if (best?.profit > 0 && best.perHour > 0) {
        plan.set('flights', [{
          when: 'today', what: `Fly to ${best.country} for ${describeBag(best.bag)}`, why: departure(best).text, cost: best.cost,
          profit: best.landing ? best.landing.expected : best.profit, time: hours(best.minutes + (best.landing?.delay ?? 0)), href: '#/travel',
        }]);
      } else plan.set('flights', []);
      content = best?.profit > 0
        ? [h('p', {}, h('strong', {}, `${best.country}: `), `buy ${describeBag(best.bag)}. About ${shortMoney(best.profit)} profit for a ${hours(best.minutes)} round trip. Take ${shortMoney(best.cost)}.`),
          venueTip(best.sales, 'this trip'),
          h('p', { className: departure(best).tone }, departure(best).text)]
        : [h('p', {}, `No flight makes a profit with what is in stock now${settings.cash ? ` and the ${shortMoney(settings.cash)} you have` : ''}.`)];
    } catch (error) {
      content = [h('p', { className: 'muted' }, error.message)];
      if (isCurrent()) plan.set('flights', []);
    }
    if (isCurrent()) fill(tripPanel, h('h2', {}, 'Best flight'), content, h('p', {}, h('a', { href: '#/travel' }, 'Compare every country')));
  })();

  const target = `${Math.round(spare.hurdleApr * 100)}% a year`;
  fill(moneyPanel, h('h2', {}, 'Your money'),
    spare.canEndNow && h('p', {}, h('strong', {}, 'You can end your bank deposit now with job points. '), `It would pay back ${shortMoney(settings.deposit.payout)}.`),
    !spare.bankOpen && settings.deposit && h('p', {}, `Your deposit pays back ${shortMoney(settings.deposit.payout)} on ${date(Math.floor(settings.deposit.until / 86400))}.`),
    h('p', {}, spare.against === 'stocks'
      ? `${shortMoney(spare.budget)} is free for flips${spare.bankOpen ? ` after filling the bank to ${shortMoney(spare.limit)}` : ''}. It has to beat ${target}, the best stock block you could buy instead.`
      : `${shortMoney(spare.budget)} is free. The bank has room for it, so a flip has to beat ${target}.`),
    !settings.autoFill && h('p', { className: 'muted' }, 'Enter your cash on the Stocks and bank page, or load it there with a Limited key.'),
    h('p', {}, h('a', { href: '#/stocks' }, 'See the full stock and bank plan'), ' or ', h('a', { href: '#/networth' }, 'where your net worth is heading')));

  function buyLimit({ buyUnits, spend, price }) {
    if (buyUnits) return `${number(buyUnits)} (${shortMoney(spend)})`;
    // Each flip gets at most a share of the money, so one unit can cost too much with cash to spare.
    return spare.budget > 0 && price > spare.budget * LARGEST_FLIP_SHARE
      ? `None: one costs more than your ${shortMoney(spare.budget * LARGEST_FLIP_SHARE)} limit per item` : 'No spare cash';
  }

  function tradesChanged() {
    settings = loadSettings();
    held.draw();
    planHeld();
    if (!spare) return; // still loading: the flips are drawn once the money is known
    drawQuick();
    draw();
  }
  const bought = (trade) => { addTrade(trade); tradesChanged(); };

  const fresh = new Map(); // item id to its latest prices, or an error
  const quickly = new Map(); // item id to whether its dip is on now
  let drawingQuick = false;
  const mostToPay = (row) => Math.min(row.limit, row.price * (1 + row.gain / 2)); // keeps half the usual gain
  const cheapest = new Map(); // item id to {price, place}, null if nobody sells it, or 'failed'
  const cheapestCells = new Map();
  function fillCheapest(cell, row) {
    const live = cheapest.get(row.itemId);
    if (live === undefined) fill(cell, 'Checking…');
    else if (live === 'failed') fill(cell, 'Not available');
    else if (live === null) fill(cell, 'Nobody is selling');
    else fill(cell, h('span', { className: live.price <= mostToPay(row) ? 'good' : 'bad' }, `${money(live.price)}, ${live.place}${live.price <= mostToPay(row) ? '' : ': too dear'}`));
  }
  function cheapestCell(row) {
    const cell = h('span');
    cheapestCells.set(row.itemId, { cell, row });
    fillCheapest(cell, row);
    return cell;
  }
  // Only dips someone can buy at a good enough price right now.
  let dipRows = [];
  function planDips(rows = dipRows) {
    dipRows = rows;
    plan.set('dips', rows.filter((row) => row.buyUnits > 0 && cheapest.get(row.itemId)?.price <= mostToPay(row)).slice(0, 2).map((row) => ({
      when: 'wait', what: `Buy up to ${number(row.buyUnits)} ${row.item.name}, paying no more than ${money(mostToPay(row))}`,
      why: `Below its usual price. ${row.wins} of ${row.n} past dips paid.`, profit: row.spend * row.gain, cost: row.spend, time: `${row.hold} days`, href: `#/prices?item=${row.itemId}`,
    })));
  }
  let checkingCheapest = false;
  async function checkCheapest(rows) {
    if (checkingCheapest) return;
    checkingCheapest = true;
    for (const { itemId } of rows) {
      if (cheapest.has(itemId)) continue;
      cheapest.set(itemId, await getCheapest({ client: torn, itemId }).catch(() => 'failed'));
      if (!isCurrent()) return;
      const shown = cheapestCells.get(itemId);
      fillCheapest(shown.cell, shown.row);
      planDips();
    }
    checkingCheapest = false;
  }
  async function drawQuick() {
    if (drawingQuick) return; // the next redraw picks up anything newer
    drawingQuick = true;
    const held = new Set(settings.trades.map((entry) => entry.itemId));
    // Torn's item list has today's price for everything, so only likely dips need a request each.
    const likely = scanner.state.dips
      .filter((dip) => byId.has(dip.itemId) && !held.has(dip.itemId) && (!dip.usual || byId.get(dip.itemId).marketPrice <= dip.usual * (1 - dip.drop * 0.7)))
      .sort((a, b) => b.gain / b.hold - a.gain / a.hold).slice(0, DIP_CHECKS);
    for (const dip of likely) {
      if (quickly.has(dip.itemId)) continue;
      const series = await getHistory(dip.itemId).catch(() => null);
      if (!isCurrent()) return;
      const live = series && soldDays(series, SOLD_WINDOW) >= MIN_SOLD_DAYS && dipNow({ series, drop: dip.drop, today });
      quickly.set(dip.itemId, live && { ...live, units: Math.min(QUICK_FLIP_UNITS, maxUnits(latest(series, 'circulation')?.value, settings.liquidityCap)) });
    }
    drawingQuick = false;
    const rows = shareBudget(likely.filter((dip) => quickly.get(dip.itemId))
      .map((dip) => ({ ...dip, ...quickly.get(dip.itemId), item: byId.get(dip.itemId) })), spare.budget, LARGEST_FLIP_SHARE);
    const scanning = scanner.state.status === 'running';
    fill(quickPanel, h('h2', {}, 'Flips that take a few days'),
      h('p', { className: 'muted' }, 'Items that just dropped below their usual price, and have usually bounced back. You hold these for 3 to 14 days, so they are a bet on the price, not a quick sale.'),
      rows.length ? table([
        { label: 'Item', cell: (row) => h('a', { href: `#/prices?item=${row.itemId}` }, row.item.name) },
        { label: 'Below usual', num: true, cell: (row) => percent(-row.below) },
        { label: 'Buy up to', num: true, cell: (row) => buyLimit(row) },
        { label: 'Latest daily average', num: true, cell: (row) => money(row.price) },
        { label: 'Pay no more than', num: true, cell: (row) => money(mostToPay(row)) },
        { label: 'Cheapest now', num: true, cell: (row) => cheapestCell(row) },
        { label: 'Usual gain', num: true, cell: (row) => percent(row.gain) },
        { label: 'Past dips that paid', num: true, cell: (row) => `${row.wins} of ${row.n}` },
        { label: 'Worst', num: true, cell: (row) => percent(row.worst) },
        { label: 'Sell after', num: true, cell: (row) => `${row.hold} days` },
        { label: '', cell: (row) => h('button', { onclick: () => bought({ itemId: row.itemId, units: row.buyUnits, paid: row.price, sellDay: today + row.hold }) }, 'I bought this') },
      ], rows, undefined, { cards: true })
        : h('p', {}, scanning ? 'Nothing yet. This fills in as items are checked.' : 'No good dips today. They come and go, so look again tomorrow.'),
      rows.length > 0 && h('p', { className: 'muted small' }, 'A drop can also be the start of a lasting fall, for example after a game change. If it has not recovered by the sell date, sell anyway. Only shows items that sold on at least 27 of the last 30 days. Quick flips and the longer flips below share the same cash.'),
      rows.length > 0 && h('p', { className: 'muted small' }, 'The gains were measured on daily averages. “Cheapest now” is a live listing: if it is over the most to pay, skip it.'));
    checkCheapest(rows);
    planDips(rows);
  }

  let drawing = 0;
  async function draw() {
    const mine = ++drawing;
    const { now, soon } = schedule(scanner.state.records, events, today);
    const held = new Set(settings.trades.map((entry) => entry.itemId));
    const open = now.filter((entry) => !held.has(entry.itemId) && byId.has(entry.itemId));
    for (const entry of open) {
      if (!fresh.has(entry.itemId)) fresh.set(entry.itemId, await getHistory(entry.itemId).catch(() => null));
      if (mine !== drawing || !isCurrent()) return;
    }
    const priced = open.map((entry) => {
      const series = fresh.get(entry.itemId);
      const last = series && latest(series, 'price');
      const relative = last && relativePrice(series, last.day);
      return {
        ...entry, item: byId.get(entry.itemId), price: last?.value ?? 0,
        units: series ? maxUnits(latest(series, 'circulation')?.value, settings.liquidityCap) : 0,
        slow: !series || soldDays(series, SOLD_WINDOW) < MIN_SOLD_DAYS,
        relative, dear: relative && entry.usualRelative ? relative > entry.usualRelative + DEAR : false,
      };
    });
    const buy = shareBudget(priced.filter((entry) => entry.price && !entry.dear && !entry.slow), spare.budget, LARGEST_FLIP_SHARE);
    const wait = priced.filter((entry) => entry.dear);
    plan.set('longer flips', buy.filter((row) => row.buyUnits > 0).slice(0, 1).map((row) => ({
      when: 'wait', what: `Buy up to ${number(row.buyUnits)} ${row.item.name}`, why: `${timing(row)}. Won ${row.wins} of ${row.n} years. Priced on averages, so check it first.`,
      profit: row.spend * row.gain, cost: row.spend, time: `${row.sellDay - today} days`, href: `#/flips?item=${row.itemId}&event=${row.eventId}`,
    })));
    const scanning = scanner.state.status === 'running';
    let nothingToBuy = 'Nothing passes the checks today. Your money is better off in the bank or stocks.';
    if (scanning) nothingToBuy = 'Nothing yet. This fills in as items are checked.';
    else if (now.some((entry) => held.has(entry.itemId))) nothingToBuy = 'Nothing else to buy today.';
    const columns = [
      { label: 'Item', cell: (row) => h('a', { href: `#/flips?item=${row.itemId}&event=${row.eventId}` }, row.item.name) },
      { label: 'Timing', cell: (row) => timing(row) },
    ];
    const evidence = [
      { label: 'Usual extra gain', num: true, cell: (row) => percent(row.gain) },
      { label: 'Years won', num: true, cell: (row) => `${row.wins} of ${row.n}` },
      { label: 'Worst year', num: true, cell: (row) => percent(row.worst) },
    ];
    fill(nowPanel, h('h2', {}, 'Longer flips: buy now'),
      buy.length ? table([
        ...columns,
        { label: 'Buy up to', num: true, cell: (row) => buyLimit(row) },
        { label: 'Latest daily average', num: true, cell: (row) => money(row.price) },
        ...evidence,
        { label: 'Sell around', num: true, cell: (row) => `${date(row.sellDay)} (${row.sellDay - row.buyDay} days)` },
        { label: '', cell: (row) => h('button', { onclick: () => bought({ itemId: row.itemId, units: row.buyUnits, paid: row.price, sellDay: row.sellDay }) }, 'I bought this') },
      ], buy, undefined, { cards: true }) : h('p', {}, nothingToBuy),
      wait.length > 0 && h('p', {}, `In season, but dearer than usual for this time of year, so not worth buying yet: ${wait.map((row) => row.item.name).join(', ')}.`),
      h('p', { className: 'muted small' }, 'Extra gain is over what the money would otherwise earn, after the sale fee. Prices are daily averages, so check Torn before buying. With this many items tested, some of these will still be luck: spread your money.'));
    fill(soonPanel, h('h2', {}, 'Longer flips: next 30 days'),
      soon.length ? table([
        ...columns, { label: 'Buy around', num: true, cell: (row) => date(row.buyDay) }, ...evidence,
        { label: 'Sell around', num: true, cell: (row) => `${date(row.sellDay)} (${row.sellDay - row.buyDay} days)` },
      ], soon.filter((row) => byId.has(row.itemId)).map((row) => ({ ...row, item: byId.get(row.itemId) })), undefined, { cards: true })
        : h('p', { className: 'muted' }, scanning ? 'Nothing yet.' : 'Nothing passes the checks.'));
  }

  let lastDraw = 0;
  function onScan(state) {
    keepAwake(state.status === 'running');
    if (!isCurrent()) { stop(); return; }
    const minutes = Math.ceil(((state.total - state.done) * 6) / 60);
    progress.className = state.status === 'failed' ? 'bad' : 'muted';
    progress.textContent = {
      idle: '',
      running: `Checking ${number(state.total)} items against every event: ${number(state.done)} done, up to ${minutes} minute${minutes === 1 ? '' : 's'} left. You can use other pages, but keep the app on screen. If you leave, it carries on when you come back.`,
      done: `All ${number(state.total)} items checked. Prices below are refreshed each time you open this page.`,
      elsewhere: 'Another tab is checking items. This page shows what it had found when you opened it.',
      failed: `Checking stopped: ${state.error} It carries on when you come back to this page.`,
    }[state.status];
    if (state.status !== 'running' || Date.now() - lastDraw > 5000) {
      lastDraw = Date.now();
      drawQuick();
      draw();
    }
  }
  const stop = scanner.subscribe(onScan);
  onScan(scanner.state);
  scanner.start({ items, events, settings, hurdleApr: spare.hurdleApr });
}
